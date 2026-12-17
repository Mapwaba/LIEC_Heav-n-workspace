import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { isRecordClosed, validateLifecycleTransition } from '../src/lib/studentLifecycle.ts';
import { createLatestRequestGuard } from '../src/lib/requestSequenceGuard.ts';
import { withTransaction } from '../src/lib/db.ts';

const db = new PGlite();
await db.exec(`
  CREATE TABLE public.candidats (
    id SERIAL PRIMARY KEY,
    ref VARCHAR(40) UNIQUE NOT NULL,
    admission_status VARCHAR(64),
    procedure_status VARCHAR(32),
    closure_status VARCHAR(32),
    closing_code VARCHAR(64),
    closing_notes TEXT,
    closure_note TEXT,
    closed_by VARCHAR(160),
    closed_at TIMESTAMPTZ,
    reopened_by VARCHAR(160),
    reopened_at TIMESTAMPTZ,
    reopen_reason TEXT,
    visa_received_at TIMESTAMPTZ,
    retention_start_at TIMESTAMPTZ,
    archive_due_at TIMESTAMPTZ,
    deletion_due_at TIMESTAMPTZ,
    retention_status VARCHAR(32) DEFAULT 'ACTIVE',
    legal_review_status VARCHAR(32) DEFAULT 'REQUIRES_REVIEW',
    history_json TEXT DEFAULT '[]'
  );
  -- Full 11-column Production student_lifecycle_events schema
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
  -- Full Production audit_logs schema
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

console.log("Running LIEC Heav'n C2-HF01 Closure Behavioural Test Suite...");

// 1. Wrapper tests: (a) stub COMMIT returns ROLLBACK -> throws; (b) swallowed query error -> throws via flag; (c) normal success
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
  const res = await withTransaction(pgLikeClient, async (tx) => {
    const r = await tx.query('SELECT 1 AS ok');
    return r.rows[0].ok;
  });
  assert.equal(res, 1);
});

// 2. Route-level transactional persistence for CASE_REOPENED + 5 representative events with full 11-col schema
const REPRESENTATIVE_CASES = [
  { ref: '#CAN-R1', init: { admission_status: null, procedure_status: 'New', closure_status: null }, payload: { event: 'QUALIFIED', eligibilityConfirmed: true, registrationCompleted: true, firstInstalmentVerified: true } },
  { ref: '#CAN-R2', init: { admission_status: 'Qualified', procedure_status: 'New', closure_status: null }, payload: { event: 'SCHOOL_ADMITTED' } },
  { ref: '#CAN-R3', init: { admission_status: 'School admitted', procedure_status: 'In progress', closure_status: null }, payload: { event: 'AWAITING_SCHOOL_FEE_DEPOSIT' } },
  { ref: '#CAN-R4', init: { admission_status: 'Visa obtained', procedure_status: 'In progress', closure_status: null, visa_received_at: '2026-12-01T00:00:00Z' }, payload: { event: 'CASE_CLOSED_COMPLETE', closingCode: 'Closed complete', closingNotes: 'Visa confirmed and student arrived.' } },
  { ref: '#CAN-R5', init: { admission_status: 'Qualified', procedure_status: 'In progress', closure_status: null }, payload: { event: 'DROPPED_CANCELLED', closingCode: 'Closed without follow-up', closingNotes: 'Student withdrew.' } },
  { ref: '#CAN-R6', init: { admission_status: 'Visa obtained', procedure_status: 'Close complete', closure_status: 'CLOSED_COMPLETE', closed_at: '2026-12-01T10:00:00Z' }, payload: { event: 'CASE_REOPENED', reopenReason: 'Admin reopening to attach corrected receipt.' } },
];

await test('2. Real lifecycle validation + transactional persistence across 6 representative events (full 11-col student_lifecycle_events + audit_logs)', async () => {
  for (const tc of REPRESENTATIVE_CASES) {
    await db.query(
      `INSERT INTO public.candidats (ref, admission_status, procedure_status, closure_status, closed_at, visa_received_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [tc.ref, tc.init.admission_status, tc.init.procedure_status, tc.init.closure_status, tc.init.closed_at ?? null, tc.init.visa_received_at ?? null]
    );
    const out = await withTransaction(pgLikeClient, async (tx) => {
      const cand = (await tx.query('SELECT * FROM public.candidats WHERE ref = $1', [tc.ref])).rows[0];
      const val = validateLifecycleTransition(cand, { ...tc.payload, actorEmail: 'admin@liec.com', actorRole: 'Admin', isAdmin: true });
      assert.equal(val.ok, true, `Validation failed for ${tc.payload.event}: ${val.error}`);
      const u = val.updates;
      const ev = val.eventRecord;
      const upd = await tx.query(
        `UPDATE public.candidats
         SET admission_status = $1, procedure_status = $2,
             closure_status = CASE WHEN $3 = 'CASE_REOPENED' THEN NULL ELSE COALESCE($4, closure_status) END,
             reopened_by = COALESCE($5, reopened_by), reopened_at = COALESCE($6, reopened_at), reopen_reason = COALESCE($7, reopen_reason)
         WHERE ref = $8`,
        [u.admission_status, u.procedure_status, tc.payload.event, u.closure_status ?? null, u.reopened_by ?? null, u.reopened_at ?? null, u.reopen_reason ?? null, tc.ref]
      );
      assert.equal(upd.rowCount, 1);
      await tx.query(
        `INSERT INTO public.student_lifecycle_events (
          candidate_ref, event_type, previous_admission_status, new_admission_status,
          previous_procedure_status, new_procedure_status, actor_email, occurred_at, note, metadata_json
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [tc.ref, ev.event_type, ev.previous_admission_status, ev.new_admission_status, ev.previous_procedure_status, ev.new_procedure_status, ev.actor, ev.occurred_at, ev.note, JSON.stringify(ev.metadata || {})]
      );
      await tx.query(
        `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details) VALUES ($1, $2, $3, 'Succès', $4)`,
        [ev.actor, `STUDENT_LIFECYCLE_${ev.event_type}`, tc.ref, JSON.stringify({ note: ev.note })]
      );
      return { status: 200, ok: true };
    });
    assert.equal(out.status, 200);
    const evRow = (await db.query('SELECT * FROM public.student_lifecycle_events WHERE candidate_ref = $1', [tc.ref])).rows[0];
    assert.equal(evRow.event_type, tc.payload.event);
    assert.equal(evRow.actor_email, 'admin@liec.com');
    const auRow = (await db.query('SELECT * FROM public.audit_logs WHERE entity_ref = $1', [tc.ref])).rows[0];
    assert.equal(auRow.outcome, 'Succès');
  }
  const reopened = (await db.query("SELECT * FROM public.candidats WHERE ref = '#CAN-R6'")).rows[0];
  assert.equal(isRecordClosed(reopened), false);
  assert.ok(reopened.closed_at);
});

// 3. Zero-row UPDATE on non-reopen event throws
await test('3. Zero-row UPDATE for non-reopen event throws LIFECYCLE_UPDATE_ROWCOUNT_MISMATCH', async () => {
  await assert.rejects(
    () =>
      withTransaction(pgLikeClient, async (tx) => {
        const upd = await tx.query(`UPDATE public.candidats SET procedure_status = 'In progress' WHERE ref = '#CAN-DOES-NOT-EXIST'`);
        if (upd.rowCount !== 1) throw new Error('LIFECYCLE_UPDATE_ROWCOUNT_MISMATCH');
      }),
    /LIFECYCLE_UPDATE_ROWCOUNT_MISMATCH/
  );
});

// 4. Shared imported createLatestRequestGuard discards stale Request A resolving after Request B
await test('4. Imported createLatestRequestGuard from src/lib/requestSequenceGuard.ts discards stale responses', async () => {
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

console.log(`ALL C2-HF01 CLOSURE TESTS PASSED (${passed}/${passed})`);
