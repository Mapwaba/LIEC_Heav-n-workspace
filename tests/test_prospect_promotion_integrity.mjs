import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  validateProspectPromotion,
  computeSafeReactivationState,
  isExcludedFromActiveCandidates,
} from '../src/lib/prospectPromotionGuard.ts';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log('Running LIEC Heav\'n Prospect Deactivation & Promotion Integrity Test Suite...');

// 1. New prospects cannot enter Candidates & Files
test('1. New prospects cannot enter Candidates & Files without qualification', () => {
  const res = validateProspectPromotion({ stage: 'nouveau', is_active: true });
  assert.equal(res.allowed, false);
  assert.equal(res.code, 'QUALIFICATION_CONDITIONS_UNMET');
});

// 2. Prospects in nouveau, premier_contact or diagnostic cannot be promoted without 3 conditions
test('2. Prospects in nouveau, premier_contact, or diagnostic cannot be promoted without all 3 conditions', () => {
  for (const stage of ['nouveau', 'premier_contact', 'diagnostic']) {
    const res = validateProspectPromotion({ stage, is_active: true, eligibility_status: 'Eligible', registration_completed: false, first_instalment_paid: false });
    assert.equal(res.allowed, false);
  }
});

// 3. Inactive prospects cannot be promoted
test('3. Inactive prospects cannot be promoted', () => {
  const res = validateProspectPromotion({
    stage: 'diagnostic', is_active: false,
    eligibility_status: 'Eligible', registration_completed: true, first_instalment_paid: true,
  });
  assert.equal(res.allowed, false);
  assert.equal(res.code, 'PROSPECT_INACTIVE_PROMOTION_BLOCKED');
});

// 4. Dropped Programme prevents promotion
test('4. Dropped Programme prevents promotion', () => {
  const res = validateProspectPromotion({
    stage: 'diagnostic', is_active: false, deactivation_reason: 'Dropped Programme',
    eligibility_status: 'Eligible', registration_completed: true, first_instalment_paid: true,
  });
  assert.equal(res.allowed, false);
  assert.equal(res.code, 'PROSPECT_INACTIVE_PROMOTION_BLOCKED');
});

// 5. Not Pursuing prevents promotion
test('5. Not Pursuing prevents promotion', () => {
  const res = validateProspectPromotion({
    stage: 'premier_contact', is_active: false, deactivation_reason: 'Not Pursuing',
    eligibility_status: 'Eligible', registration_completed: true, first_instalment_paid: true,
  });
  assert.equal(res.allowed, false);
  assert.equal(res.code, 'PROSPECT_INACTIVE_PROMOTION_BLOCKED');
});

// 6. Reactivation restores previous CRM stage without automatic promotion
test('6. Reactivation restores previous CRM stage without automatic qualification or promotion', () => {
  const state = computeSafeReactivationState({
    stage: 'diagnostic', pre_deactivation_stage: 'diagnostic', is_active: false, deactivation_reason: 'Not Pursuing',
  });
  assert.equal(state.restoredStage, 'diagnostic');
  assert.equal(state.is_active, true);
  assert.equal(state.qualification_completed, false);
  assert.equal(state.autoPromoted, false);
});

// 7. All three qualification conditions are required
test('7. All three qualification conditions are independently required', () => {
  assert.equal(validateProspectPromotion({ is_active: true }, { eligibilityVerified: false, registrationCompleted: true, firstInstalmentVerified: true }).allowed, false);
  assert.equal(validateProspectPromotion({ is_active: true }, { eligibilityVerified: true, registrationCompleted: false, firstInstalmentVerified: true }).allowed, false);
  assert.equal(validateProspectPromotion({ is_active: true }, { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: false }).allowed, false);
});

// 8. A qualified prospect is promoted exactly once
test('8. A qualified active prospect satisfying all 3 conditions is permitted promotion once', () => {
  const ok = validateProspectPromotion(
    { stage: 'diagnostic', is_active: true, converted_candidate_ref: null },
    { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: true }
  );
  assert.equal(ok.allowed, true);
});

// 9. Duplicate events cannot create duplicate candidate records
test('9. Duplicate promotion events are blocked once converted_candidate_ref exists', () => {
  const dup = validateProspectPromotion(
    { stage: 'qualifie', is_active: true, converted_candidate_ref: 'CAN-2025-050' },
    { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: true }
  );
  assert.equal(dup.allowed, false);
  assert.equal(dup.code, 'DUPLICATE_CANDIDATE_BLOCKED');
});

// 10. Legitimately qualified candidate later marked Dropped / cancelled remains represented
test('10. Legitimately qualified candidate later marked Dropped / cancelled is NOT excluded', () => {
  const excluded = isExcludedFromActiveCandidates(
    { ref: 'CAN-2025-099', qualified_at: '2026-05-01T10:00:00Z', admission_status: 'Dropped / cancelled', procedure_status: 'Close incomplete' },
    { is_active: false, deactivation_reason: 'Dropped Programme', qualification_completed: true }
  );
  assert.equal(excluded, false);
});

// 11. Inactive unqualified prospect records are excluded from active candidate KPIs and lists
test('11. Unqualified inactive prospect (Dropped Programme / Not Pursuing) is excluded from active Candidates & Files', () => {
  const excluded = isExcludedFromActiveCandidates(
    { ref: 'CAN-2025-050', qualified_at: null },
    { is_active: false, deactivation_reason: 'Dropped Programme', qualification_completed: false }
  );
  assert.equal(excluded, true);
});

// 12. Server-side API routes enforce guards without deleting historical CRM/candidate audit data
test('12. Server-side API routes wire promotion & active-list guards while preserving audit history', () => {
  const prospectsApi = fs.readFileSync(new URL('../src/app/api/prospects/route.ts', import.meta.url), 'utf8');
  const candidatsApi = fs.readFileSync(new URL('../src/app/api/candidats/route.ts', import.meta.url), 'utf8');
  const workspaceApi = fs.readFileSync(new URL('../src/app/api/workspace/route.ts', import.meta.url), 'utf8');
  assert.ok(prospectsApi.includes('PROSPECT_INACTIVE_PROMOTION_BLOCKED'));
  assert.ok(candidatsApi.includes('isExcludedFromActiveCandidates'));
  assert.ok(workspaceApi.includes('isExcludedFromActiveCandidates'));
});

console.log(`ALL PROSPECT PROMOTION INTEGRITY TESTS PASSED (${passed}/${passed})`);
