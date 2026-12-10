import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { authenticateServerRequest } from '@/lib/rbac';
import { ensureUserPresenceTable } from '@/lib/presenceSchema';

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) {
      return NextResponse.json({ error: 'AUTHENTICATION_REQUIRED' }, { status: 401 });
    }

    await ensureUserPresenceTable(db);

    const user = auth.user;
    const role = (user.business_profile || user.role || '').toLowerCase();
    const isAdmin = role.includes('admin');
    const currentUserId = String(user.id || user.email);

    // Active presence within last 60 seconds, joined with users for secure avatar metadata (never exposes raw avatar_key)
    const res = await db.query(`
      SELECT up.user_id, up.session_id, up.user_name, up.user_role, up.is_idle, up.current_activity,
             up.active_record_type, up.active_record_ref, up.is_editing, up.last_heartbeat,
             u.id AS numeric_user_id,
             u.initials AS user_initials,
             (u.avatar_key IS NOT NULL AND u.avatar_key <> '') AS has_avatar,
             u.avatar_updated_at
      FROM user_presence up
      LEFT JOIN users u
        ON CAST(u.id AS TEXT) = up.user_id OR LOWER(u.email) = LOWER(up.user_id)
      WHERE up.last_heartbeat >= NOW() - INTERVAL '60 seconds'
      ORDER BY up.last_heartbeat DESC
    `);

    // Deduplicate by user_id (if any session for that user is online, user is online)
    const userMap = new Map<
      string,
      {
        id?: number;
        user_id: string;
        name: string;
        initials?: string;
        role: string;
        status: 'online' | 'idle' | 'offline';
        has_avatar: boolean;
        avatar_updated_at: string | null;
        activity?: string;
        session_count: number;
      }
    >();

    const recordCollaborators: Record<
      string,
      Array<{
        user_id: string;
        name: string;
        role: string;
        is_editing: boolean;
      }>
    > = {};

    for (const row of res.rows) {
      const uid = String(row.user_id);
      if (uid === currentUserId) {
        // Never display the logged-in user in their own Live Presence collaborator list
        continue;
      }
      const rowStatus: 'online' | 'idle' = row.is_idle ? 'idle' : 'online';
      const existing = userMap.get(uid);
      if (!existing) {
        userMap.set(uid, {
          id: row.numeric_user_id ?? undefined,
          user_id: uid,
          name: row.user_name,
          initials: row.user_initials || undefined,
          role: row.user_role,
          status: rowStatus,
          has_avatar: Boolean(row.has_avatar),
          avatar_updated_at: row.avatar_updated_at || null,
          activity: isAdmin ? row.current_activity || undefined : undefined,
          session_count: 1,
        });
      } else {
        existing.session_count += 1;
        if (rowStatus === 'online') existing.status = 'online';
      }

      if (row.active_record_type && row.active_record_ref) {
        const key = `${row.active_record_type}:${row.active_record_ref}`;
        if (!recordCollaborators[key]) {
          recordCollaborators[key] = [];
        }
        if (uid !== currentUserId) {
          const exists = recordCollaborators[key].some((c) => c.user_id === uid);
          if (!exists) {
            recordCollaborators[key].push({
              user_id: uid,
              name: row.user_name,
              role: row.user_role,
              is_editing: Boolean(row.is_editing),
            });
          }
        }
      }
    }

    return NextResponse.json({
      ok: true,
      users: Array.from(userMap.values()),
      collaborators: recordCollaborators,
    });
  } catch (err) {
    console.error('[PRESENCE USERS] Error:', err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
