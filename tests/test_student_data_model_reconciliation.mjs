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

console.log('Running LIEC Heav\'n Student Data Model Reconciliation Test Suite (18 Distinct Scenarios)...');

test('Scenario 1: Prospect enters New Lead (cannot auto-promote)', () => {
  assert.equal(validateProspectPromotion({ stage: 'nouveau', lifecycle_status: 'ACTIVE' }).allowed, false);
});

test('Scenario 2: Prospect advances to First Contact (cannot auto-promote)', () => {
  assert.equal(validateProspectPromotion({ stage: 'premier_contact', lifecycle_status: 'ACTIVE' }).allowed, false);
});

test('Scenario 3: Prospect enters Eligibility Check (cannot auto-promote)', () => {
  assert.equal(validateProspectPromotion({ stage: 'diagnostic', lifecycle_status: 'ACTIVE' }).allowed, false);
});

test('Scenario 4: Public application enters Eligibility Check directly without Prospect CRM record', () => {
  const pub = { ref: '#CAN-2025-901', entry_route: 'public_application_portal', qualification_status: 'PENDING_QUALIFICATION', qualified_at: null };
  assert.equal(isExcludedFromActiveCandidates(pub, null), false);
});

test('Scenario 5: Public application received without being marked qualified', () => {
  const pub = { ref: '#CAN-2025-902', entry_route: 'public_application_portal', qualification_status: 'PENDING_QUALIFICATION', qualified_at: null, registration_completed: false, first_instalment_paid: false };
  assert.equal(isCandidateTrulyQualified(pub), false);
});

test('Scenario 6: Ineligible application is rejected cleanly', () => {
  const r = validateLifecycleTransition({ admission_status: null, procedure_status: 'New' }, { event: 'APPLICATION_REJECTED', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false, note: 'Ineligible' });
  assert.equal(r.ok, true);
  assert.equal(r.nextAdmissionStatus, 'Application rejected');
});

test('Scenario 7: Eligibility confirmed but registration incomplete blocks qualification', () => {
  assert.equal(validateProspectPromotion({ lifecycle_status: 'ACTIVE' }, { eligibilityVerified: true, registrationCompleted: false, firstInstalmentVerified: true }).allowed, false);
});

test('Scenario 8: Registration completed but first instalment unpaid blocks qualification', () => {
  assert.equal(validateProspectPromotion({ lifecycle_status: 'ACTIVE' }, { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: false }).allowed, false);
});

test('Scenario 9: Payment recorded but not yet verified blocks qualification', () => {
  assert.equal(validateProspectPromotion({ lifecycle_status: 'ACTIVE', first_instalment_paid: false }, { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: false }).allowed, false);
});

test('Scenario 10: All three mandatory conditions fulfilled completes qualification', () => {
  assert.equal(validateProspectPromotion({ stage: 'diagnostic', lifecycle_status: 'ACTIVE' }, { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: true }).allowed, true);
});

test('Scenario 11: Prospect deactivated before qualification is recognised as inactive', () => {
  assert.equal(isProspectInactive({ id: 30, lifecycle_status: 'INACTIVE', deactivation_reason: 'Not Pursuing' }), true);
});

test('Scenario 12: Inactive prospect cannot be promoted', () => {
  const r = validateProspectPromotion({ id: 30, lifecycle_status: 'INACTIVE', deactivation_reason: 'Not Pursuing' }, { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: true });
  assert.equal(r.allowed, false);
  assert.equal(r.code, 'PROSPECT_INACTIVE_PROMOTION_BLOCKED');
});

test('Scenario 13: Reactivation restores previous CRM stage without automatic qualification', () => {
  const r = computeSafeReactivationState({ stage: 'diagnostic', pre_deactivation_stage: 'diagnostic', lifecycle_status: 'INACTIVE' });
  assert.equal(r.restoredStage, 'diagnostic');
  assert.equal(r.qualification_completed, false);
  assert.equal(r.autoPromoted, false);
});

test('Scenario 14: Duplicate prospect-to-candidate conversion is blocked', () => {
  const r = validateProspectPromotion({ lifecycle_status: 'ACTIVE', converted_candidate_ref: '#CAN-2025-050' }, { eligibilityVerified: true, registrationCompleted: true, firstInstalmentVerified: true });
  assert.equal(r.allowed, false);
  assert.equal(r.code, 'DUPLICATE_CANDIDATE_BLOCKED');
});

test('Scenario 15: Qualified candidate later marked Dropped / cancelled remains historically valid', () => {
  const c = { ref: '#CAN-2025-088', qualified_at: '2026-06-01T00:00:00Z', qualification_status: 'QUALIFIED', registration_completed: true, first_instalment_paid: true, admission_status: 'Dropped / cancelled' };
  assert.equal(isCandidateTrulyQualified(c), true);
  assert.equal(isExcludedFromActiveCandidates(c, null), false);
});

test('Scenario 16: Sarah KIMVWETE reconciled record (#CAN-2025-050, PENDING_QUALIFICATION) excluded from active enrolled KPIs without deletion', () => {
  const sarahCand = { id: 21, ref: '#CAN-2025-050', qualification_status: 'PENDING_QUALIFICATION', qualified_at: null, registration_completed: false, first_instalment_paid: false };
  const sarahProspect = { id: 30, lifecycle_status: 'INACTIVE', deactivation_reason: 'Not Pursuing', converted_candidate_ref: null };
  assert.equal(isCandidateTrulyQualified(sarahCand), false);
  assert.equal(isExcludedFromActiveCandidates(sarahCand, sarahProspect), true);
});

test('Scenario 19: All 8 legacy QUALIFIED candidates remain visible in active lists and enrolment KPIs despite unset legacy columns', () => {
  const legacyCandidates = [
    { id: 15, ref: '#CAN-2025-044', qualification_status: 'QUALIFIED', qualified_at: null, registration_completed: false, first_instalment_paid: false },
    { id: 17, ref: '#CAN-2025-046', qualification_status: 'QUALIFIED', qualified_at: null, registration_completed: false, first_instalment_paid: false },
    { id: 18, ref: '#CAN-2025-047', qualification_status: 'QUALIFIED', qualified_at: null, registration_completed: false, first_instalment_paid: false },
    { id: 19, ref: '#CAN-2025-048', qualification_status: 'QUALIFIED', qualified_at: null, registration_completed: false, first_instalment_paid: false },
    { id: 20, ref: '#CAN-2025-049', qualification_status: 'QUALIFIED', qualified_at: null, registration_completed: false, first_instalment_paid: false },
    { id: 24, ref: '#CAN-2025-053', qualification_status: 'QUALIFIED', qualified_at: '2026-11-05T23:40:47.537295Z', registration_completed: false, first_instalment_paid: false },
    { id: 25, ref: '#CAN-2025-054', qualification_status: 'QUALIFIED', qualified_at: null, registration_completed: false, first_instalment_paid: false },
    { id: 26, ref: '#CAN-2025-055', qualification_status: 'QUALIFIED', qualified_at: '2026-11-05T23:40:34.657Z', registration_completed: false, first_instalment_paid: false },
  ];
  for (const c of legacyCandidates) {
    assert.equal(isExcludedFromActiveCandidates(c, null), false, `Legacy candidate ${c.ref} must NOT be excluded`);
  }
});

test('Scenario 17: Dependency-aware fail-closed generated is_active & optional FK present in migration SQL', () => {
  const sql = fs.readFileSync(new URL('../migrations/20261213_student_data_model_reconciliation.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes('pg_get_expr(d.adbin, d.adrelid)'));
  assert.ok(sql.includes("GENERATED ALWAYS AS (UPPER(TRIM(COALESCE(lifecycle_status, ''))) = 'ACTIVE') STORED"));
  assert.ok(sql.includes('converted_candidate_id INTEGER REFERENCES public.candidats(id)'));
});

test('Scenario 18: Sarah reconciliation SQL enforces 0-row/multi-row abort, atomic audit_logs insert, and #-normalised orphan detection', () => {
  const sql = fs.readFileSync(new URL('../migrations/20261213_audit_and_reconcile_unqualified_candidates.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes('RECONCILIATION_ABORTED_ZERO_ROWS'));
  assert.ok(sql.includes('RECONCILIATION_ABORTED_MULTIPLE_ROWS'));
  assert.ok(sql.includes('INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details)'));
  assert.ok(sql.includes('bmapwabantoro@liecconsulting.com'));
  assert.ok(sql.includes("LTRIM(LOWER(c.ref), '#') = LTRIM(LOWER(p.converted_candidate_ref), '#')"));
});

console.log(`ALL STUDENT DATA MODEL RECONCILIATION TESTS PASSED (${passed}/${passed})`);
