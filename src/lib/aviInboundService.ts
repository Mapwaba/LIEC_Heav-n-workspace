import crypto from 'crypto';
import type { DBClient } from './db';
import type { AviPartnerId } from './aviEmailService';

export type PartnerDecision = 'APPROVED' | 'REJECTED' | 'INFO_REQUIRED';
export type AdminDecision = 'ADMIN_APPROVED' | 'ADMIN_REJECTED';

export const AUTHORISED_PARTNER_SENDERS: Record<AviPartnerId, string[]> = {
  yimmiline: ['noutatiemgyouri@yahoo.fr'],
  trustavi: ['contact@trust-avi.com', 'trustavi@yahoo.com'],
};

let aviDualDecisionSchemaEnsured = false;

export async function ensureAviDualDecisionSchema(db: DBClient): Promise<void> {
  if (aviDualDecisionSchemaEnsured) return;

  await db.query(`ALTER TABLE avi_requests ADD COLUMN IF NOT EXISTS partner_decision VARCHAR(32)`).catch(() => {});
  await db.query(`ALTER TABLE avi_requests ADD COLUMN IF NOT EXISTS partner_decision_at TIMESTAMPTZ`).catch(() => {});
  await db.query(`ALTER TABLE avi_requests ADD COLUMN IF NOT EXISTS partner_decision_sender VARCHAR(255)`).catch(() => {});
  await db.query(`ALTER TABLE avi_requests ADD COLUMN IF NOT EXISTS admin_decision VARCHAR(32)`).catch(() => {});
  await db.query(`ALTER TABLE avi_requests ADD COLUMN IF NOT EXISTS admin_decision_by VARCHAR(160)`).catch(() => {});
  await db.query(`ALTER TABLE avi_requests ADD COLUMN IF NOT EXISTS admin_decision_at TIMESTAMPTZ`).catch(() => {});
  await db.query(`ALTER TABLE avi_requests ADD COLUMN IF NOT EXISTS admin_decision_note TEXT`).catch(() => {});
  await db.query(`ALTER TABLE avi_requests ADD COLUMN IF NOT EXISTS decision_conflict BOOLEAN DEFAULT FALSE`).catch(() => {});

  await db
    .query(
      `CREATE TABLE IF NOT EXISTS avi_partner_responses (
        id SERIAL PRIMARY KEY,
        svix_id VARCHAR(128) UNIQUE NOT NULL,
        email_id VARCHAR(255) UNIQUE,
        avi_ref VARCHAR(64),
        matched_partner_id VARCHAR(32),
        sender_email VARCHAR(255) NOT NULL,
        auth_verdict VARCHAR(32),
        subject VARCHAR(500),
        raw_text_body TEXT,
        attachments_meta_json JSONB,
        parsed_decision VARCHAR(32),
        processing_status VARCHAR(48) NOT NULL,
        review_notes TEXT,
        received_at TIMESTAMPTZ DEFAULT NOW(),
        processed_at TIMESTAMPTZ
      )`
    )
    .catch(() => {});

  aviDualDecisionSchemaEnsured = true;
}

/**
 * Verifies Resend/Svix HMAC-SHA256 webhook signature over the exact raw request body
 * with a 5-minute replay tolerance window.
 */
export function verifySvixSignature(params: {
  rawBody: string;
  svixId: string | null;
  svixTimestamp: string | null;
  svixSignature: string | null;
  secret: string;
  nowSeconds?: number;
}): { valid: boolean; reason?: string } {
  const { rawBody, svixId, svixTimestamp, svixSignature, secret } = params;
  if (!svixId || !svixTimestamp || !svixSignature) {
    return { valid: false, reason: 'Missing Svix signature headers.' };
  }
  const ts = Number(svixTimestamp);
  if (!Number.isFinite(ts)) {
    return { valid: false, reason: 'Invalid Svix timestamp.' };
  }
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > 300) {
    return { valid: false, reason: 'Svix webhook timestamp outside 5-minute tolerance window.' };
  }

  const secretBytes = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expectedSig = crypto.createHmac('sha256', secretBytes).update(signedContent).digest('base64');

  const candidates = svixSignature
    .split(/\s+/)
    .map((part) => part.replace(/^v1,/, '').trim())
    .filter(Boolean);

  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  for (const cand of candidates) {
    const candBuf = Buffer.from(cand, 'utf8');
    if (candBuf.length === expectedBuf.length && crypto.timingSafeEqual(candBuf, expectedBuf)) {
      return { valid: true };
    }
  }
  return { valid: false, reason: 'Invalid Svix webhook signature.' };
}

export function normalizeSenderEmail(rawFrom: string | null | undefined): string {
  const str = String(rawFrom || '').trim();
  const angle = str.match(/<([^>]+)>/);
  return (angle ? angle[1] : str).trim().toLowerCase();
}

export function resolveAuthorisedPartnerBySender(senderEmail: string): AviPartnerId | null {
  const norm = normalizeSenderEmail(senderEmail);
  for (const [partnerId, allowed] of Object.entries(AUTHORISED_PARTNER_SENDERS)) {
    if (allowed.includes(norm)) return partnerId as AviPartnerId;
  }
  return null;
}

/**
 * Evaluates SPF / DKIM / DMARC email authentication results.
 * Allowlisting alone is NEVER sufficient for automatic approval; at least DKIM or DMARC must pass,
 * and neither SPF/DKIM/DMARC may explicitly fail.
 */
export function evaluateEmailAuthHeaders(auth: {
  spf?: string | null;
  dkim?: string | null;
  dmarc?: string | null;
}): { authenticated: boolean; verdict: string } {
  const spf = String(auth.spf || '').toLowerCase();
  const dkim = String(auth.dkim || '').toLowerCase();
  const dmarc = String(auth.dmarc || '').toLowerCase();

  if (spf === 'fail' || dkim === 'fail' || dmarc === 'fail') {
    return { authenticated: false, verdict: `auth_fail(spf=${spf || 'none'},dkim=${dkim || 'none'},dmarc=${dmarc || 'none'})` };
  }
  if (dkim === 'pass' || dmarc === 'pass') {
    return { authenticated: true, verdict: `auth_pass(spf=${spf || 'none'},dkim=${dkim || 'none'},dmarc=${dmarc || 'none'})` };
  }
  return { authenticated: false, verdict: `auth_unverified(spf=${spf || 'none'},dkim=${dkim || 'none'},dmarc=${dmarc || 'none'})` };
}

export function extractAviRef(sources: Array<string | null | undefined>): string | null {
  for (const src of sources) {
    if (!src) continue;
    const match = src.match(/\bAVI-\d{4}-\d{3,}\b/i);
    if (match) return match[0].toUpperCase();
  }
  return null;
}

/**
 * Strict structured decision parser: never auto-approves arbitrary free-text prose.
 */
export function parseStructuredPartnerDecision(text: string | null | undefined): PartnerDecision | null {
  const content = String(text || '').trim();
  if (!content) return null;

  const hasApproved = /\[DECISION:\s*APPROVED\]|\bSTATUS:\s*APPROVED\b|\bAVIS:\s*APPROUV[ÉE]\b/i.test(content);
  const hasRejected = /\[DECISION:\s*REJECTED\]|\bSTATUS:\s*REJECTED\b|\bAVIS:\s*REFUS[ÉE]\b/i.test(content);
  const hasInfo = /\[DECISION:\s*INFO_REQUIRED\]|\bSTATUS:\s*INFO_REQUIRED\b|\bCOMPLEMENT\s+D'INFORMATION\b/i.test(content);

  const matches = [hasApproved, hasRejected, hasInfo].filter(Boolean).length;
  if (matches !== 1) return null; // Ambiguous or missing structured marker -> manual_review

  if (hasApproved) return 'APPROVED';
  if (hasRejected) return 'REJECTED';
  return 'INFO_REQUIRED';
}

/**
 * Evaluates dual-decision conflict between independent Partner and Admin channels.
 * Never overwrites either channel; flags contradictory decisions explicitly.
 */
export function evaluateDecisionConflict(
  partnerDecision: string | null | undefined,
  adminDecision: string | null | undefined
): boolean {
  if (!partnerDecision || !adminDecision) return false;
  if (partnerDecision === 'APPROVED' && adminDecision === 'ADMIN_REJECTED') return true;
  if (partnerDecision === 'REJECTED' && adminDecision === 'ADMIN_APPROVED') return true;
  return false;
}
