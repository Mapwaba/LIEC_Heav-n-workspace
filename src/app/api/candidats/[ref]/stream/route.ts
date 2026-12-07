import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ensureCollaborationSchema } from '@/lib/collaborationSchema';
import { authorizeRecordAccess, getActiveRecordViewers } from '@/lib/recordPresence';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Authenticated Server-Sent Events (SSE) stream for a specific student record.
 * - Explicit `maxDuration = 60` with clean server-side close at 50s so EventSource auto-reconnects safely.
 * - Durable event recovery via `Last-Event-ID` header (and `?lastEventId=` fallback) backed by `student_record_events`.
 * - Uses short-lived pooled queries (no long-lived LISTEN client held on PgBouncer transaction poolers, zero connection leaks).
 * - Pushes:
 *    - `presence`: deduplicated active viewers of this exact student record
 *    - `record_updated`: metadata-only notification with persistent SSE `id:` immediately after DB commit
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ ref: string }> }
) {
  const { ref } = await context.params;
  const db = await getDb();
  const authz = await authorizeRecordAccess(req, db, ref);
  if (!authz.allowed) return authz.response;

  await ensureCollaborationSchema(db);

  const rawLastId =
    req.headers.get('last-event-id') ||
    new URL(req.url).searchParams.get('lastEventId') ||
    '';
  const parsedLastId = /^\d+$/.test(rawLastId.trim()) ? Number(rawLastId.trim()) : null;

  const encoder = new TextEncoder();
  const signal = req.signal;

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      let timerId: ReturnType<typeof setTimeout> | null = null;

      const closeStream = () => {
        if (closed) return;
        closed = true;
        if (timerId) {
          clearTimeout(timerId);
          timerId = null;
        }
        try {
          controller.close();
        } catch {}
      };

      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closeStream();
        }
      };

      const sendEvent = (eventName: string, data: unknown, eventId?: number | string) => {
        const idLine = eventId !== undefined ? `id: ${eventId}\n` : '';
        safeEnqueue(`${idLine}event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      // Resolve durable event cursor
      let lastEventId = 0;
      if (parsedLastId !== null) {
        lastEventId = parsedLastId;
      } else {
        try {
          const cursorRes = await db.query(
            `SELECT COALESCE(MAX(id), 0) AS max_id FROM student_record_events WHERE record_ref = $1`,
            [ref]
          );
          lastEventId = Number(cursorRes.rows[0]?.max_id || 0);
        } catch {
          lastEventId = 0;
        }
      }

      // Inform client of retry interval & initial cursor
      safeEnqueue(`retry: 2000\n`);
      sendEvent('connected', { record_ref: ref, cursor: lastEventId }, lastEventId);

      // Immediately replay any missed events when reconnecting with Last-Event-ID
      const flushNewEvents = async () => {
        const evRes = await db.query(
          `SELECT id, record_ref, version, updated_by_user_id, changed_fields, created_at
           FROM student_record_events
           WHERE record_ref = $1 AND id > $2
           ORDER BY id ASC
           LIMIT 25`,
          [ref, lastEventId]
        );
        for (const row of evRes.rows) {
          const idNum = Number(row.id);
          lastEventId = Math.max(lastEventId, idNum);
          sendEvent(
            'record_updated',
            {
              id: idNum,
              record_ref: row.record_ref,
              version: row.version,
              updated_by_user_id: row.updated_by_user_id,
              changed_fields: Array.isArray(row.changed_fields) ? row.changed_fields : [],
              updated_at: row.created_at,
            },
            idNum
          );
        }
      };

      if (parsedLastId !== null) {
        try {
          await flushNewEvents();
        } catch {}
      }

      // Send initial presence snapshot immediately
      let lastPresenceSignature = '';
      try {
        const viewers = await getActiveRecordViewers(db, ref);
        lastPresenceSignature = JSON.stringify(viewers);
        sendEvent('presence', { record_ref: ref, viewers });
      } catch {}

      const startedAt = Date.now();
      const MAX_STREAM_MS = 50_000; // Cleanly close before Vercel maxDuration (60s)
      let ticks = 0;

      const tick = async () => {
        if (closed || signal.aborted || Date.now() - startedAt > MAX_STREAM_MS) {
          closeStream();
          return;
        }

        ticks += 1;

        try {
          // 1. Check for newly committed record_updated events (sub-second push)
          await flushNewEvents();

          // 2. Check presence every 2nd tick (~1.6s) and push only when changed
          if (ticks % 2 === 0) {
            const viewers = await getActiveRecordViewers(db, ref);
            const sig = JSON.stringify(viewers);
            if (sig !== lastPresenceSignature) {
              lastPresenceSignature = sig;
              sendEvent('presence', { record_ref: ref, viewers });
            }
          }

          // 3. Keepalive ping every ~15s
          if (ticks % 18 === 0) {
            safeEnqueue(`: ping\n\n`);
          }
        } catch (err) {
          console.warn('[RECORD STREAM] Tick error for record stream:', (err as Error)?.message || 'unknown');
        }

        if (!closed && !signal.aborted) {
          timerId = setTimeout(tick, 800);
        }
      };

      signal.addEventListener('abort', closeStream);
      timerId = setTimeout(tick, 800);
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
