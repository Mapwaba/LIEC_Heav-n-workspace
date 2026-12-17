import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { isRecordClosed, validateLifecycleTransition } from '../src/lib/studentLifecycle.ts';
import { createLatestRequestGuard } from '../src/lib/requestSequenceGuard.ts';
import { withTransaction } from '../src/lib/db.ts';
import { executeLifecycleTransaction } from '../src/lib/lifecycleTransaction.ts';

const db = new PGlite();
await db.exec(`
  CREATE TABLE public.candidats (
    id SERIAL PRIMARY KEY,
    ref VARCHAR(40) UNIQUE NOT NULL,
    admission_status VARCHAR(64),
    procedure_status VARCHAR(32),
    initial_consular_appointment_date VARCHAR(32),
    second_consular_appointment_date VARCHAR(32),
    visa_received_at TIMESTAMPTZ,
    closure_status VARCHAR(32),
    closing_code VARCHAR(64),
    closing_notes TEXT,
    closure_note TEXT,
    closed_by VARCHAR(160),
    closed_at TIMESTAMPTZ,
    reopened_by VARCHAR(160),
    reopened_at TIMESTAMPTZ,
    reopen_reason TEXT,
    retention_start_at TIMESTAMPTZ,
    archive_due_at TIMESTAMPTZ,
    deletion_due_at TIMESTAMPTZ,
    retention_status VARCHAR(32) DEFAULT 'ACTIVE',
    legal_review_status VARCHAR(32) DEFAULT 'REQUIRES_REVIEW',
    qualified_at TIMESTAMPTZ,
    -- Synthetic fixture: database-authoritative prerequisites satisfied for QUALIFIED (Q9)
    eligibility_confirmed BOOLEAN NOT NULL DEFAULT TRUE,
    registration_completed BOOLEAN NOT NULL DEFAULT TRUE,
    first_instalment_paid BOOLEAN NOT NULL DEFAULT TRUE,
    history_json TEXT DEFAULT '[]'
  );
  CREATE TABLE public.student_lifecycle_events (
    id SERIAL PRIMARY KEY,
    candidate_ref VARCHAR(64) NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    previous_admission_status VARCHAR(64),
    new_admission_status VARCHAR(64),
    previous_procedure_status VARCHAR(32),
    new_procedure_status VARCHAR(32),
    actor_email VARCHAR(160) NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    note TEXT,
    metadata_json JSONB DEFAULT '{}'::jsonb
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
import fs from 'node:fs';
await db.exec(fs.readFileSync(new URL('../migrations/20261217_01_lifecycle_remediation_schema.sql', import.meta.url), 'utf8'));

const pgLikeClient = {
  engine: 'pglite',
  async query(sql, params) {
    const res = await db.query(sql, params);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  },
  async exec(sql) {
    await db.exec(sql);
  },
};

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log("Running LIEC Heav'n C2-HF01 Real-Handler Behavioural Test Suite...");

await test('1a. Wrapper throws when stub client COMMIT returns { command: "ROLLBACK" }', async () => {
  const stubDb = {
    engine: 'pg',
    async query(sql) {
      if (sql.startsWith('COMMIT')) return { rows: [], rowCount: 0, command: 'ROLLBACK' };
      return { rows: [], rowCount: 0, command: 'OK' };
    },
    async exec() {},
  };
  await assert.rejects(
    () => withTransaction(stubDb, async () => ({ status: 200 })),
    /TRANSACTION_ABORTED_SILENT_ROLLBACK/
  );
});

await test('1b. Wrapper throws via driver-independent hadStatementError flag when callback swallows a failing query', async () => {
  await assert.rejects(
    () =>
      withTransaction(pgLikeClient, async (tx) => {
        await tx.query('SELECT * FROM nonexistent_table_c2hf01').catch(() => {});
        return { status: 200 };
      }),
    /TRANSACTION_ABORTED_SWALLOWED_ERROR/
  );
});

await test('1c. Wrapper normal success path commits cleanly', async () => {
  const res = await withTransaction(pgLikeClient, async (tx) => (await tx.query('SELECT 1 AS ok')).rows[0].ok);
  assert.equal(res, 1);
});

const REPRESENTATIVE_CASES = [
  { ref: '#CAN-R1', init: { admission_status: null, procedure_status: 'New', closure_status: null }, body: { eligibilityConfirmed: true, registrationCompleted: true, firstInstalmentVerified: true }, event: 'QUALIFIED' },
  { ref: '#CAN-R2', init: { admission_status: 'Qualified', procedure_status: 'New', closure_status: null }, body: {}, event: 'SCHOOL_ADMITTED' },
  { ref: '#CAN-R3', init: { admission_status: 'School admitted', procedure_status: 'In progress', closure_status: null }, body: {}, event: 'AWAITING_SCHOOL_FEE_DEPOSIT' },
  { ref: '#CAN-R4', init: { admission_status: 'Visa obtained', procedure_status: 'In progress', closure_status: null, visa_received_at: '2026-12-01T00:00:00Z' }, body: { closingCode: 'Closed complete', closingNotes: 'Visa confirmed and student arrived.' }, event: 'CASE_CLOSED_COMPLETE' },
  { ref: '#CAN-R5', init: { admission_status: 'Qualified', procedure_status: 'In progress', closure_status: null }, body: { closingCode: 'Closed without follow-up', closingNotes: 'Student withdrew.' }, event: 'DROPPED_CANCELLED' },
  { ref: '#CAN-R6', init: { admission_status: 'Visa obtained', procedure_status: 'Close complete', closure_status: 'CLOSED_COMPLETE', closed_at: '2026-12-01T10:00:00Z' }, body: { reopenReason: 'Admin reopening to attach corrected receipt.' }, event: 'CASE_REOPENED' },
];

await test('2. REAL executeLifecycleTransaction persists all 6 representative events (full 11-col student_lifecycle_events + audit_logs)', async () => {
  for (const tc of REPRESENTATIVE_CASES) {
    await db.query(
      `INSERT INTO public.candidats (ref, admission_status, procedure_status, closure_status, closed_at, visa_received_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [tc.ref, tc.init.admission_status, tc.init.procedure_status, tc.init.closure_status, tc.init.closed_at ?? null, tc.init.visa_received_at ?? null]
    );
    const out = await withTransaction(pgLikeClient, (tx) =>
      executeLifecycleTransaction(
        tx,
        {
          ref: tc.ref,
          event: tc.event,
          actorEmail: 'admin@liec.com',
          actorRole: 'Admin',
          isAdmin: true,
          body: tc.body,
        },
        { validateLifecycleTransition, isRecordClosed }
      )
    );
    assert.equal(out.status, 200);
    assert.equal(out.body.ok, true);
    const evRow = (await db.query('SELECT * FROM public.student_lifecycle_events WHERE candidate_ref = $1', [tc.ref])).rows[0];
    assert.equal(evRow.event_type, tc.event);
    assert.equal(evRow.actor_email, 'admin@liec.com');
    const auRow = (await db.query('SELECT * FROM public.audit_logs WHERE entity_ref = $1', [tc.ref])).rows[0];
    assert.equal(auRow.outcome, 'Succès');
  }
  const reopened = (await db.query("SELECT * FROM public.candidats WHERE ref = '#CAN-R6'")).rows[0];
  assert.equal(isRecordClosed(reopened), false);
  assert.ok(reopened.closed_at);
});

await test('3. REAL executeLifecycleTransaction rolls back completely on forced audit_logs failure', async () => {
  await db.query(`INSERT INTO public.candidats (ref, admission_status, procedure_status, closure_status) VALUES ('#CAN-AUD-FAIL', 'Visa obtained', 'Close complete', 'CLOSED_COMPLETE')`);
  const failingAuditClient = {
    engine: 'pglite',
    async query(sql, params) {
      if (sql.includes('INSERT INTO public.audit_logs')) {
        throw new Error('FORCED_AUDIT_INSERT_FAILURE');
      }
      return pgLikeClient.query(sql, params);
    },
    async exec(sql) { return pgLikeClient.exec(sql); },
  };
  await assert.rejects(
    () =>
      withTransaction(failingAuditClient, (tx) =>
        executeLifecycleTransaction(
          tx,
          {
            ref: '#CAN-AUD-FAIL',
            event: 'CASE_REOPENED',
            actorEmail: 'admin@liec.com',
            actorRole: 'Admin',
            isAdmin: true,
            body: { reopenReason: 'Forced audit failure rollback test.' },
          },
          { validateLifecycleTransition, isRecordClosed }
        )
      ),
    /FORCED_AUDIT_INSERT_FAILURE|TRANSACTION_ABORTED_SWALLOWED_ERROR/
  );
  const row = (await db.query("SELECT procedure_status, closure_status FROM public.candidats WHERE ref = '#CAN-AUD-FAIL'")).rows[0];
  assert.equal(row.closure_status, 'CLOSED_COMPLETE');
  const evCnt = (await db.query("SELECT COUNT(*)::int AS c FROM public.student_lifecycle_events WHERE candidate_ref = '#CAN-AUD-FAIL'")).rows[0].c;
  assert.equal(evCnt, 0);
});

await test('4. REAL executeLifecycleTransaction enforces rowCount === 1 on reopen (returns 409 when 0 rows updated)', async () => {
  const zeroRowClient = {
    engine: 'pglite',
    async query(sql, params) {
      if (sql.includes('UPDATE public.candidats')) return { rows: [], rowCount: 0 };
      return pgLikeClient.query(sql, params);
    },
    async exec(sql) { return pgLikeClient.exec(sql); },
  };
  const out = await withTransaction(zeroRowClient, (tx) =>
    executeLifecycleTransaction(
      tx,
      {
        ref: '#CAN-AUD-FAIL',
        event: 'CASE_REOPENED',
        actorEmail: 'admin@liec.com',
        actorRole: 'Admin',
        isAdmin: true,
        body: { reopenReason: 'Concurrent reopen zero-row test.' },
      },
      { validateLifecycleTransition, isRecordClosed }
    )
  );
  assert.equal(out.status, 409);
  assert.equal(out.body.code, 'RECORD_NOT_CLOSED');
});

await test('5. Imported createLatestRequestGuard discards stale Request A resolving after Request B', async () => {
  const guard = createLatestRequestGuard();
  let state = 'CLOSED_COMPLETE';
  async function runFetch(delayMs, val) {
    const seq = guard.next();
    await new Promise((r) => setTimeout(r, delayMs));
    if (!guard.isLatest(seq)) return 'DISCARDED';
    state = val;
    return 'APPLIED';
  }
  const [resA, resB] = await Promise.all([runFetch(30, 'CLOSED_COMPLETE'), runFetch(5, 'OPEN')]);
  assert.equal(resB, 'APPLIED');
  assert.equal(resA, 'DISCARDED');
  assert.equal(state, 'OPEN');
});

console.log(`ALL C2-HF01 REAL-HANDLER TESTS PASSED (${passed}/${passed})`);
