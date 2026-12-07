import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { authenticateServerRequest } from '@/lib/rbac';
import { ensureCollaborationSchema } from '@/lib/collaborationSchema';
import { resolveAvatarAsset } from '@/lib/avatarStorage';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    await ensureCollaborationSchema(db);
    const { userId } = await context.params;
    const numericId = Number(userId);

    const res = Number.isInteger(numericId)
      ? await db.query(`SELECT avatar_key FROM users WHERE id = $1`, [numericId])
      : await db.query(
          `SELECT avatar_key FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(COALESCE(user_id, '')) = LOWER($1)`,
          [userId]
        );

    const avatarKey: string | null = res.rows[0]?.avatar_key || null;
    if (!avatarKey) {
      return new NextResponse(null, { status: 404 });
    }

    const asset = await resolveAvatarAsset(avatarKey);
    if (!asset) {
      return new NextResponse(null, { status: 404 });
    }

    if (asset.type === 'redirect') {
      return NextResponse.redirect(asset.url, {
        status: 302,
        headers: {
          'Cache-Control': 'private, max-age=120',
        },
      });
    }

    return new NextResponse(new Uint8Array(asset.buffer), {
      status: 200,
      headers: {
        'Content-Type': asset.mimeType,
        'Cache-Control': 'private, max-age=120',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('[PROFILE AVATAR ASSET] Error:', err);
    return new NextResponse(null, { status: 500 });
  }
}
