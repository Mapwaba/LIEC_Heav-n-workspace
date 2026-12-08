import assert from 'node:assert/strict';
import {
  buildPartnerAviEmail,
  buildLiecAdminAviEmail,
  resolveSafeAviRecipient,
  shouldTriggerPartnerFallback,
  AVI_PARTNER_ROUTING,
  LIEC_ADMIN_EMAIL,
} from '../src/lib/aviEmailService.ts';

function run() {
  const yimPayload = {
    ref: 'AVI-2025-901',
    submittedAt: '2026-12-08T20:00:00Z',
    partner_id: 'yimmiline',
    offer_key: 'classique',
    offer_name: 'Classique',
    offer_version: 'v1',
    status: 'Partner Review',
    responsible_staff: 'QA Advisor (Admin)',
    parent_name: 'QA Parent Yimmiline',
    phone: '+243 81 000 0001',
    email: 'parent.qa@test.liec.local',
    country: 'RDC',
    town: 'Kinshasa',
    nationality: 'Congolaise',
    occupation: 'Ingénieur',
    physical_address: '12 Avenue Test, Kinshasa',
    other_guarantor: true,
    guarantor_details: 'Caution bancaire France vérifiée',
    student_name: 'QA Student Yimmiline',
    student_program: 'ESMES Business School Lyon - Bachelor',
    expected_start: '2027-09',
    student_id_doc: 'PASS-QA-001',
    files_count: 3,
    supporting_docs: 'Passeport, Attestation hébergement, Fiches de paie',
    principal_eur: 2800,
    principal_usd: 3043.48,
    principal_xaf: 1836679.6,
    usd_eur_rate: 0.92,
    usd_xaf_rate: 603.48,
    interest_rate: 12,
    duration_months: 8,
    total_interest_eur: 336,
    liec_commission_eur: 150,
    net_partner_eur: 186,
  };

  // 1. Yimmiline partner email routing, salutation & zero commission leakage
  const yimPartner = buildPartnerAviEmail(yimPayload);
  assert.equal(yimPartner.to, 'noutatiemgyouri@yahoo.fr');
  assert.equal(yimPartner.replyTo, LIEC_ADMIN_EMAIL);
  assert.ok(yimPartner.text.includes('Dear Sir Youri NOUTATI GUIAFAING,'));
  assert.ok(yimPartner.text.includes('AVI-2025-901'));
  assert.ok(yimPartner.text.includes('PASS-QA-001'));
  assert.ok(!yimPartner.text.includes('LIEC Internal Commission'));
  assert.ok(!yimPartner.text.includes('€150.00'));
  assert.ok(!yimPartner.text.includes('contact@trust-avi.com'));

  // 2. Yimmiline LIEC admin copy preserves full internal financials
  const yimAdmin = buildLiecAdminAviEmail(yimPayload);
  assert.equal(yimAdmin.to, LIEC_ADMIN_EMAIL);
  assert.ok(yimAdmin.text.includes('LIEC Internal Commission / Fee (EUR): €150.00'));
  assert.ok(yimAdmin.text.includes('Net Partner Settlement / Interest (EUR): €186.00'));
  assert.ok(yimAdmin.text.includes('Intended Partner Recipient: YIMMILINE <noutatiemgyouri@yahoo.fr>'));

  // 3. TrustAVI partner email routing, salutation, deposit/checklist & zero commission leakage
  const trustPayload = {
    ...yimPayload,
    ref: 'AVI-2025-902',
    partner_id: 'trustavi',
    offer_key: 'trustavi_standard',
    offer_name: 'TrustAVI Standard',
    interest_rate: 0,
    duration_months: 12,
    total_interest_eur: 0,
    liec_commission_eur: 250,
    net_partner_eur: 7100,
    deposit_reference: 'DEP-AVI-2025-902',
    deposit_payment_date: '2026-12-08',
    trustavi_checklist: [{ id: 'passport', label: 'Passport Copy', status: 'Verified' }],
  };
  const trustPartner = buildPartnerAviEmail(trustPayload);
  assert.equal(trustPartner.to, 'contact@trust-avi.com');
  assert.equal(trustPartner.replyTo, LIEC_ADMIN_EMAIL);
  assert.ok(trustPartner.text.includes('Dear Sir Serge Benoit BEFOLO NKILI,'));
  assert.ok(trustPartner.text.includes('DEP-AVI-2025-902'));
  assert.ok(trustPartner.text.includes('Passport Copy — Verified'));
  assert.ok(trustPartner.text.includes('Net Payable to TrustAVI EUR (Calculated): €7100.00'));
  assert.ok(!trustPartner.text.includes('LIEC Internal Commission'));
  assert.ok(!trustPartner.text.includes('€250.00'));
  assert.ok(!trustPartner.text.includes('noutatiemgyouri@yahoo.fr'));

  // 4. TrustAVI LIEC admin copy preserves full internal financials
  const trustAdmin = buildLiecAdminAviEmail(trustPayload);
  assert.equal(trustAdmin.to, LIEC_ADMIN_EMAIL);
  assert.ok(trustAdmin.text.includes('LIEC Internal Commission / Fee (EUR): €250.00'));
  assert.ok(trustAdmin.text.includes('Intended Partner Recipient: TrustAVI SAS <contact@trust-avi.com>'));

  // 5. Preview safety guard: fail-closed when unset or targeting real Production addresses
  process.env.VERCEL_ENV = 'preview';
  delete process.env.AVI_PREVIEW_TEST_EMAIL;
  assert.equal(resolveSafeAviRecipient('noutatiemgyouri@yahoo.fr').allowed, false);

  process.env.AVI_PREVIEW_TEST_EMAIL = 'noutatiemgyouri@yahoo.fr';
  assert.equal(resolveSafeAviRecipient('noutatiemgyouri@yahoo.fr').allowed, false);

  process.env.AVI_PREVIEW_TEST_EMAIL = 'bmapwabantoro@liecconsulting.com';
  assert.equal(resolveSafeAviRecipient('bmapwabantoro@liecconsulting.com').allowed, false);

  process.env.AVI_PREVIEW_TEST_EMAIL = 'qa.preview.avi@test.liec.local';
  const safeRes = resolveSafeAviRecipient('noutatiemgyouri@yahoo.fr');
  assert.equal(safeRes.allowed, true);
  assert.equal(safeRes.actualRecipient, 'qa.preview.avi@test.liec.local');

  // 6. TrustAVI sequential fallback rules (primary success -> NO fallback; definitive fail -> YES; uncertain -> NO)
  assert.equal(AVI_PARTNER_ROUTING.trustavi.fallbackEmail, 'trustavi@yahoo.com');
  assert.equal(AVI_PARTNER_ROUTING.yimmiline.fallbackEmail, undefined);
  assert.equal(
    shouldTriggerPartnerFallback('trustavi', {
      notification_key: 'k', role: 'partner', intended_recipient: 'contact@trust-avi.com',
      actual_recipient: 'contact@trust-avi.com', status: 'sent', definitive_failure: false,
      resend_message_id: 're_1', error: null,
    }),
    false
  );
  assert.equal(
    shouldTriggerPartnerFallback('trustavi', {
      notification_key: 'k', role: 'partner', intended_recipient: 'contact@trust-avi.com',
      actual_recipient: 'contact@trust-avi.com', status: 'failed', definitive_failure: true,
      resend_message_id: null, error: 'Resend HTTP 422',
    }),
    true
  );
  assert.equal(
    shouldTriggerPartnerFallback('trustavi', {
      notification_key: 'k', role: 'partner', intended_recipient: 'contact@trust-avi.com',
      actual_recipient: 'contact@trust-avi.com', status: 'uncertain', definitive_failure: false,
      resend_message_id: null, error: 'Network timeout',
    }),
    false
  );
  assert.equal(
    shouldTriggerPartnerFallback('yimmiline', {
      notification_key: 'k', role: 'partner', intended_recipient: 'noutatiemgyouri@yahoo.fr',
      actual_recipient: 'noutatiemgyouri@yahoo.fr', status: 'failed', definitive_failure: true,
      resend_message_id: null, error: 'Resend HTTP 500',
    }),
    false
  );

  console.log('ALL AVI EMAIL NOTIFICATION TESTS PASSED (6/6)');
}

run();
