import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/session';
import { ensureCollaborationSchema } from '@/lib/collaborationSchema';
import { authorizeRecordAccess, getActiveRecordViewers } from '@/lib/recordPresence';

function resolveSessionId(req: NextRequest, userId: string): string {
  const rawToken =
    req.cookies.get(SESSION_COOKIE_NAME)?.value ||
    req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ||
    '';
  const verified = rawToken ? verifySessionToken(rawToken) : null;
  if (verified && verified.valid && verified.payload.jti) {
    return String(verified.payload.jti);
  }
  return `sess_${userId}`;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ ref: string }> }
) {
  try {
    const { ref } = await context.params;
    const db = await getDb();
    const authz = await authorizeRecordAccess(req, db, ref);
    if (!authz.allowed) return authz.response;

    const viewers = await getActiveRecordViewers(db, ref);
    return NextResponse.json({ ok: true, record_ref: ref, viewers });
  } catch (err) {
    console.error('[RECORD PRESENCE GET] Error:', err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ ref: string }> }
) {
  try {
    const { ref } = await context.params;
    const db = await getDb();
    const authz = await authorizeRecordAccess(req, db, ref);
    if (!authz.allowed) return authz.response;

    await ensureCollaborationSchema(db);
    const userId = String(authz.user.id);
    const sessionId = resolveSessionId(req, userId);
    const body = await req.json().catch(() => ({}));
    const tabId = String(body.tab_id || 'default').slice(0, 120);

    await db.query(
      `INSERT INTO student_record_presence (record_ref, user_id, session_id, tab_id, last_heartbeat, expires_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW() + INTERVAL '45 seconds')
       ON CONFLICT (record_ref, user_id, session_id, tab_id) DO UPDATE SET
         last_heartbeat = NOW(),
         expires_at = NOW() + INTERVAL '45 seconds'`,
      [ref, userId, sessionId, tabId]
    );

    await db
      .query(`DELETE FROM student_record_presence WHERE expires_at < NOW() - INTERVAL '15 seconds'`)
      .catch(() => {});

    const viewers = await getActiveRecordViewers(db, ref);
    return NextResponse.json({ ok: true, record_ref: ref, viewers });
  } catch (err) {
    console.error('[RECORD PRESENCE POST] Error:', err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ ref: string }> }
) {
  try {
    const { ref } = await context.params;
    const db = await getDb();
    const authz = await authorizeRecordAccess(req, db, ref);
    if (!authz.allowed) return authz.response;

    await ensureCollaborationSchema(db);
    const userId = String(authz.user.id);
    const sessionId = resolveSessionId(req, userId);
    const { searchParams } = new URL(req.url);
    const tabId = searchParams.get('tab_id');

    if (tabId) {
      await db.query(
        `DELETE FROM student_record_presence
         WHERE record_ref = $1 AND user_id = $2 AND session_id = $3 AND tab_id = $4`,
        [ref, userId, sessionId, tabId.slice(0, 120)]
      );
    } else {
      await db.query(
        `DELETE FROM student_record_presence
         WHERE record_ref = $1 AND user_id = $2 AND session_id = $3`,
        [ref, userId, sessionId]
      );
    }

    return NextResponse.json({ ok: true, record_ref: ref });
  } catch (err) {
    console.error('[RECORD PRESENCE DELETE] Error:', err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
