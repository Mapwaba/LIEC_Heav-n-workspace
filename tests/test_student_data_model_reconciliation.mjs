import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  validateProspectPromotion,
  computeSafeReactivationState,
  isProspectInactive,
  isCandidateTrulyQualified,
  isExcludedFromActiveCandidates,
} from '../src/lib/prospectPromotionGuard.ts';
import { validateLifecycleTransition } from '../src/lib/studentLifecycle.ts';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log('Running LIEC Heav\'n Student Data Model Reconciliation Test Suite (18 Scenarios)...');

// 1-3. Prospect CRM stages (New Lead -> First Contact -> Eligibility Check) cannot auto-promote
test('1-3. Prospect CRM stages (New Lead, First Contact, Eligibility Check) remain pre-qualification', () => {
  for (const stage of ['nouveau', 'premier_contact', 'diagnostic']) {
    const res = validateProspectPromotion({ stage, lifecycle_status: 'ACTIVE' });
    assert.equal(res.allowed, false);
  }
});

// 4-5. Public application enters Eligibility Check directly without being marked qualified
test('4-5. Public application enters Eligibility Check directly and is NOT automatically qualified', () => {
  const pubApp = {
    ref: '#CAN-2025-900',
    entry_route: 'public_application_portal',
    qualification_status: 'PENDING_QUALIFICATION',
    qualified_at: null,
    registration_completed: false,
    first_instalment_paid: false,
  };
  assert.equal(isCandidateTrulyQualified(pubApp), false);
});

// 6. Ineligible application is rejected
test('6. Ineligible application transitions cleanly to Application rejected', () => {
  const rej = validateLifecycleTransition(
    { admission_status: null, procedure_status: 'New' },
    { event: 'APPLICATION_REJECTED', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false, note: 'Ineligible academic profile.' }
  );
  assert.equal(rej.ok, true);
  assert.equal(rej.nextAdmissionStatus, 'Application rejected');
});

// 7-9. Missing registration, unpaid first instalment, or unverified payment block qualification
test('7-9. Incomplete registration, unpaid first instalment, or unverified payment block qualification', () => {
  assert.equal(validateProspectPromotion({ lifecycle_status: 'ACTIVE' }, { eligibilityVerified: true, registrationCompleted: false, firstInstalmentVerified: false }).allowed, false);
  assert.equal(validateProspectPromotion({ lifecycle_status: 'ACTIVE' }, { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: false }).allowed, false);
  assert.equal(validateProspectPromotion({ lifecycle_status: 'ACTIVE', first_instalment_paid: false }, { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: false }).allowed, false);
});

// 10. All 3 conditions fulfilled -> qualification succeeds
test('10. All three mandatory conditions fulfilled completes qualification', () => {
  const ok = validateProspectPromotion(
    { stage: 'diagnostic', lifecycle_status: 'ACTIVE' },
    { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: true }
  );
  assert.equal(ok.allowed, true);
});

// 11-12. Prospect deactivated (lifecycle_status = INACTIVE) cannot be promoted
test('11-12. Prospect with lifecycle_status=INACTIVE (Not Pursuing / Dropped Programme) cannot be promoted', () => {
  const sarahProspect = { id: 30, lifecycle_status: 'INACTIVE', deactivation_reason: 'Not Pursuing', converted_candidate_ref: null };
  assert.equal(isProspectInactive(sarahProspect), true);
  const res = validateProspectPromotion(sarahProspect, { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: true });
  assert.equal(res.allowed, false);
  assert.equal(res.code, 'PROSPECT_INACTIVE_PROMOTION_BLOCKED');
});

// 13. Reactivation restores CRM stage without automatic qualification
test('13. Reactivation restores previous CRM stage without automatic qualification', () => {
  const react = computeSafeReactivationState({ stage: 'premier_contact', pre_deactivation_stage: 'premier_contact', lifecycle_status: 'INACTIVE' });
  assert.equal(react.restoredStage, 'premier_contact');
  assert.equal(react.qualification_completed, false);
  assert.equal(react.autoPromoted, false);
});

// 14. Duplicate conversion is blocked
test('14. Duplicate prospect-to-candidate conversion is blocked', () => {
  const dup = validateProspectPromotion(
    { lifecycle_status: 'ACTIVE', converted_candidate_ref: '#CAN-2025-050' },
    { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: true }
  );
  assert.equal(dup.allowed, false);
  assert.equal(dup.code, 'DUPLICATE_CANDIDATE_BLOCKED');
});

// 15. Qualified candidate later marked Dropped / cancelled remains historically valid
test('15. Legitimately qualified candidate later marked Dropped / cancelled remains valid and NOT excluded', () => {
  const legit = {
    ref: '#CAN-2025-088',
    qualified_at: '2026-06-01T00:00:00Z',
    qualification_status: 'QUALIFIED',
    registration_completed: true,
    first_instalment_paid: true,
    admission_status: 'Dropped / cancelled',
    procedure_status: 'Close incomplete',
  };
  assert.equal(isCandidateTrulyQualified(legit), true);
  assert.equal(isExcludedFromActiveCandidates(legit, null), false);
});

// 16-18. Sarah KIMVWETE contradictory record (#CAN-2025-050) excluded from active enrolled KPIs without deletion; migration SQL verified
test('16-18. Sarah KIMVWETE contradictory record excluded from active enrolled KPIs & SQL migration adds generated is_active + optional FK', () => {
  const sarahCand = {
    id: 21,
    ref: '#CAN-2025-050',
    qualification_status: 'QUALIFIED',
    qualified_at: null,
    registration_completed: false,
    first_instalment_paid: false,
  };
  const sarahProspect = {
    id: 30,
    lifecycle_status: 'INACTIVE',
    deactivation_reason: 'Not Pursuing',
    converted_candidate_ref: null,
  };
  assert.equal(isCandidateTrulyQualified(sarahCand), false);
  assert.equal(isExcludedFromActiveCandidates(sarahCand, sarahProspect), true);

  const sql = fs.readFileSync(new URL('../migrations/20261213_student_data_model_reconciliation.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes("GENERATED ALWAYS AS (COALESCE(lifecycle_status, 'ACTIVE') <> 'INACTIVE') STORED"));
  assert.ok(sql.includes('converted_candidate_id INTEGER REFERENCES public.candidats(id)'));
});

console.log(`ALL STUDENT DATA MODEL RECONCILIATION TESTS PASSED (${passed}/${passed})`);
