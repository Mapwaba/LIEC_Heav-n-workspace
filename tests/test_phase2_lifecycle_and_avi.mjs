import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  verifySvixSignature,
  resolveAuthorisedPartnerBySender,
  evaluateEmailAuthHeaders,
  extractAviRef,
  parseStructuredPartnerDecision,
  evaluateDecisionConflict,
} from '../src/lib/aviInboundService.ts';

function run() {
  // 1. Valid Svix signature verification over raw body
  const rawSecretBytes = crypto.randomBytes(32);
  const secret = `whsec_${rawSecretBytes.toString('base64')}`;
  const svixId = 'msg_test_001';
  const nowSec = 1796755000;
  const rawBody = JSON.stringify({ type: 'email.received', data: { from: 'contact@trust-avi.com' } });
  const validSig = crypto
    .createHmac('sha256', rawSecretBytes)
    .update(`${svixId}.${nowSec}.${rawBody}`)
    .digest('base64');

  assert.equal(
    verifySvixSignature({
      rawBody,
      svixId,
      svixTimestamp: String(nowSec),
      svixSignature: `v1,${validSig}`,
      secret,
      nowSeconds: nowSec + 10,
    }).valid,
    true
  );

  // 2. Invalid Svix signature rejected
  assert.equal(
    verifySvixSignature({
      rawBody,
      svixId,
      svixTimestamp: String(nowSec),
      svixSignature: 'v1,invalidSignatureBase64==',
      secret,
      nowSeconds: nowSec + 10,
    }).valid,
    false
  );

  // 3. Replayed / expired Svix timestamp (> 5 min) rejected
  assert.equal(
    verifySvixSignature({
      rawBody,
      svixId,
      svixTimestamp: String(nowSec - 600),
      svixSignature: `v1,${validSig}`,
      secret,
      nowSeconds: nowSec,
    }).valid,
    false
  );

  // 4. Partner sender allowlist (Yimmiline + both TrustAVI addresses + unknown sender)
  assert.equal(resolveAuthorisedPartnerBySender('Youri <noutatiemgyouri@yahoo.fr>'), 'yimmiline');
  assert.equal(resolveAuthorisedPartnerBySender('contact@trust-avi.com'), 'trustavi');
  assert.equal(resolveAuthorisedPartnerBySender('TrustAVI <trustavi@yahoo.com>'), 'trustavi');
  assert.equal(resolveAuthorisedPartnerBySender('attacker@evil.example'), null);

  // 5. SPF / DKIM / DMARC evaluation (allowlisting alone is NOT sufficient)
  assert.equal(evaluateEmailAuthHeaders({ spf: 'pass', dkim: 'pass', dmarc: 'pass' }).authenticated, true);
  assert.equal(evaluateEmailAuthHeaders({ spf: 'pass', dkim: 'fail', dmarc: 'pass' }).authenticated, false);
  assert.equal(evaluateEmailAuthHeaders({ spf: 'none', dkim: 'none', dmarc: 'none' }).authenticated, false);

  // 6. AVI reference extraction
  assert.equal(extractAviRef(['avi+AVI-2025-055@avi-replies.liecconsulting.com']), 'AVI-2025-055');
  assert.equal(extractAviRef(['Re: Dossier avi-2025-104']), 'AVI-2025-104');
  assert.equal(extractAviRef(['No reference here']), null);

  // 7. Structured decision parsing (arbitrary prose -> null -> manual_review)
  assert.equal(parseStructuredPartnerDecision('[DECISION: APPROVED] Dossier complet.'), 'APPROVED');
  assert.equal(parseStructuredPartnerDecision('STATUS: REJECTED — Pièce manquante'), 'REJECTED');
  assert.equal(parseStructuredPartnerDecision('[DECISION: INFO_REQUIRED] Merci de fournir CNI'), 'INFO_REQUIRED');
  assert.equal(parseStructuredPartnerDecision('Bonjour, nous regardons votre dossier.'), null);
  assert.equal(parseStructuredPartnerDecision('[DECISION: APPROVED] [DECISION: REJECTED]'), null);

  // 8. Contradictory partner vs Admin decision conflict detection
  assert.equal(evaluateDecisionConflict('APPROVED', 'ADMIN_REJECTED'), true);
  assert.equal(evaluateDecisionConflict('REJECTED', 'ADMIN_APPROVED'), true);
  assert.equal(evaluateDecisionConflict('APPROVED', 'ADMIN_APPROVED'), false);
  assert.equal(evaluateDecisionConflict('APPROVED', null), false);

  console.log('ALL PHASE 2 LIFECYCLE & AVI INBOUND TESTS PASSED (8/8)');
}

run();
