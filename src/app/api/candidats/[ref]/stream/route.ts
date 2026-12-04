import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { ensureCollaborationSchema } from '@/lib/collaborationSchema';
import { authorizeRecordAccess, getActiveRecordViewers } from '@/lib/recordPresence';

export const dynamic = 'force-dynamic';

/**
 * Authenticated Server-Sent Events (SSE) stream for a specific student record.
 * Pushes:
 *  - `presence`: deduplicated active viewers of this exact student record
 *  - `record_updated`: metadata-only notification immediately after a DB commit
 *
 * Works across all serverless instances via PostgreSQL without requiring a paid external broker.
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

  const encoder = new TextEncoder();
  const signal = req.signal;

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      const sendEvent = (eventName: string, data: unknown) => {
        safeEnqueue(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      // Initial cursor for student_record_events
      let lastEventId = 0;
      try {
        const cursorRes = await db.query(
          `SELECT COALESCE(MAX(id), 0) AS max_id FROM student_record_events WHERE record_ref = $1`,
          [ref]
        );
        lastEventId = Number(cursorRes.rows[0]?.max_id || 0);
      } catch {
        lastEventId = 0;
      }

      // Send initial presence snapshot immediately
      let lastPresenceSignature = '';
      try {
        const viewers = await getActiveRecordViewers(db, ref);
        lastPresenceSignature = JSON.stringify(viewers);
        sendEvent('presence', { record_ref: ref, viewers });
      } catch {}

      const startedAt = Date.now();
      const MAX_STREAM_MS = 50_000; // Cleanly close before serverless timeout; EventSource auto-reconnects
      let ticks = 0;

      const tick = async () => {
        if (closed || signal.aborted || Date.now() - startedAt > MAX_STREAM_MS) {
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {}
          }
          return;
        }

        ticks += 1;

        try {
          // 1. Check for newly committed record_updated events (sub-second push)
          const evRes = await db.query(
            `SELECT id, record_ref, version, updated_by_user_id, changed_fields, created_at
             FROM student_record_events
             WHERE record_ref = $1 AND id > $2
             ORDER BY id ASC
             LIMIT 10`,
            [ref, lastEventId]
          );

          for (const row of evRes.rows) {
            lastEventId = Math.max(lastEventId, Number(row.id));
            sendEvent('record_updated', {
              id: row.id,
              record_ref: row.record_ref,
              version: row.version,
              updated_by_user_id: row.updated_by_user_id,
              changed_fields: Array.isArray(row.changed_fields) ? row.changed_fields : [],
              updated_at: row.created_at,
            });
          }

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
          console.warn('[RECORD STREAM] Tick error:', err);
        }

        if (!closed && !signal.aborted) {
          setTimeout(tick, 800);
        }
      };

      signal.addEventListener('abort', () => {
        closed = true;
        try {
          controller.close();
        } catch {}
      });

      setTimeout(tick, 800);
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
