/**
 * LIEC Heav’n — User Profile Photo Storage & Validation
 *
 * Reuses the existing Neon S3 SigV4 storage engine (src/lib/storage.ts).
 * - Supports JPEG, PNG, and WebP up to 5 MB.
 * - Validates binary magic bytes on the server (never trusts browser extension alone).
 * - Never stores Base64 image data inside PostgreSQL.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { uploadDocument, deleteDocument, getSignedDownloadUrl, isStorageConfigured } from './storage';

export const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_AVATAR_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export interface AvatarValidationResult {
  valid: boolean;
  error?: string;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  extension?: '.jpg' | '.png' | '.webp';
}

/**
 * Detects genuine image format from binary magic bytes and validates size & MIME concordance.
 */
export function validateAvatarBuffer(
  buffer: Buffer,
  declaredMimeType?: string
): AvatarValidationResult {
  if (!buffer || buffer.length === 0) {
    return { valid: false, error: 'Image file cannot be empty.' };
  }
  if (buffer.length > MAX_AVATAR_BYTES) {
    return {
      valid: false,
      error: `Image exceeds the 5 MB limit (${(buffer.length / (1024 * 1024)).toFixed(2)} MB received).`,
    };
  }
  if (buffer.length < 12) {
    return { valid: false, error: 'File is too small to be a valid JPEG, PNG, or WebP image.' };
  }

  let detectedMime: 'image/jpeg' | 'image/png' | 'image/webp' | null = null;
  let detectedExt: '.jpg' | '.png' | '.webp' | null = null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    detectedMime = 'image/jpeg';
    detectedExt = '.jpg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  else if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    detectedMime = 'image/png';
    detectedExt = '.png';
  }
  // WebP: RIFF....WEBP
  else if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    detectedMime = 'image/webp';
    detectedExt = '.webp';
  }

  if (!detectedMime || !detectedExt) {
    return {
      valid: false,
      error: 'Unsupported or invalid image content. Only genuine JPEG, PNG, and WebP images are accepted.',
    };
  }

  const normalizedDeclared = (declaredMimeType || '').trim().toLowerCase();
  if (
    normalizedDeclared &&
    normalizedDeclared !== 'application/octet-stream' &&
    normalizedDeclared !== detectedMime &&
    !(normalizedDeclared === 'image/jpg' && detectedMime === 'image/jpeg')
  ) {
    return {
      valid: false,
      error: `Image content (${detectedMime}) does not match declared MIME type (${normalizedDeclared}).`,
    };
  }

  return {
    valid: true,
    mimeType: detectedMime,
    extension: detectedExt,
  };
}

function getLocalAvatarDir(): string {
  const dir = path.join(process.cwd(), '.local-avatars');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/**
 * Uploads a validated profile photo to S3 (or local filesystem fallback in non-production dev when S3 is unconfigured).
 */
export async function storeUserAvatar(
  userId: string | number,
  buffer: Buffer,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  extension: '.jpg' | '.png' | '.webp'
): Promise<{ success: boolean; key?: string; error?: string }> {
  const randomId = crypto.randomBytes(12).toString('hex');
  const key = `avatars/${String(userId)}/${randomId}${extension}`;

  if (isStorageConfigured()) {
    const res = await uploadDocument(key, buffer, mimeType);
    if (!res.success) {
      return { success: false, error: res.error || 'Failed to upload avatar to object storage.' };
    }
    return { success: true, key };
  }

  // Local development fallback (never Base64 in PostgreSQL)
  if (process.env.NODE_ENV !== 'production' || !process.env.VERCEL) {
    const localPath = path.join(getLocalAvatarDir(), `${String(userId)}_${randomId}${extension}`);
    fs.writeFileSync(localPath, buffer);
    return { success: true, key: `local:${path.basename(localPath)}` };
  }

  return { success: false, error: 'Object storage is not configured for this environment.' };
}

/**
 * Safely deletes a previous avatar object when replaced or removed.
 */
export async function removeStoredAvatar(avatarKey: string | null | undefined): Promise<void> {
  if (!avatarKey) return;
  try {
    if (avatarKey.startsWith('local:')) {
      const fileName = path.basename(avatarKey.slice('local:'.length));
      const fullPath = path.join(getLocalAvatarDir(), fileName);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      return;
    }
    if (isStorageConfigured()) {
      await deleteDocument(avatarKey).catch(() => {});
    }
  } catch (err) {
    console.warn('[AVATAR STORAGE] Non-fatal cleanup error:', err);
  }
}

/**
 * Resolves an avatar key into either a signed S3 URL or a local file buffer.
 */
export async function resolveAvatarAsset(
  avatarKey: string
): Promise<
  | { type: 'redirect'; url: string }
  | { type: 'buffer'; buffer: Buffer; mimeType: string }
  | null
> {
  if (!avatarKey) return null;

  if (avatarKey.startsWith('local:')) {
    const fileName = path.basename(avatarKey.slice('local:'.length));
    const fullPath = path.join(getLocalAvatarDir(), fileName);
    if (!fs.existsSync(fullPath)) return null;
    const buffer = fs.readFileSync(fullPath);
    const ext = path.extname(fileName).toLowerCase();
    const mimeType =
      ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return { type: 'buffer', buffer, mimeType };
  }

  const signed = await getSignedDownloadUrl(avatarKey, 300);
  if (!signed || !signed.success || !signed.url) return null;
  return { type: 'redirect', url: signed.url };
}
