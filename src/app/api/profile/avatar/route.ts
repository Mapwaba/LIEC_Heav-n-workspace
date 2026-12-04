import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { authenticateServerRequest } from '@/lib/rbac';
import { ensureCollaborationSchema } from '@/lib/collaborationSchema';
import {
  validateAvatarBuffer,
  storeUserAvatar,
  removeStoredAvatar,
  MAX_AVATAR_BYTES,
} from '@/lib/avatarStorage';

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    await ensureCollaborationSchema(db);
    const res = await db.query(
      `SELECT id, initials, name, avatar_key, avatar_updated_at FROM users WHERE id = $1`,
      [auth.user.id]
    );
    const row = res.rows[0];
    return NextResponse.json({
      ok: true,
      user_id: auth.user.id,
      has_avatar: Boolean(row?.avatar_key),
      avatar_updated_at: row?.avatar_updated_at ? new Date(row.avatar_updated_at).getTime() : null,
      initials: row?.initials || auth.user.initials,
    });
  } catch (err: any) {
    console.error('[PROFILE AVATAR GET] Error:', err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    await ensureCollaborationSchema(db);

    // Strictly scoped to the authenticated user — never trust any client-supplied user_id
    const currentUserId = auth.user.id;

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json({ error: 'Multipart form data with a file field is required.' }, { status: 400 });
    }

    const file = formData.get('file');
    if (!file || typeof file === 'string') {
      return NextResponse.json({ error: 'No image file provided.' }, { status: 400 });
    }

    if (file.size > MAX_AVATAR_BYTES) {
      return NextResponse.json(
        { error: 'Image exceeds the maximum allowed size of 5 MB.' },
        { status: 413 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const validation = validateAvatarBuffer(buffer, file.type);
    if (!validation.valid || !validation.mimeType || !validation.extension) {
      return NextResponse.json({ error: validation.error || 'Invalid image file.' }, { status: 400 });
    }

    // Fetch existing avatar_key so we can clean it up after successful replacement
    const prevRes = await db.query(`SELECT avatar_key FROM users WHERE id = $1`, [currentUserId]);
    const previousKey: string | null = prevRes.rows[0]?.avatar_key || null;

    const uploaded = await storeUserAvatar(
      currentUserId,
      buffer,
      validation.mimeType,
      validation.extension
    );
    if (!uploaded.success || !uploaded.key) {
      return NextResponse.json(
        { error: uploaded.error || 'Failed to store profile photo.' },
        { status: 500 }
      );
    }

    const updatedRes = await db.query(
      `UPDATE users
       SET avatar_key = $1, avatar_updated_at = NOW()
       WHERE id = $2
       RETURNING avatar_updated_at`,
      [uploaded.key, currentUserId]
    );

    if (previousKey && previousKey !== uploaded.key) {
      await removeStoredAvatar(previousKey);
    }

    const updatedAtMs = updatedRes.rows[0]?.avatar_updated_at
      ? new Date(updatedRes.rows[0].avatar_updated_at).getTime()
      : Date.now();

    return NextResponse.json({
      ok: true,
      user_id: currentUserId,
      has_avatar: true,
      avatar_updated_at: updatedAtMs,
    });
  } catch (err: any) {
    console.error('[PROFILE AVATAR POST] Error:', err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    await ensureCollaborationSchema(db);
    const currentUserId = auth.user.id;

    const prevRes = await db.query(`SELECT avatar_key FROM users WHERE id = $1`, [currentUserId]);
    const previousKey: string | null = prevRes.rows[0]?.avatar_key || null;

    const updatedRes = await db.query(
      `UPDATE users
       SET avatar_key = NULL, avatar_updated_at = NOW()
       WHERE id = $1
       RETURNING avatar_updated_at`,
      [currentUserId]
    );

    if (previousKey) {
      await removeStoredAvatar(previousKey);
    }

    const updatedAtMs = updatedRes.rows[0]?.avatar_updated_at
      ? new Date(updatedRes.rows[0].avatar_updated_at).getTime()
      : Date.now();

    return NextResponse.json({
      ok: true,
      user_id: currentUserId,
      has_avatar: false,
      avatar_updated_at: updatedAtMs,
    });
  } catch (err: any) {
    console.error('[PROFILE AVATAR DELETE] Error:', err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
