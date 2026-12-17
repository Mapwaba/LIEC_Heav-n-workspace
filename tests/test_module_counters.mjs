import assert from 'node:assert/strict';
import { computeModuleCounters } from '../src/lib/moduleCounters.ts';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log("Running LIEC Heav'n C1 Dynamic Module Counters Test Suite...");

test('1. Received Applications counts New / Nouvelle / Nouveau and excludes Archived or processed', () => {
  const c = computeModuleCounters({
    demandes: [
      { id: 1, status: 'Nouveau', is_archived: false },
      { id: 2, status: 'Nouvelle', is_archived: false },
      { id: 3, status: 'New', is_archived: false },
      { id: 4, status: 'Nouveau', is_archived: true },
      { id: 5, status: 'Archived', is_archived: false },
      { id: 6, status: 'Qualifiée', is_archived: false },
    ],
  });
  assert.equal(c.demandes, 3);
});

test('2. Public Portal Intake counts only non-archived public_website_prepa new submissions', () => {
  const c = computeModuleCounters({
    demandes: [
      { id: 1, status: 'Nouveau', intake_source: 'public_website_prepa', is_archived: false },
      { id: 2, status: 'Nouveau', intake_source: 'internal_manual', is_archived: false },
      { id: 3, status: 'Archived', intake_source: 'public_website_prepa', is_archived: true },
      { id: 4, status: 'En révision', intake_source: 'public_website_prepa', is_archived: false },
    ],
  });
  assert.equal(c.contenus, 1);
  assert.equal(c.demandes, 2);
});

test('3. Prospect CRM counts only ACTIVE, unconverted prospects in initial nouveau stage', () => {
  const c = computeModuleCounters({
    prospects: [
      { id: 1, stage: 'nouveau', lifecycle_status: 'ACTIVE' },
      { id: 2, stage: 'nouveau', lifecycle_status: 'INACTIVE' },
      { id: 3, stage: 'nouveau', lifecycle_status: 'ACTIVE', converted_candidate_ref: '#CAN-2025-050' },
      { id: 4, stage: 'diagnostic', lifecycle_status: 'ACTIVE' },
    ],
  });
  assert.equal(c.prospects, 1);
});

test('4. Candidates & Files counts open New or public-portal PENDING_QUALIFICATION records, excluding closed', () => {
  const c = computeModuleCounters({
    candidats: [
      { id: 1, procedure_status: 'New', closure_status: null },
      { id: 2, entry_route: 'public_application_portal', qualification_status: 'PENDING_QUALIFICATION', procedure_status: null },
      { id: 3, procedure_status: 'In progress', closure_status: null },
      { id: 4, procedure_status: 'Close complete', closure_status: 'CLOSED_COMPLETE' },
      { id: 5, procedure_status: 'New', closure_status: 'CLOSED_INCOMPLETE' },
    ],
  });
  assert.equal(c.candidats, 2);
});

test('5. Accommodation Reservations counts Draft, Sent, Pending Partner Response, Failed; excludes terminal states', () => {
  const c = computeModuleCounters({
    accommodationRequests: [
      { id: 1, status: 'Draft' },
      { id: 2, status: 'Sent' },
      { id: 3, status: 'Pending Partner Response' },
      { id: 4, status: 'Failed' },
      { id: 5, status: 'Reservation Granted' },
      { id: 6, status: 'Reservation Declined' },
      { id: 7, status: 'Cancelled' },
    ],
  });
  assert.equal(c.accommodation, 4);
});

test('6. Failed processing preserves count; successful processing decrements; empty datasets return 0 (never negative)', () => {
  const before = computeModuleCounters({ accommodationRequests: [{ id: 1, status: 'Draft' }] });
  const afterFailure = computeModuleCounters({ accommodationRequests: [{ id: 1, status: 'Failed' }] });
  const afterSuccess = computeModuleCounters({ accommodationRequests: [{ id: 1, status: 'Reservation Granted' }] });
  const empty = computeModuleCounters({});
  assert.equal(before.accommodation, 1);
  assert.equal(afterFailure.accommodation, 1);
  assert.equal(afterSuccess.accommodation, 0);
  assert.deepEqual(empty, { demandes: 0, prospects: 0, candidats: 0, accommodation: 0, contenus: 0 });
});

console.log(`ALL C1 DYNAMIC MODULE COUNTERS TESTS PASSED (${passed}/${passed})`);
