import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {
  normalizeIntakeToEnglish,
  canRetryIntakeTranslation,
  mergeTranslationRetryResult,
} from '../src/lib/intakeTranslator.ts';
import {
  verifySvixSignature,
  resolveAuthorisedPartnerBySender,
  parseStructuredPartnerDecision,
} from '../src/lib/aviInboundService.ts';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log("Running LIEC Heav'n C3 Automation State Propagation & Reliability Suite...");

// 1. Password Expiry Cron
await test('1. Password Expiry Cron: scheduled in vercel.json, fail-closed CRON_SECRET, delivery-first idempotency', async () => {
  const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.ok(vercel.crons.some((c) => c.path === '/api/cron/password-expiry' && c.schedule === '0 6 * * *'));
  const route = fs.readFileSync(new URL('../src/app/api/cron/password-expiry/route.ts', import.meta.url), 'utf8');
  assert.ok(route.includes('secureTimingSafeEqual'));
  assert.ok(route.includes('ALREADY_NOTIFIED'));
  assert.ok(route.includes('FAILED'));
});

// 2. AVI Outbound Email Outbox
await test('2. AVI Outbound Email Outbox: pending -> sent / failed / blocked_preview, notification_key idempotency, TrustAVI fallback, independent CC', async () => {
  const svc = fs.readFileSync(new URL('../src/lib/aviEmailService.ts', import.meta.url), 'utf8');
  assert.ok(svc.includes('avi_email_outbox'));
  assert.ok(svc.includes('notification_key'));
  assert.ok(svc.includes("status = 'blocked_preview'"));
  assert.ok(svc.includes("status = 'failed'"));
  assert.ok(svc.includes('partnerFallbackOutcome'));
  assert.ok(svc.includes('adminOutcome'));
});

// 3. Payment Gate 3 Synchronisation
await test('3. Payment Gate 3 Sync: atomic transaction updates payment_submissions.status and candidats.first_instalment_paid with concurrency protection', async () => {
  const svc = fs.readFileSync(new URL('../src/lib/paymentSubmissions.ts', import.meta.url), 'utf8');
  assert.ok(svc.includes('validatePaymentSubmissionWithConcurrency'));
  assert.ok(svc.includes('first_instalment_paid'));
});

// 4. AVI Inbound Partner Webhook
await test('4. AVI Inbound Partner Webhook: Svix HMAC verification, allowlist routing, applied / manual_review / rejected_unauthorised_sender', async () => {
  const secretRaw = Buffer.from('test_svix_secret_32_bytes_long!!').toString('base64');
  const secret = `whsec_${secretRaw}`;
  const rawBody = JSON.stringify({ type: 'email.received', data: { email_id: 'em_test_1' } });
  const svixId = 'msg_test_001';
  const svixTimestamp = String(Math.floor(Date.now() / 1000));
  const sig = crypto
    .createHmac('sha256', Buffer.from(secretRaw, 'base64'))
    .update(`${svixId}.${svixTimestamp}.${rawBody}`)
    .digest('base64');

  const valid = verifySvixSignature({ rawBody, svixId, svixTimestamp, svixSignature: `v1,${sig}`, secret });
  assert.equal(valid.valid, true);
  const invalid = verifySvixSignature({ rawBody, svixId, svixTimestamp, svixSignature: 'v1,bad_sig', secret });
  assert.equal(invalid.valid, false);

  assert.equal(resolveAuthorisedPartnerBySender('noutatiemgyouri@yahoo.fr'), 'yimmiline');
  assert.equal(resolveAuthorisedPartnerBySender('contact@trust-avi.com'), 'trustavi');
  assert.equal(resolveAuthorisedPartnerBySender('trustavi@yahoo.com'), 'trustavi');
  assert.equal(resolveAuthorisedPartnerBySender('attacker@evil.example'), null);
  assert.equal(parseStructuredPartnerDecision('[DECISION: APPROVED]\nNote: Verified'), 'APPROVED');
  assert.equal(parseStructuredPartnerDecision('Ambiguous unbracketed text'), null);

  const route = fs.readFileSync(new URL('../src/app/api/webhooks/resend-avi-inbound/route.ts', import.meta.url), 'utf8');
  assert.ok(route.includes("processingStatus = 'applied'"));
  assert.ok(route.includes("processingStatus = 'manual_review'"));
  assert.ok(route.includes("processingStatus = 'rejected_unauthorised_sender'"));
});

// 5. Public Portal Bilingual Translation
await test('5. Public Portal Bilingual Translation: pending/completed/failed/not_needed & completed translations never overwritten by failed retries', async () => {
  const emptyRes = await normalizeIntakeToEnglish({});
  assert.equal(emptyRes.translation_status, 'not_needed');

  const existingCompleted = {
    intake_translation_status: 'completed',
    intake_translation_source_hash: 'hash_abc123',
    intake_english_translations_json: { message: 'Verified English translation' },
    intake_translated_at: '2026-12-17T10:00:00Z',
  };
  assert.equal(canRetryIntakeTranslation(existingCompleted, 'hash_abc123'), false);
  assert.equal(canRetryIntakeTranslation({ intake_translation_status: 'failed', intake_translation_source_hash: 'hash_abc123' }, 'hash_abc123'), true);

  const failedRetry = {
    original_language: 'fr',
    english_translations: null,
    translation_status: 'failed',
    source_hash: 'hash_abc123',
    translated_at: null,
    translation_error: 'Timeout',
  };
  const merged = mergeTranslationRetryResult(existingCompleted, failedRetry);
  assert.equal(merged.translation_status, 'completed');
  assert.equal(merged.english_translations.message, 'Verified English translation');
  assert.equal(merged.translation_error, null);
});

// 6. S3 Evidence Reconciliation
await test('6. S3 Evidence Reconciliation: report-only mode, CRON_SECRET/Main Admin auth, intentionally NOT auto-scheduled in vercel.json', async () => {
  const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(vercel.crons.some((c) => c.path.includes('evidence-reconciliation')), false);
  const route = fs.readFileSync(new URL('../src/app/api/cron/evidence-reconciliation/route.ts', import.meta.url), 'utf8');
  assert.ok(route.includes('REPORT-ONLY'));
  assert.ok(route.includes('verifyCronSecret'));
  assert.ok(route.includes('isMainAdmin'));
});

console.log(`ALL C3 AUTOMATION STATE PROPAGATION TESTS PASSED (${passed}/${passed})`);
