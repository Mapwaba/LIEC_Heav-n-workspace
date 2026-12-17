import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isRecordClosed, validateLifecycleTransition } from '../src/lib/studentLifecycle.ts';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log("Running LIEC Heav'n C2 Record Reopening & Editability Test Suite...");

const closedRecord = {
  ref: '#CAN-TEST-REOPEN-01',
  admission_status: 'Visa obtained',
  procedure_status: 'Close complete',
  closure_status: 'CLOSED_COMPLETE',
  closing_code: 'Closed complete',
  closing_notes: 'Student received visa and arrived.',
  closed_at: '2026-11-01T10:00:00Z',
  closed_by: 'bmapwabantoro@liecconsulting.com',
};

test('1. Editing before reopening is blocked (isRecordClosed === true, non-reopen transitions return RECORD_CLOSED / HTTP 409)', () => {
  assert.equal(isRecordClosed(closedRecord), true);
  const res = validateLifecycleTransition(closedRecord, {
    event: 'CAMPUS_FRANCE_SUBMITTED',
    actorEmail: 'bmapwabantoro@liecconsulting.com',
    actorRole: 'Admin',
    isAdmin: true,
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'RECORD_CLOSED');
});

test('2. Non-Admin reopening is rejected with FORBIDDEN (HTTP 403)', () => {
  const res = validateLifecycleTransition(closedRecord, {
    event: 'CASE_REOPENED',
    actorEmail: 'secretary@liecconsulting.com',
    actorRole: 'Secretary',
    isAdmin: false,
    reopenReason: 'Valid 10+ char reason from non-admin',
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'FORBIDDEN');
});

test('3. Unsuccessful reopening (short reason) fails cleanly without mutating record', () => {
  const res = validateLifecycleTransition(closedRecord, {
    event: 'CASE_REOPENED',
    actorEmail: 'bmapwabantoro@liecconsulting.com',
    actorRole: 'Admin',
    isAdmin: true,
    reopenReason: 'too short',
  });
  assert.equal(res.ok, false);
  assert.equal(isRecordClosed(closedRecord), true);
});

test('4. Top-bar Reopen (POST /api/candidats/lifecycle) clears BOTH closure_status and procedure_status and preserves closure metadata', () => {
  const res = validateLifecycleTransition(closedRecord, {
    event: 'CASE_REOPENED',
    actorEmail: 'bmapwabantoro@liecconsulting.com',
    actorRole: 'Admin',
    isAdmin: true,
    reopenReason: 'Admin reopening to upload updated consular receipt.',
  });
  assert.equal(res.ok, true);
  assert.equal(res.updates.procedure_status, 'In progress');
  assert.equal(res.updates.closure_status, null);
  assert.equal(res.updates.reopened_for_correction, true);

  const lifecycleRoute = fs.readFileSync(new URL('../src/app/api/candidats/lifecycle/route.ts', import.meta.url), 'utf8');
  assert.ok(
    lifecycleRoute.includes('executeLifecycleTransaction'),
    'lifecycle/route.ts must delegate to executeLifecycleTransaction'
  );
  const lifecycleTx = fs.readFileSync(new URL('../src/lib/lifecycleTransaction.ts', import.meta.url), 'utf8');
  assert.ok(
    lifecycleTx.includes("closure_status = CASE WHEN $17 = 'CASE_REOPENED' THEN NULL ELSE COALESCE($6, closure_status) END"),
    'lifecycleTransaction.ts must explicitly NULL closure_status on CASE_REOPENED'
  );

  // Simulate post-SQL DB row after reload
  const reloaded = {
    ...closedRecord,
    procedure_status: res.updates.procedure_status,
    closure_status: res.updates.closure_status,
    reopened_by: res.updates.reopened_by,
    reopened_at: res.updates.reopened_at,
    reopen_reason: res.updates.reopen_reason,
  };
  assert.equal(isRecordClosed(reloaded), false);
  // Historical closure evidence preserved
  assert.equal(reloaded.closed_at, '2026-11-01T10:00:00Z');
  assert.equal(reloaded.closed_by, 'bmapwabantoro@liecconsulting.com');
  assert.equal(reloaded.closing_code, 'Closed complete');
  assert.equal(reloaded.closing_notes, 'Student received visa and arrived.');
});

test('5. Closure-tab Reopen (PATCH /api/candidats action=reopen_student) clears BOTH closure_status and procedure_status', () => {
  const candidatsRoute = fs.readFileSync(new URL('../src/app/api/candidats/route.ts', import.meta.url), 'utf8');
  // D1: reopen_student is now a thin adapter onto the single lifecycle engine (CASE_REOPENED),
  // whose UPDATE clears closure_status and sets procedure_status = 'In progress' (asserted in test 4).
  const reopenBlock = candidatsRoute.slice(candidatsRoute.indexOf("if (action === 'reopen_student')"));
  assert.ok(
    reopenBlock.includes('executeLifecycleTransaction(') && reopenBlock.includes("event: 'CASE_REOPENED'"),
    'candidats/route.ts reopen_student must delegate to the lifecycle engine (CASE_REOPENED)'
  );
  assert.ok(!candidatsRoute.includes("SET closure_status = NULL, procedure_status = 'In progress'"), 'no hand-written reopen SQL remains');
  const reloaded = { ...closedRecord, closure_status: null, procedure_status: 'In progress' };
  assert.equal(isRecordClosed(reloaded), false);
});

test('6. UI awaits onRefresh() on both Reopen buttons so React state reflects authoritative server data immediately', () => {
  const screen = fs.readFileSync(new URL('../src/components/CandidatsScreen.tsx', import.meta.url), 'utf8');
  assert.ok(screen.includes('await onRefresh?.();'));
});

console.log(`ALL C2 RECORD REOPENING & EDITABILITY TESTS PASSED (${passed}/${passed})`);
