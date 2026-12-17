import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { allocateDemandeRef } from '@/lib/referenceAllocator';
import { authenticateServerRequest, evaluateModuleAccess } from '@/lib/rbac';
import { ensurePublicIntakeSchema } from '@/lib/publicIntakeSchema';
import {
  normalizeIntakeToEnglish,
  canRetryIntakeTranslation,
  mergeTranslationRetryResult,
} from '@/lib/intakeTranslator';

const MAX_REPLAY_WINDOW_SEC = 300; // 5 minutes

function getPublicIntakeSecret(): string | null {
  const secret = process.env.PUBLICLIEC_INTAKE_SECRET?.trim();
  return secret && secret.length >= 24 ? secret : null;
}

function verifyIntakeSignature(
  rawBody: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  secret: string
): { valid: boolean; reason?: string } {
  if (!timestampHeader || !signatureHeader) {
    return { valid: false, reason: 'Missing intake authentication headers.' };
  }
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts)) {
    return { valid: false, reason: 'Invalid intake timestamp.' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > MAX_REPLAY_WINDOW_SEC) {
    return { valid: false, reason: 'Intake signature timestamp expired.' };
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${rawBody}`)
    .digest('hex');

  const sigBuf = Buffer.from(signatureHeader.trim(), 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'Invalid intake signature.' };
  }
  return { valid: true };
}

function resolveCountryMeta(countryName: string): { code: string; flag: string } {
  const c = (countryName || '').toLowerCase();
  if (c.includes('brazza') || c === 'congo' || c.includes('république du congo')) {
    return { code: 'CG', flag: '🇨🇬' };
  }
  if (c.includes('cameroun') || c.includes('cameroon')) return { code: 'CM', flag: '🇨🇲' };
  if (c.includes('gabon')) return { code: 'GA', flag: '🇬🇦' };
  if (c.includes('ivoire')) return { code: 'CI', flag: '🇨🇮' };
  if (c.includes('sénégal') || c.includes('senegal')) return { code: 'SN', flag: '🇸🇳' };
  if (c.includes('bénin') || c.includes('benin')) return { code: 'BJ', flag: '🇧🇯' };
  if (c.includes('togo')) return { code: 'TG', flag: '🇹🇬' };
  return { code: 'CD', flag: '🇨🇩' };
}

/**
 * GET /api/public-intake
 * Authenticated staff endpoint returning online website submissions (Channel A only).
 * Finance Officers are blocked; Admin & Secretary are authorised.
 */
export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    const access = evaluateModuleAccess(auth.user, 'demandes');
    if (!access.allowed) {
      return NextResponse.json({ error: access.reason || 'Forbidden' }, { status: 403 });
    }

    await ensurePublicIntakeSchema(db);

    const res = await db.query(
      `SELECT id, ref, full_name, email, phone, country_name, flag AS country_flag, city,
              program, budget_range, status, adviser AS assigned_to, parent_full_name, parent_phone,
              graduation_year, current_activity, final_year_university,
              intake_source, intake_submitted_at, created_at,
              intake_original_language, intake_english_translations_json,
              intake_translation_status, intake_translated_at, intake_translation_error
       FROM demandes
       WHERE intake_source = 'public_website_prepa'
         AND COALESCE(is_archived, FALSE) = FALSE
         AND COALESCE(status, '') NOT IN ('Archived', 'Archivé')
       ORDER BY COALESCE(intake_submitted_at, created_at) DESC
       LIMIT 200`
    );

    return NextResponse.json({
      ok: true,
      submissions: res.rows,
      total: res.rows.length,
    });
  } catch (err: any) {
    console.error('[PUBLIC INTAKE GET] Error:', err?.message || err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}

/**
 * POST /api/public-intake
 * Dedicated server-to-server endpoint for LIEC public website online applications (Channel A).
 * - Requires valid HMAC-SHA256 signature (`PUBLIC_INTAKE_SECRET`).
 * - Idempotent via `idempotency_key` (prevents duplicates on retry/double-submit).
 * - Does NOT send automatic applicant qualification emails (only staff qualification triggers applicant email).
 */
export async function POST(req: NextRequest) {
  try {
    const secret = getPublicIntakeSecret();
    if (!secret) {
      return NextResponse.json(
        { error: 'Public intake authentication secret is not configured.' },
        { status: 503 }
      );
    }

    const rawBody = await req.text();
    const sigCheck = verifyIntakeSignature(
      rawBody,
      req.headers.get('x-liec-intake-timestamp'),
      req.headers.get('x-liec-intake-signature'),
      secret
    );
    if (!sigCheck.valid) {
      return NextResponse.json({ error: sigCheck.reason || 'Unauthorized' }, { status: 401 });
    }

    let body: Record<string, any>;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
    }

    const fullName = String(body.full_name || body.nom_complet || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || body.telephone || '').trim();
    const program = String(body.program || body.ecole_partenaire || '').trim();
    const idempotencyKey = String(body.idempotency_key || '').trim().slice(0, 128);

    if (!fullName || fullName.length < 2 || fullName.length > 100) {
      return NextResponse.json({ error: 'Valid student full name is required.' }, { status: 400 });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Valid student email is required.' }, { status: 400 });
    }
    const phoneDigits = phone.replace(/\D/g, '');
    if (phoneDigits.length < 8 || phoneDigits.length > 14) {
      return NextResponse.json({ error: 'Valid phone number (8-14 digits) is required.' }, { status: 400 });
    }
    if (!program || program.length < 3 || program.length > 180) {
      return NextResponse.json({ error: 'Valid partner school selection is required.' }, { status: 400 });
    }

    const db = await getDb();
    await ensurePublicIntakeSchema(db);

    // Idempotency check: prevent duplicate records on retries or double-submits
    if (idempotencyKey) {
      const existing = await db.query(
        `SELECT ref, status, created_at FROM demandes WHERE idempotency_key = $1`,
        [idempotencyKey]
      );
      if (existing.rows.length > 0) {
        return NextResponse.json({
          ok: true,
          duplicate: true,
          ref: existing.rows[0].ref,
          status: existing.rows[0].status,
        });
      }
    }

    const countryName = String(body.country_name || body.country || 'RDC').trim().slice(0, 80);
    const { code: countryCode, flag: countryFlag } = resolveCountryMeta(countryName);
    const city = String(body.city || body.ville_origine || '').trim().slice(0, 100);
    const parentFullName = String(body.parent_full_name || body.parent_name || '').trim().slice(0, 120);
    const parentPhone = String(body.parent_phone || '').trim().slice(0, 30);
    const budgetRange = String(body.budget_range || body.budget_annuel || 'Non renseigné').trim().slice(0, 80);
    const graduationYear = String(body.graduation_year || body.annee_diplome || '').trim().slice(0, 10);
    const currentActivity = String(body.current_activity || body.activite_actuelle || '').trim().slice(0, 60);
    const finalYearUniversity = String(body.final_year_university || body.derniere_annee_univ || '').trim().slice(0, 10);

    const ref = await allocateDemandeRef(db);
    const parts = fullName.split(/\s+/);
    const initials =
      parts.length >= 2
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
        : fullName.slice(0, 2).toUpperCase();

    await db.query(
      `INSERT INTO demandes (
        ref, initials, full_name, email, phone, country_code, country_name, flag, city,
        nationality, program, service_pole, target_cities, current_level,
        budget_range, status, expected_start, application_year, submitted_at,
        parent_full_name, parent_phone,
        graduation_year, current_activity, final_year_university,
        idempotency_key, intake_source, intake_submitted_at, created_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9,
        $10, $11, 'LIEC - France Prépa', 'Lyon', 'Candidat en ligne',
        $12, 'Nouveau', 'Rentrée 2027-2028', '2027–2028', NOW(),
        $13, $14,
        $15, $16, $17,
        $18, 'public_website_prepa', NOW(), NOW()
      )`,
      [
        ref,
        initials,
        fullName,
        email,
        phone,
        countryCode,
        countryName,
        countryFlag,
        city || countryName,
        countryName,
        program,
        budgetRange,
        parentFullName || null,
        parentPhone || null,
        graduationYear || null,
        currentActivity || null,
        finalYearUniversity || null,
        idempotencyKey || null,
      ]
    );

    await db
      .query(
        `INSERT INTO audit_logs (actor, action, entity_ref, outcome, details)
         VALUES ('Public Website Intake', 'ONLINE_APPLICATION_RECEIVED', $1, 'Success', $2)`,
        [ref, `Channel A online submission persisted (${countryName} • ${program}). No automatic applicant email sent.`]
      )
      .catch(() => {});

    // Best-effort free English normalisation (original columns remain untouched; never blocks or fails intake)
    try {
      const existingRes = await db.query(
        `SELECT intake_translation_status, intake_translation_source_hash,
                intake_english_translations_json, intake_translated_at
         FROM demandes WHERE ref = $1`,
        [ref]
      );
      const existing = existingRes.rows?.[0] || {};
      const candidateTr = await normalizeIntakeToEnglish({
        current_activity: currentActivity || null,
        budget_range: budgetRange || null,
        program,
      });
      if (canRetryIntakeTranslation(existing, candidateTr.source_hash)) {
        const tr = mergeTranslationRetryResult(existing, candidateTr);
        await db.query(
          `UPDATE demandes SET
             intake_original_language = $1,
             intake_english_translations_json = $2::jsonb,
             intake_translation_status = $3,
             intake_translation_source_hash = $4,
             intake_translated_at = $5,
             intake_translation_error = $6
           WHERE ref = $7
             AND (
               COALESCE(intake_translation_status, '') NOT IN ('completed', 'not_needed')
               OR intake_translation_source_hash IS DISTINCT FROM $4
             )`,
          [
            tr.original_language,
            tr.english_translations ? JSON.stringify(tr.english_translations) : null,
            tr.translation_status,
            tr.source_hash,
            tr.translated_at,
            tr.translation_error,
            ref,
          ]
        );
      }
    } catch {
      // Non-fatal: original application is already committed
    }

    return NextResponse.json(
      {
        ok: true,
        duplicate: false,
        ref,
        intake_source: 'public_website_prepa',
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error('[PUBLIC INTAKE POST] Error:', err?.message || err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
