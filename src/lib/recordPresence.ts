import { NextRequest, NextResponse } from 'next/server';
import type { DBClient } from '@/lib/db';
import { authenticateServerRequest, evaluateModuleAccess } from '@/lib/rbac';
import { ensureCollaborationSchema } from '@/lib/collaborationSchema';

export interface RecordViewerAvatar {
  user_id: string;
  initials: string;
  has_avatar: boolean;
  avatar_updated_at: number | null;
}

export async function authorizeRecordAccess(
  req: NextRequest,
  db: DBClient,
  ref: string
) {
  const auth = await authenticateServerRequest(req, db);
  if (!auth.success) return { allowed: false as const, response: auth.response };

  const access = evaluateModuleAccess(auth.user, 'candidats');
  if (!access.allowed) {
    return {
      allowed: false as const,
      response: NextResponse.json({ error: access.reason || 'Forbidden' }, { status: 403 }),
    };
  }

  if (access.scope === 'relevant_avi_only') {
    const linkCheck = await db.query(
      `SELECT 1 FROM avi_requests WHERE student_ref = $1
       UNION
       SELECT 1 FROM prepa_payments WHERE candidate_ref = $1`,
      [ref]
    );
    if (linkCheck.rows.length === 0) {
      return {
        allowed: false as const,
        response: NextResponse.json(
          { error: 'Access denied to this student record.' },
          { status: 403 }
        ),
      };
    }
  }

  return { allowed: true as const, user: auth.user };
}

export async function getActiveRecordViewers(
  db: DBClient,
  recordRef: string
): Promise<RecordViewerAvatar[]> {
  await ensureCollaborationSchema(db);
  const res = await db.query(
    `SELECT DISTINCT ON (p.user_id)
            p.user_id,
            u.initials,
            u.name,
            u.avatar_key,
            u.avatar_updated_at
     FROM student_record_presence p
     LEFT JOIN users u ON CAST(u.id AS TEXT) = p.user_id
     WHERE p.record_ref = $1
       AND p.expires_at > NOW()
     ORDER BY p.user_id, p.last_heartbeat DESC`,
    [recordRef]
  );

  return res.rows.map((row: any) => {
    const fallbackInitials = row.initials
      ? String(row.initials).slice(0, 2).toUpperCase()
      : row.name
      ? String(row.name)
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((p: string) => p[0]?.toUpperCase() || '')
          .join('')
      : 'LH';

    return {
      user_id: String(row.user_id),
      initials: fallbackInitials,
      has_avatar: Boolean(row.avatar_key),
      avatar_updated_at: row.avatar_updated_at ? new Date(row.avatar_updated_at).getTime() : null,
    };
  });
}
