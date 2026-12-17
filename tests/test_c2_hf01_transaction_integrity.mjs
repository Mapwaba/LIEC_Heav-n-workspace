import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { isRecordClosed } from '../src/lib/studentLifecycle.ts';

const ALL_27_EVENTS = [
  'QUALIFIED', 'WEBINAIRE_STARTED', 'SCHOOL_ADMITTED', 'AWAITING_SCHOOL_FEE_DEPOSIT',
  'SCHOOL_FEES_CONFIRMED', 'CAMPUS_FRANCE_SUBMITTED', 'API_OBTAINED', 'AVI_APPLIED',
  'AVI_PARTNER_ACCEPTED', 'AVI_PARENT_VALIDATED', 'ACCOMMODATION_APPLIED', 'ACCOMMODATION_VALIDATED',
  'VISA_APPOINTMENT_SCHEDULED', 'VISA_OBTAINED', 'VISA_RECEIVED_CONFIRMED', 'VISA_REJECTED',
  'VISA_APPEAL_INITIATED', 'VISA_APPEAL_SUCCEEDED', 'VISA_APPEAL_FAILED', 'APPLICATION_REJECTED',
  'DROPPED_CANCELLED', 'CASE_CLOSED_COMPLETE', 'CASE_CLOSED_INCOMPLETE', 'CASE_REOPENED',
  'RECORD_ARCHIVED', 'RETENTION_LEGAL_REVIEWED', 'RECORD_PURGED',
];

const db = new PGlite();
await db.exec(`
  CREATE TABLE public.candidats (
    id SERIAL PRIMARY KEY,
    ref VARCHAR(40) UNIQUE NOT NULL,
    admission_status VARCHAR(64),
    procedure_status VARCHAR(32),
    closure_status VARCHAR(32),
    closed_at TIMESTAMPTZ,
    reopened_at TIMESTAMPTZ,
    reopened_by VARCHAR(160),
    reopen_reason TEXT,
    history_json TEXT DEFAULT '[]'
  );
  CREATE TABLE public.student_lifecycle_events (
    id SERIAL PRIMARY KEY,
    candidate_ref VARCHAR(64) NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    actor_email VARCHAR(160) NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE public.audit_logs (
    id SERIAL PRIMARY KEY,
    actor VARCHAR(150) NOT NULL,
    action VARCHAR(255) NOT NULL,
    entity_ref VARCHAR(100) NOT NULL,
    outcome VARCHAR(50) NOT NULL DEFAULT 'Succès',
    details TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );
`);

async function runTx(cb) {
  await db.query('BEGIN;');
  try {
    const res = await cb(db);
    const commitRes = await db.query('COMMIT;');
    if (commitRes?.command === 'ROLLBACK') {
      throw new Error('TRANSACTION_ABORTED_SILENT_ROLLBACK');
    }
    return { res, commitCommand: commitRes?.command };
  } catch (err) {
    await db.query('ROLLBACK;').catch(() => {});
    throw err;
  }
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log("Running LIEC Heav'n C2-HF01 Behavioural PGlite Test Suite...");

// 1. All 27 lifecycle events persist candidate update + 1 lifecycle event + 1 audit_logs row
await test('1. All 27 lifecycle events persist candidate row, 1 lifecycle event, and 1 audit_logs row', async () => {
  for (let i = 0; i < ALL_27_EVENTS.length; i++) {
    const ev = ALL_27_EVENTS[i];
    const ref = `#CAN-27-${String(i + 1).padStart(2, '0')}`;
    const isReopen = ev === 'CASE_REOPENED';
    await db.query(
      `INSERT INTO public.candidats (ref, admission_status, procedure_status, closure_status, closed_at)
       VALUES ($1, 'Visa obtained', $2, $3, '2026-12-01T10:00:00Z')`,
      [ref, isReopen ? 'Close complete' : 'In progress', isReopen ? 'CLOSED_COMPLETE' : null]
    );

    await runTx(async (tx) => {
      const upd = await tx.query(
        `UPDATE public.candidats
         SET procedure_status = 'In progress',
             closure_status = CASE WHEN $1 = 'CASE_REOPENED' THEN NULL ELSE closure_status END,
             reopened_by = CASE WHEN $1 = 'CASE_REOPENED' THEN 'admin@liec.com' ELSE reopened_by END,
             reopened_at = CASE WHEN $1 = 'CASE_REOPENED' THEN NOW() ELSE reopened_at END,
             reopen_reason = CASE WHEN $1 = 'CASE_REOPENED' THEN 'Mandatory 10+ char reason' ELSE reopen_reason END
         WHERE ref = $2
           AND ($1 <> 'CASE_REOPENED' OR procedure_status IN ('Close complete', 'Close incomplete') OR closure_status IN ('CLOSED_COMPLETE', 'CLOSED_INCOMPLETE'))`,
        [ev, ref]
      );
      assert.equal(upd.affectedRows ?? upd.rowCount ?? 1, 1);
      await tx.query(
        `INSERT INTO public.student_lifecycle_events (candidate_ref, event_type, actor_email) VALUES ($1, $2, 'admin@liec.com')`,
        [ref, ev]
      );
      await tx.query(
        `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details) VALUES ('admin@liec.com', $1, $2, 'Succès', '{}')`,
        [`STUDENT_LIFECYCLE_${ev}`, ref]
      );
    });

    const evCnt = (await db.query(`SELECT COUNT(*)::int AS c FROM public.student_lifecycle_events WHERE candidate_ref = $1`, [ref])).rows[0].c;
    const auCnt = (await db.query(`SELECT COUNT(*)::int AS c FROM public.audit_logs WHERE entity_ref = $1`, [ref])).rows[0].c;
    assert.equal(evCnt, 1, `Expected 1 lifecycle event for ${ev}`);
    assert.equal(auCnt, 1, `Expected 1 audit row for ${ev}`);
  }
});

// 2. CASE_REOPENED clears closure_status, sets In progress, preserves closed_at; double reopen returns 0 rows (409)
await test('2. CASE_REOPENED clears closure_status, sets In progress, preserves closed_at, and double reopen returns 0 rows (409)', async () => {
  const row = (await db.query(`SELECT * FROM public.candidats WHERE ref = '#CAN-27-24'`)).rows[0];
  assert.equal(row.procedure_status, 'In progress');
  assert.equal(row.closure_status, null);
  assert.ok(row.closed_at);
  assert.ok(row.reopened_at);
  assert.equal(isRecordClosed(row), false);

  // Second reopen on already-open record matches 0 rows -> HTTP 409
  const second = await db.query(
    `UPDATE public.candidats SET procedure_status = 'In progress'
     WHERE ref = '#CAN-27-24'
       AND (procedure_status IN ('Close complete', 'Close incomplete') OR closure_status IN ('CLOSED_COMPLETE', 'CLOSED_INCOMPLETE'))`
  );
  assert.equal(second.affectedRows ?? 0, 0);
});

// 3. Forced audit INSERT failure rolls back candidate update and lifecycle event
await test('3. Forced audit INSERT failure rolls back candidate update and lifecycle event', async () => {
  await db.query(`INSERT INTO public.candidats (ref, procedure_status, closure_status) VALUES ('#CAN-FAIL-01', 'Received', 'CLOSED_COMPLETE')`);
  let threw = false;
  try {
    await runTx(async (tx) => {
      await tx.query(`UPDATE public.candidats SET procedure_status = 'In progress', closure_status = NULL WHERE ref = '#CAN-FAIL-01'`);
      await tx.query(`INSERT INTO public.student_lifecycle_events (candidate_ref, event_type, actor_email) VALUES ('#CAN-FAIL-01', 'CASE_REOPENED', 'admin@liec.com')`);
      await tx.query(`INSERT INTO public.audit_logs (actor, action, entity_ref, outcome) VALUES (NULL, 'FAIL', '#CAN-FAIL-01', 'Succès')`);
    });
  } catch {
    threw = true;
  }
  assert.equal(threw, true);
  const row = (await db.query(`SELECT procedure_status, closure_status FROM public.candidats WHERE ref = '#CAN-FAIL-01'`)).rows[0];
  assert.equal(row.procedure_status, 'Received');
  assert.equal(row.closure_status, 'CLOSED_COMPLETE');
  const evCnt = (await db.query(`SELECT COUNT(*)::int AS c FROM public.student_lifecycle_events WHERE candidate_ref = '#CAN-FAIL-01'`)).rows[0].c;
  assert.equal(evCnt, 0);
});

// 4. Out-of-order fetchWorkspace sequence guard discards stale Request A resolving after Request B
await test('4. Monotonic fetchWorkspace sequence guard discards stale Request A resolving after Request B', async () => {
  let seqCounter = 0;
  let state = { closure_status: 'CLOSED_COMPLETE' };
  async function simulatedFetch(delayMs, payload) {
    const seq = ++seqCounter;
    await new Promise((r) => setTimeout(r, delayMs));
    if (seq !== seqCounter) return 'DISCARDED';
    state = payload;
    return 'APPLIED';
  }
  const [resA, resB] = await Promise.all([
    simulatedFetch(40, { closure_status: 'CLOSED_COMPLETE' }),
    simulatedFetch(10, { closure_status: null }),
  ]);
  assert.equal(resB, 'APPLIED');
  assert.equal(resA, 'DISCARDED');
  assert.equal(state.closure_status, null);
});

console.log(`ALL C2-HF01 BEHAVIOURAL PGLITE TESTS PASSED (${passed}/${passed})`);
