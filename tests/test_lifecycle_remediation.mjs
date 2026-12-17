import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import {
  validateLifecycleTransition,
  isRecordClosed,
  isIdempotentTargetReached,
  CLOSURE_EVENTS,
  IDEMPOTENT_EVENTS,
} from '../src/lib/studentLifecycle.ts';
import {
  executeLifecycleTransaction,
  recordLifecycleEvent,
  recordCorrectionEvent,
  computeRequestHash,
} from '../src/lib/lifecycleTransaction.ts';
import { withTransaction } from '../src/lib/db.ts';
import {
  addCalendarMonthsClampedUtc,
  computeRetentionDeadline,
  evaluateRetentionEligibility,
  evaluatePurgeGuard,
  collectDeletionItems,
} from '../src/lib/retentionPolicy.ts';
import {
  applyLegalReviewDecision,
  startDeletionOperation,
  processDeletionOperation,
} from '../src/lib/retentionDeletion.ts';
import { computeClosureCounts } from '../src/lib/programmeReportHelpers.ts';
import { isActionableCandidat } from '../src/lib/moduleCounters.ts';

const DEPS = {
  validateLifecycleTransition,
  isRecordClosed,
  isIdempotentTargetReached,
  closureEvents: CLOSURE_EVENTS,
  idempotentEvents: IDEMPOTENT_EVENTS,
};

// ---------------------------------------------------------------------------
// Isolated in-memory PostgreSQL (PGlite) with the Production-shaped base schema,
// then the three new migration files applied in order.
// ---------------------------------------------------------------------------
const pg = new PGlite();
await pg.exec(`
  CREATE TABLE public.candidats (
    id SERIAL PRIMARY KEY,
    ref VARCHAR(40) UNIQUE NOT NULL,
    full_name VARCHAR(160) NOT NULL DEFAULT 'Synthetic Student',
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
    registration_completed BOOLEAN NOT NULL DEFAULT FALSE,
    first_instalment_paid BOOLEAN NOT NULL DEFAULT FALSE,
    documents_purged BOOLEAN NOT NULL DEFAULT FALSE,
    pieces_json TEXT NOT NULL DEFAULT '[]',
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
  CREATE TABLE public.accommodation_requests (
    id SERIAL PRIMARY KEY, ref VARCHAR(50) UNIQUE NOT NULL, student_ref VARCHAR(50) NOT NULL,
    student_name VARCHAR(150) NOT NULL, attachments_json TEXT DEFAULT '[]'
  );
  CREATE TABLE public.accommodation_access_tokens (
    id SERIAL PRIMARY KEY, request_ref VARCHAR(50), revoked BOOLEAN DEFAULT FALSE,
    revoked_at TIMESTAMPTZ, revoked_by VARCHAR(160)
  );
  CREATE TABLE public.document_retention_logs (
    id SERIAL PRIMARY KEY, student_ref VARCHAR(64), student_name VARCHAR(160), trigger_reason VARCHAR(64),
    purged_by VARCHAR(160), purged_at TIMESTAMPTZ, files_count INTEGER, files_detail_json TEXT,
    storage_verification VARCHAR(64), status VARCHAR(64)
  );

  -- Legacy history that predates the remediation (for backfill provenance tests)
  INSERT INTO public.candidats (ref, admission_status, procedure_status, closure_status)
    VALUES ('#LEG-01', 'Qualified', 'In progress', NULL);
  INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details, created_at) VALUES
    ('Admin A (Admin)', 'STUDENT_RECORD_CLOSED',   '#LEG-01', 'SUCCESS', 'Closed as CLOSED_COMPLETE. Note: legacy closure one', '2026-10-01T10:00:00Z'),
    ('Admin B (Admin)', 'STUDENT_RECORD_REOPENED', '#LEG-01', 'SUCCESS', 'Reopened by Admin. Reason: legacy reopen reason', '2026-10-05T10:00:00Z'),
    ('Admin C (Admin)', 'STUDENT_RECORD_CLOSED',   '#LEG-01', 'SUCCESS', 'garbled legacy text without pattern', '2026-10-09T10:00:00Z');
`);
for (const f of [
  '../migrations/20261217_01_lifecycle_remediation_schema.sql',
  '../migrations/20261217_02_backfill_legacy_closure_events.sql',
  '../migrations/20261217_03_lifecycle_events_append_only.sql',
]) {
  await pg.exec(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
}

const db = {
  engine: 'pglite',
  async query(sql, params) {
    const r = await pg.query(sql, params);
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  },
  async exec(sql) {
    await pg.exec(sql);
  },
};

const ADMIN = { email: 'admin.a@liec.test', role: 'Admin', isAdmin: true };
const SECRETARY = { email: 'sec@liec.test', role: 'Secretary', isAdmin: false };

async function seed(ref, cols = {}) {
  const c = {
    admission_status: null, procedure_status: 'New', closure_status: null, qualified_at: null,
    registration_completed: false, first_instalment_paid: false, visa_received_at: null,
    legal_review_status: 'REQUIRES_REVIEW', pieces_json: '[]', ...cols,
  };
  await pg.query(
    `INSERT INTO public.candidats (ref, admission_status, procedure_status, closure_status, qualified_at,
       registration_completed, first_instalment_paid, visa_received_at, legal_review_status, pieces_json)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [ref, c.admission_status, c.procedure_status, c.closure_status, c.qualified_at, c.registration_completed,
     c.first_instalment_paid, c.visa_received_at, c.legal_review_status, c.pieces_json]
  );
}
const run = (ref, event, body = {}, actor = ADMIN, idempotencyKey = null) =>
  withTransaction(db, (tx) =>
    executeLifecycleTransaction(tx, { ref, event, actorEmail: actor.email, actorRole: actor.role, isAdmin: actor.isAdmin, body, idempotencyKey }, DEPS)
  );
const cand = async (ref) => (await pg.query('SELECT * FROM public.candidats WHERE ref = $1', [ref])).rows[0];
const events = async (ref) =>
  (await pg.query('SELECT * FROM public.student_lifecycle_events WHERE candidate_ref = $1 ORDER BY occurred_at, id', [ref])).rows;
const count = async (sql, params) => Number((await pg.query(sql, params)).rows[0].n);

let passed = 0;
const results = [];
async function test(name, fn) {
  await fn();
  passed++;
  results.push(name);
  console.log(`  PASS: ${name}`);
}

console.log("Running LIEC Heav'n Lifecycle Remediation Suite (isolated PGlite, real engine/transaction/retention code)...");

// ============================ LIFECYCLE ====================================
await seed('#EP-01', { admission_status: 'Visa obtained', procedure_status: 'In progress', visa_received_at: '2026-11-01T00:00:00Z' });

await test('L01 First closure (complete) sets both closure columns, episode 1, one event + one audit', async () => {
  const r = await run('#EP-01', 'CASE_CLOSED_COMPLETE', { closingCode: 'Closed complete', closingNotes: 'R1 first closure reason' });
  assert.equal(r.status, 200);
  assert.equal(r.body.episode_no, 1);
  const c = await cand('#EP-01');
  assert.equal(c.procedure_status, 'Close complete');
  assert.equal(c.closure_status, 'CLOSED_COMPLETE');
  assert.equal(c.reopened_for_correction, false);
  const ev = await events('#EP-01');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].episode_no, 1);
  assert.equal(ev[0].note, 'R1 first closure reason');
  assert.equal(await count(`SELECT COUNT(*) n FROM audit_logs WHERE entity_ref='#EP-01' AND action='STUDENT_LIFECYCLE_CASE_CLOSED_COMPLETE'`), 1);
});

await test('L02 Partial reopen: In progress, closure cleared, admission unchanged, notes cleared, original closure preserved in history', async () => {
  const r = await run('#EP-01', 'CASE_REOPENED', { reopenReason: 'R2 reopen to correct a record field' }, { ...ADMIN, email: 'admin.b@liec.test' });
  assert.equal(r.status, 200);
  assert.equal(r.body.episode_no, 1);
  const c = await cand('#EP-01');
  assert.equal(c.procedure_status, 'In progress');
  assert.equal(c.closure_status, null);
  assert.equal(c.admission_status, 'Visa obtained');
  assert.equal(c.closing_notes, null);
  assert.equal(c.closing_code, null);
  assert.equal(c.reopened_for_correction, true);
  assert.equal(c.reopened_by, 'admin.b@liec.test');
  assert.equal(isRecordClosed(c), false);
  const ev = await events('#EP-01');
  assert.equal(ev[1].event_type, 'CASE_REOPENED');
  assert.equal(ev[1].metadata_json.previous_closing_notes, 'R1 first closure reason');
  assert.equal(ev[1].metadata_json.previous_closure_status, 'CLOSED_COMPLETE');
  assert.equal(ev[0].note, 'R1 first closure reason'); // first closure row untouched
});

await test('L03 Progression during partial reopen is blocked (409 REOPENED_FOR_CORRECTION); nothing written', async () => {
  const before = (await events('#EP-01')).length;
  const r = await run('#EP-01', 'VISA_REJECTED');
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'REOPENED_FOR_CORRECTION');
  assert.equal((await events('#EP-01')).length, before);
});

await test('L04 Second closure (incomplete) is episode 2; episode-1 history unchanged', async () => {
  const r = await run('#EP-01', 'CASE_CLOSED_INCOMPLETE', { closingCode: 'Closed incomplete', closingNotes: 'R3 second closure reason' }, { ...ADMIN, email: 'admin.c@liec.test' });
  assert.equal(r.status, 200);
  assert.equal(r.body.episode_no, 2);
  const c = await cand('#EP-01');
  assert.equal(c.closure_status, 'CLOSED_INCOMPLETE');
  assert.equal(c.procedure_status, 'Close incomplete');
  assert.equal(c.reopened_for_correction, false);
});

await test('L05 Second reopen (episode 2) and third closure (episode 3)', async () => {
  const r1 = await run('#EP-01', 'CASE_REOPENED', { reopenReason: 'R4 second reopening reason' });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.episode_no, 2);
  const r2 = await run('#EP-01', 'CASE_CLOSED_INCOMPLETE', { closingCode: 'Closed by advisor', closingNotes: 'R5 third closure reason' });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.episode_no, 3);
});

await test('L06 Every closure/reopen actor, timestamp and reason preserved chronologically', async () => {
  const ev = await events('#EP-01');
  const trail = ev.map((e) => [e.event_type, e.episode_no, e.actor_email, e.note]);
  assert.deepEqual(trail, [
    ['CASE_CLOSED_COMPLETE', 1, 'admin.a@liec.test', 'R1 first closure reason'],
    ['CASE_REOPENED', 1, 'admin.b@liec.test', 'R2 reopen to correct a record field'],
    ['CASE_CLOSED_INCOMPLETE', 2, 'admin.c@liec.test', 'R3 second closure reason'],
    ['CASE_REOPENED', 2, 'admin.a@liec.test', 'R4 second reopening reason'],
    ['CASE_CLOSED_INCOMPLETE', 3, 'admin.a@liec.test', 'R5 third closure reason'],
  ]);
  assert.ok(ev.every((e) => e.occurred_at));
  for (let i = 1; i < ev.length; i++) assert.ok(new Date(ev[i].occurred_at) >= new Date(ev[i - 1].occurred_at));
});

await test('L07 Unauthorised reopen (Secretary) -> 403, nothing written', async () => {
  const before = (await events('#EP-01')).length;
  const r = await run('#EP-01', 'CASE_REOPENED', { reopenReason: 'Secretary attempting reopen' }, SECRETARY);
  assert.equal(r.status, 403);
  assert.equal((await events('#EP-01')).length, before);
});

await seed('#OPEN-01', { admission_status: 'Qualified', procedure_status: 'In progress' });
await test('L08 Reopening an already-open record -> 409 RECORD_NOT_CLOSED, nothing written', async () => {
  const r = await run('#OPEN-01', 'CASE_REOPENED', { reopenReason: 'Reopen of an open record' });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'RECORD_NOT_CLOSED');
  assert.equal((await events('#OPEN-01')).length, 0);
});

await test('L09 Closure on a closed record -> 409 RECORD_CLOSED (terminal protection)', async () => {
  const r = await run('#EP-01', 'CASE_CLOSED_INCOMPLETE', { closingCode: 'Closed incomplete', closingNotes: 'duplicate closure attempt' });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'RECORD_CLOSED');
});

await test('L10 Close complete keeps visa prerequisites (not weakened)', async () => {
  const r = await run('#OPEN-01', 'CASE_CLOSED_COMPLETE', { closingCode: 'Closed complete', closingNotes: 'attempt without visa' });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'VISA_NOT_OBTAINED');
});

await test('L11 Reopen state guard: stale record (concurrently reopened) -> 409 and no duplicate event', async () => {
  await seed('#RACE-01', { admission_status: 'Qualified', procedure_status: 'Close incomplete', closure_status: 'CLOSED_INCOMPLETE' });
  const a = await run('#RACE-01', 'CASE_REOPENED', { reopenReason: 'first reopen wins the lock' });
  const b = await run('#RACE-01', 'CASE_REOPENED', { reopenReason: 'second reopen arrives later' });
  assert.equal(a.status, 200);
  assert.equal(b.status, 409);
  assert.equal(await count(`SELECT COUNT(*) n FROM student_lifecycle_events WHERE candidate_ref='#RACE-01' AND event_type='CASE_REOPENED'`), 1);
});

await test('L12 Section A rejects direct status edits with 422 LIFECYCLE_EVENT_REQUIRED and no longer writes body statuses (source check)', async () => {
  const src = fs.readFileSync(new URL('../src/app/api/candidats/route.ts', import.meta.url), 'utf8');
  assert.ok(src.includes("code: 'LIFECYCLE_EVENT_REQUIRED'"));
  assert.ok(src.includes('{ status: 422, headers: corsHeaders() }'));
  assert.ok(src.includes('const admissionStatus = cand.admission_status;'));
  assert.ok(src.includes('const procedureStatus = cand.procedure_status;'));
  assert.ok(!src.includes('SET closure_status = $1, closure_note = $2'), 'legacy hand-written closure SQL removed');
  const ui = fs.readFileSync(new URL('../src/components/CandidatsScreen.tsx', import.meta.url), 'utf8');
  assert.ok(!ui.includes('admission_status: formAdmissionStatus.trim()'), 'Section A no longer submits statuses');
  assert.ok(ui.includes('data-testid="section-a-admission-status"'));
});

// ============================ IDEMPOTENCY ==================================
await seed('#IDEM-01', { admission_status: 'Qualified', procedure_status: 'New', qualified_at: '2026-01-15T09:00:00Z' });

await test('I01 Same-key replay returns replayed and writes no extra event or audit rows', async () => {
  const k = 'key-repeatable-0001';
  const r1 = await run('#IDEM-01', 'AVI_APPLIED', {}, ADMIN, k);
  const e1 = (await events('#IDEM-01')).length;
  const a1 = await count(`SELECT COUNT(*) n FROM audit_logs WHERE entity_ref='#IDEM-01'`);
  const r2 = await run('#IDEM-01', 'AVI_APPLIED', {}, ADMIN, k);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(r2.body.replayed, true);
  assert.equal((await events('#IDEM-01')).length, e1);
  assert.equal(await count(`SELECT COUNT(*) n FROM audit_logs WHERE entity_ref='#IDEM-01'`), a1);
});

await test('I02 Same key with a different payload -> 409 IDEMPOTENCY_KEY_CONFLICT', async () => {
  const r = await run('#IDEM-01', 'AVI_APPLIED', { note: 'different payload' }, ADMIN, 'key-repeatable-0001');
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'IDEMPOTENCY_KEY_CONFLICT');
});

await test('I03 Repeatable event with a new key is recorded again', async () => {
  const before = await count(`SELECT COUNT(*) n FROM student_lifecycle_events WHERE candidate_ref='#IDEM-01' AND event_type='AVI_APPLIED'`);
  const r = await run('#IDEM-01', 'AVI_APPLIED', {}, ADMIN, 'key-repeatable-0002');
  assert.equal(r.status, 200);
  assert.equal(await count(`SELECT COUNT(*) n FROM student_lifecycle_events WHERE candidate_ref='#IDEM-01' AND event_type='AVI_APPLIED'`), before + 1);
});

await test('I04 Idempotent event already reached -> 200 no_op, no rows (SCHOOL_ADMITTED twice)', async () => {
  await seed('#IDEM-02', { admission_status: 'Webinaire in progress', procedure_status: 'In progress' });
  const r1 = await run('#IDEM-02', 'SCHOOL_ADMITTED', {}, ADMIN, 'key-school-0001');
  const n = (await events('#IDEM-02')).length;
  const r2 = await run('#IDEM-02', 'SCHOOL_ADMITTED', {}, ADMIN, 'key-school-0002');
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(r2.body.no_op, true);
  assert.equal((await events('#IDEM-02')).length, n);
});

await test('I05 Repeated appeal operations -> 409 APPEAL_STATE_CONFLICT (Q8)', async () => {
  await seed('#APP-01', { admission_status: 'Visa rejected', procedure_status: 'In progress' });
  assert.equal((await run('#APP-01', 'VISA_APPEAL_INITIATED')).status, 200);
  const again = await run('#APP-01', 'VISA_APPEAL_INITIATED');
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'APPEAL_STATE_CONFLICT');
});

await test('I06 Concurrent duplicate key is rejected by the database unique index (no duplicate row)', async () => {
  await assert.rejects(
    () => pg.query(
      `INSERT INTO student_lifecycle_events (candidate_ref, event_type, actor_email, idempotency_key) VALUES ('#IDEM-01','AVI_APPLIED','x@liec.test','key-repeatable-0002')`
    ),
    /duplicate key|unique/i
  );
});

await test('I07 Request hash is stable regardless of key order', async () => {
  assert.equal(computeRequestHash('X', { a: 1, b: 2 }), computeRequestHash('X', { b: 2, a: 1 }));
  assert.notEqual(computeRequestHash('X', { a: 1 }), computeRequestHash('X', { a: 2 }));
});

// ============================ PREREQUISITES ================================
await test('W01 WEBINAIRE_STARTED uses database values; forged client flag rejected with missing list', async () => {
  await seed('#WEB-01', { admission_status: 'Qualified', procedure_status: 'New', first_instalment_paid: false, qualified_at: null });
  const r = await run('#WEB-01', 'WEBINAIRE_STARTED', { firstInstalmentVerified: true });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'PREREQUISITE_MISSING');
  assert.deepEqual(r.body.missing, ['first_instalment_paid', 'qualified_at']);
});

await test('W02 WEBINAIRE_STARTED succeeds when first_instalment_paid = TRUE and qualified_at set (no client flag)', async () => {
  await seed('#WEB-02', { admission_status: 'Qualified', procedure_status: 'New', first_instalment_paid: true, qualified_at: '2026-02-01T00:00:00Z' });
  const r = await run('#WEB-02', 'WEBINAIRE_STARTED', {});
  assert.equal(r.status, 200);
  assert.equal(r.body.admission_status, 'Webinaire in progress');
});

await test('W03 QUALIFIED reads eligibility, registration_completed, and first_instalment_paid from the database (Q9)', async () => {
  await pg.exec(`
    CREATE TABLE IF NOT EXISTS public.prospects (
      id SERIAL PRIMARY KEY,
      converted_candidate_ref VARCHAR(64),
      eligibility_status VARCHAR(64)
    );
  `);
  await seed('#QUA-01', { procedure_status: 'New', registration_completed: false, first_instalment_paid: true });
  await pg.query(`INSERT INTO public.prospects (converted_candidate_ref, eligibility_status) VALUES ('#QUA-01', 'Pending')`);
  // Client flags alone cannot bypass server-side eligibility or registration checks
  const forged = await run('#QUA-01', 'QUALIFIED', { eligibilityConfirmed: true, registrationCompleted: true, firstInstalmentVerified: true });
  assert.equal(forged.status, 400);
  assert.deepEqual(forged.body.missing, ['eligibility_confirmed', 'registration_completed']);

  await pg.query(`UPDATE public.prospects SET eligibility_status = 'Eligible' WHERE converted_candidate_ref = '#QUA-01'`);
  await pg.query(`UPDATE candidats SET registration_completed = TRUE WHERE ref = '#QUA-01'`);
  // Succeeds with zero client flags because all 3 gates are verified in DB
  const ok = await run('#QUA-01', 'QUALIFIED', {});
  assert.equal(ok.status, 200);
  assert.ok((await cand('#QUA-01')).qualified_at);
  const replay = await run('#QUA-01', 'QUALIFIED', {});
  assert.equal(replay.body.no_op, true);
});

await test('W04 Retention events cannot be submitted to the lifecycle engine; RECORD_ARCHIVED removed (Q2)', async () => {
  await seed('#RET-EV', { admission_status: 'Qualified', procedure_status: 'In progress' });
  const r = await run('#RET-EV', 'RECORD_PURGED');
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'RETENTION_EVENT_NOT_SUPPORTED');
  const src = fs.readFileSync(new URL('../src/lib/studentLifecycle.ts', import.meta.url), 'utf8');
  assert.ok(!src.includes("| 'RECORD_ARCHIVED'"));
});

await test('W05 Closures no longer write the retired 2/7/18-month deadlines (D3)', async () => {
  const c = await cand('#EP-01');
  assert.equal(c.deletion_due_at, null);
  assert.equal(c.archive_due_at, null);
});

// ============================ RETENTION POLICY =============================
await test('R01 11-month deadline uses calendar months, clamped to month end, incl. leap years (Q7)', async () => {
  const iso = (s) => addCalendarMonthsClampedUtc(new Date(s), 11).toISOString().slice(0, 10);
  assert.equal(iso('2026-01-15T10:00:00Z'), '2026-12-15');
  assert.equal(iso('2026-03-31T00:00:00Z'), '2027-02-28');
  assert.equal(iso('2027-03-31T00:00:00Z'), '2028-02-29'); // leap year target
  assert.equal(iso('2026-12-31T00:00:00Z'), '2027-11-30');
  assert.equal(iso('2027-05-31T00:00:00Z'), '2028-04-30');
  assert.equal(computeRetentionDeadline(null), null);
});

await test('R02 Eligibility: boundary at the deadline, missing qualified_at, early purge condition (Q3)', async () => {
  const q = '2026-01-15T10:00:00Z';
  assert.equal(evaluateRetentionEligibility({ qualified_at: q }, new Date('2026-12-15T09:59:59Z')).standardEligible, false);
  assert.equal(evaluateRetentionEligibility({ qualified_at: q }, new Date('2026-12-15T10:00:00Z')).standardEligible, true);
  const noQ = evaluateRetentionEligibility({ qualified_at: null }, new Date('2030-01-01'));
  assert.equal(noQ.standardEligible, false);
  assert.equal(noQ.deadline, null);
  assert.equal(evaluateRetentionEligibility({ admission_status: 'Visa obtained', visa_received_at: null }).earlyEligible, false);
  assert.equal(evaluateRetentionEligibility({ admission_status: 'Visa obtained', visa_received_at: '2026-06-01' }).earlyEligible, true);
  assert.equal(evaluateRetentionEligibility({ admission_status: 'Visa rejected', visa_received_at: '2026-06-01' }).earlyEligible, false);
});

await test('R03 Purge guard: LEGAL_HOLD wins, REQUIRES_REVIEW is never approval', async () => {
  const base = { qualified_at: '2020-01-01T00:00:00Z' };
  assert.equal(evaluatePurgeGuard({ ...base, legal_review_status: 'LEGAL_HOLD' }).code, 'LEGAL_HOLD_ACTIVE');
  assert.equal(evaluatePurgeGuard({ ...base, legal_review_status: 'LEGAL_HOLD' }).httpStatus, 423);
  assert.equal(evaluatePurgeGuard({ ...base, legal_review_status: 'REQUIRES_REVIEW' }).code, 'DELETION_APPROVAL_REQUIRED');
  assert.equal(evaluatePurgeGuard({ ...base, legal_review_status: 'APPROVED_FOR_DELETION' }).allowed, true);
  assert.equal(evaluatePurgeGuard({ qualified_at: null, legal_review_status: 'APPROVED_FOR_DELETION' }).code, 'NOT_ELIGIBLE');
});

await test('R04 collectDeletionItems gathers and de-duplicates pieces + accommodation keys', async () => {
  const items = collectDeletionItems(
    JSON.stringify([{ name: 'Passport', s3_key: 'evidence/a' }, { name: 'Inline', data_base64: 'xx' }, { name: 'Dup', s3_key: 'evidence/a' }]),
    [{ id: 7, attachments_json: JSON.stringify([{ name: 'Lease', s3_key: 'evidence/b' }]) }]
  );
  assert.deepEqual(items.map((i) => i.storageKey), ['evidence/a', 'evidence/b']);
});

// ============================ RETENTION WORKFLOW ===========================
const RADMIN = { email: 'admin.ret@liec.test', label: 'Ret Admin (Admin)', isAdmin: true };
const RSEC = { email: 'sec.ret@liec.test', label: 'Ret Sec (Secretary)', isAdmin: false };
const storage = new Map();
let failKeys = new Set();
const storageDeps = {
  withTransaction,
  recordLifecycleEvent,
  evaluatePurgeGuard,
  collectDeletionItems,
  deleteObject: async (key) => {
    if (failKeys.has(key)) return { success: false, error: 'simulated S3 outage' };
    storage.delete(key);
    return { success: true };
  },
};
const OLD_Q = '2020-01-01T00:00:00Z';
const pieces = (keys) => JSON.stringify(keys.map((k, i) => ({ name: `Doc ${i}`, s3_key: k })));

await test('R05 Legal Hold set/release and deletion approval are Admin-only (Secretary -> 403)', async () => {
  await seed('#RH-01', { qualified_at: OLD_Q, pieces_json: pieces(['k/rh1']) });
  const r = await applyLegalReviewDecision(db, { ref: '#RH-01', decision: 'APPROVE_DELETION', reason: 'secretary attempt', actor: RSEC }, storageDeps);
  assert.equal(r.status, 403);
  const h = await applyLegalReviewDecision(db, { ref: '#RH-01', decision: 'SET_LEGAL_HOLD', reason: 'secretary hold attempt', actor: RSEC }, storageDeps);
  assert.equal(h.status, 403);
});

await test('R06 Purge without explicit approval is refused (REQUIRES_REVIEW is not approval); nothing deleted', async () => {
  storage.set('k/rh1', 'x');
  const r = await startDeletionOperation(db, { ref: '#RH-01', actor: RADMIN }, storageDeps);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'DELETION_APPROVAL_REQUIRED');
  assert.ok(storage.has('k/rh1'));
});

await test('R07 Legal Hold blocks purge even after an earlier approval; hold clears approval', async () => {
  assert.equal((await applyLegalReviewDecision(db, { ref: '#RH-01', decision: 'APPROVE_DELETION', reason: 'approved by admin after review', actor: RADMIN }, storageDeps)).status, 200);
  assert.equal((await applyLegalReviewDecision(db, { ref: '#RH-01', decision: 'SET_LEGAL_HOLD', reason: 'litigation notice received', actor: RADMIN }, storageDeps)).status, 200);
  const c = await cand('#RH-01');
  assert.equal(c.legal_review_status, 'LEGAL_HOLD');
  assert.equal(c.deletion_approved_at, null);
  const r = await startDeletionOperation(db, { ref: '#RH-01', actor: RADMIN }, storageDeps);
  assert.equal(r.status, 423);
  assert.equal(r.body.code, 'LEGAL_HOLD_ACTIVE');
  const approve = await applyLegalReviewDecision(db, { ref: '#RH-01', decision: 'APPROVE_DELETION', reason: 'approval during hold attempt', actor: RADMIN }, storageDeps);
  assert.equal(approve.status, 423);
  assert.ok(storage.has('k/rh1'));
});

await test('R08 Release returns to REQUIRES_REVIEW (re-approval needed); each decision recorded as RETENTION_LEGAL_REVIEWED', async () => {
  assert.equal((await applyLegalReviewDecision(db, { ref: '#RH-01', decision: 'RELEASE_LEGAL_HOLD', reason: 'litigation closed, hold lifted', actor: RADMIN }, storageDeps)).status, 200);
  assert.equal((await cand('#RH-01')).legal_review_status, 'REQUIRES_REVIEW');
  const decisions = (await events('#RH-01')).filter((e) => e.event_type === 'RETENTION_LEGAL_REVIEWED').map((e) => e.metadata_json.decision);
  assert.deepEqual(decisions, ['APPROVE_DELETION', 'SET_LEGAL_HOLD', 'RELEASE_LEGAL_HOLD']);
  assert.ok((await events('#RH-01')).every((e) => e.source === 'retention'));
});

await test('R09 S3 partial failure: documents_purged stays FALSE, no RECORD_PURGED, keys retained; retry completes and records one RECORD_PURGED', async () => {
  await seed('#RP-01', { qualified_at: OLD_Q, pieces_json: pieces(['k/p1', 'k/p2']) });
  await pg.query(`INSERT INTO accommodation_requests (ref, student_ref, student_name, attachments_json) VALUES ('ACC-RP-01', '#RP-01', 'Synthetic Student', $1)`, [JSON.stringify([{ name: 'Lease', s3_key: 'k/p3' }])]);
  await pg.query(`INSERT INTO accommodation_access_tokens (request_ref) VALUES ('ACC-RP-01')`);
  ['k/p1', 'k/p2', 'k/p3'].forEach((k) => storage.set(k, 'x'));
  await applyLegalReviewDecision(db, { ref: '#RP-01', decision: 'APPROVE_DELETION', reason: 'deadline reached, approved', actor: RADMIN }, storageDeps);
  const started = await startDeletionOperation(db, { ref: '#RP-01', actor: RSEC, requestedTrigger: 'deadline_purge' }, storageDeps);
  assert.equal(started.status, 201);
  assert.equal(started.body.item_count, 3);
  failKeys = new Set(['k/p2']);
  const first = await processDeletionOperation(db, { operationId: started.body.operation_id, actor: RSEC }, storageDeps);
  assert.equal(first.status, 502);
  assert.equal(first.body.status, 'PARTIAL_FAILURE');
  let c = await cand('#RP-01');
  assert.equal(c.documents_purged, false);
  assert.ok(c.pieces_json.includes('k/p2'), 'failed key must be retained for retry');
  assert.equal(await count(`SELECT COUNT(*) n FROM student_lifecycle_events WHERE candidate_ref='#RP-01' AND event_type='RECORD_PURGED'`), 0);
  const dup = await startDeletionOperation(db, { ref: '#RP-01', actor: RSEC }, storageDeps);
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'DELETION_OPERATION_OPEN');

  failKeys = new Set();
  const retry = await processDeletionOperation(db, { operationId: started.body.operation_id, actor: RSEC }, storageDeps);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.status, 'COMPLETED');
  c = await cand('#RP-01');
  assert.equal(c.documents_purged, true);
  assert.ok(!c.pieces_json.includes('k/p'));
  assert.equal(storage.size === 0 || !['k/p1', 'k/p2', 'k/p3'].some((k) => storage.has(k)), true);
  assert.equal(await count(`SELECT COUNT(*) n FROM student_lifecycle_events WHERE candidate_ref='#RP-01' AND event_type='RECORD_PURGED'`), 1);
  assert.equal(await count(`SELECT COUNT(*) n FROM accommodation_access_tokens WHERE request_ref='ACC-RP-01' AND revoked = TRUE`), 1);
  assert.equal(await count(`SELECT COUNT(*) n FROM document_retention_logs WHERE student_ref='#RP-01' AND status='PURGED'`), 1);
  const again = await processDeletionOperation(db, { operationId: started.body.operation_id, actor: RSEC }, storageDeps);
  assert.equal(again.body.already_completed, true);
  assert.equal(await count(`SELECT COUNT(*) n FROM student_lifecycle_events WHERE candidate_ref='#RP-01' AND event_type='RECORD_PURGED'`), 1);
});

await test('R10 Legal Hold set mid-operation halts remaining deletions (HALTED_LEGAL_HOLD) and blocks finalisation', async () => {
  await seed('#RP-02', { qualified_at: OLD_Q, pieces_json: pieces(['k/h1', 'k/h2']) });
  ['k/h1', 'k/h2'].forEach((k) => storage.set(k, 'x'));
  await applyLegalReviewDecision(db, { ref: '#RP-02', decision: 'APPROVE_DELETION', reason: 'approved before hold arrives', actor: RADMIN }, storageDeps);
  const started = await startDeletionOperation(db, { ref: '#RP-02', actor: RADMIN }, storageDeps);
  const hookDeps = {
    ...storageDeps,
    deleteObject: async (key) => {
      storage.delete(key);
      await pg.query(`UPDATE candidats SET legal_review_status = 'LEGAL_HOLD' WHERE ref = '#RP-02'`);
      return { success: true };
    },
  };
  const r = await processDeletionOperation(db, { operationId: started.body.operation_id, actor: RADMIN }, hookDeps);
  assert.equal(r.status, 423);
  assert.equal(r.body.status, 'HALTED_LEGAL_HOLD');
  assert.ok(storage.has('k/h2'), 'second object must not be deleted once a hold is active');
  assert.equal((await cand('#RP-02')).documents_purged, false);
  assert.equal(await count(`SELECT COUNT(*) n FROM student_lifecycle_events WHERE candidate_ref='#RP-02' AND event_type='RECORD_PURGED'`), 0);
});

await test('R11 Batch path skips Legal Hold and unapproved records (SQL filter + guard)', async () => {
  const rows = (await pg.query(
    `SELECT ref FROM candidats WHERE documents_purged = FALSE AND legal_review_status = 'APPROVED_FOR_DELETION' AND qualified_at IS NOT NULL`
  )).rows.map((r) => r.ref);
  assert.ok(!rows.includes('#RP-02')); // under hold
  assert.ok(!rows.includes('#RH-01')); // released, not re-approved
  const src = fs.readFileSync(new URL('../src/app/api/retention/route.ts', import.meta.url), 'utf8');
  assert.ok(src.includes("AND legal_review_status = 'APPROVED_FOR_DELETION'"));
});

await test('R12 Finalisation failure rolls back documents_purged, retention log and RECORD_PURGED together', async () => {
  await seed('#RP-03', { qualified_at: OLD_Q, pieces_json: pieces(['k/f1']) });
  storage.set('k/f1', 'x');
  await applyLegalReviewDecision(db, { ref: '#RP-03', decision: 'APPROVE_DELETION', reason: 'approved for rollback test', actor: RADMIN }, storageDeps);
  const started = await startDeletionOperation(db, { ref: '#RP-03', actor: RADMIN }, storageDeps);
  const failingDeps = { ...storageDeps, recordLifecycleEvent: async () => { throw new Error('FORCED_EVENT_FAILURE'); } };
  await assert.rejects(() => processDeletionOperation(db, { operationId: started.body.operation_id, actor: RADMIN }, failingDeps), /FORCED_EVENT_FAILURE/);
  const c = await cand('#RP-03');
  assert.equal(c.documents_purged, false);
  assert.equal(await count(`SELECT COUNT(*) n FROM document_retention_logs WHERE student_ref='#RP-03'`), 0);
  assert.equal(await count(`SELECT COUNT(*) n FROM student_lifecycle_events WHERE candidate_ref='#RP-03' AND event_type='RECORD_PURGED'`), 0);
  const recovered = await processDeletionOperation(db, { operationId: started.body.operation_id, actor: RADMIN }, storageDeps);
  assert.equal(recovered.body.status, 'COMPLETED');
});

// ============================ AUDIT / HISTORY ==============================
await test('A01 Lifecycle transaction rollback: forced audit failure leaves record and history unchanged', async () => {
  await seed('#TX-01', { admission_status: 'Qualified', procedure_status: 'In progress' });
  const failing = {
    ...db,
    async query(sql, params) {
      if (sql.includes('INSERT INTO public.audit_logs')) throw new Error('FORCED_AUDIT_FAILURE');
      return db.query(sql, params);
    },
  };
  await assert.rejects(
    () => withTransaction(failing, (tx) => executeLifecycleTransaction(tx, { ref: '#TX-01', event: 'DROPPED_CANCELLED', actorEmail: ADMIN.email, actorRole: 'Admin', isAdmin: true, body: {} }, DEPS)),
    /FORCED_AUDIT_FAILURE|TRANSACTION_ABORTED/
  );
  const c = await cand('#TX-01');
  assert.equal(c.closure_status, null);
  assert.equal((await events('#TX-01')).length, 0);
});

await test('A02 Every lifecycle event has exactly one matching audit row (consistency)', async () => {
  const orphan = await count(
    `SELECT COUNT(*) n FROM student_lifecycle_events e
     WHERE e.source = 'lifecycle'
       AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.entity_ref = e.candidate_ref
                       AND a.action = 'STUDENT_LIFECYCLE_' || e.event_type
                       AND (a.details::jsonb ->> 'lifecycle_event_id')::int = e.id)`
  );
  assert.equal(orphan, 0);
});

await test('A03 Append-only: UPDATE and DELETE on student_lifecycle_events are rejected', async () => {
  await assert.rejects(() => pg.query(`UPDATE student_lifecycle_events SET note = 'rewrite' WHERE candidate_ref = '#EP-01'`), /append-only/);
  await assert.rejects(() => pg.query(`DELETE FROM student_lifecycle_events WHERE candidate_ref = '#EP-01'`), /append-only/);
  assert.equal((await events('#EP-01'))[0].note, 'R1 first closure reason');
});

await test('A04 Corrections are new EVENT_CORRECTION rows referencing the original (Admin only)', async () => {
  const orig = (await events('#EP-01'))[0];
  const denied = await withTransaction(db, (tx) => recordCorrectionEvent(tx, { ref: '#EP-01', originalEventId: orig.id, actorEmail: SECRETARY.email, isAdmin: false, reason: 'secretary correction attempt', correction: {} }));
  assert.equal(denied.status, 403);
  const ok = await withTransaction(db, (tx) => recordCorrectionEvent(tx, { ref: '#EP-01', originalEventId: orig.id, actorEmail: ADMIN.email, isAdmin: true, reason: 'Closing note had a typo in the student name', correction: { note: 'R1 first closure reason (corrected)' } }));
  assert.equal(ok.status, 200);
  const corr = (await pg.query(`SELECT * FROM student_lifecycle_events WHERE id = $1`, [ok.body.correction_event_id])).rows[0];
  assert.equal(corr.event_type, 'EVENT_CORRECTION');
  assert.equal(corr.supersedes_event_id, orig.id);
  assert.equal((await events('#EP-01'))[0].note, 'R1 first closure reason');
});

await test('A05 Backfill imports only reliably parseable legacy rows, with provenance; uncertain row left out', async () => {
  const ev = await events('#LEG-01');
  assert.equal(ev.length, 2);
  assert.deepEqual(ev.map((e) => [e.event_type, e.episode_no, e.actor_email, e.note, e.source]), [
    ['CASE_CLOSED_COMPLETE', 1, 'Admin A (Admin)', 'legacy closure one', 'legacy_backfill'],
    ['CASE_REOPENED', 1, 'Admin B (Admin)', 'legacy reopen reason', 'legacy_backfill'],
  ]);
  assert.ok(ev.every((e) => e.provenance_json && e.provenance_json.origin === 'audit_logs' && e.provenance_json.audit_log_id));
  assert.ok(ev.every((e) => e.new_admission_status === null && e.new_procedure_status === null), 'statuses never fabricated');
});

await test('A06 Backfill is re-run safe (idempotent via provenance keys)', async () => {
  // Trigger blocks the episode UPDATE step, so re-run only the INSERT part of the backfill file.
  const sql = fs.readFileSync(new URL('../migrations/20261217_02_backfill_legacy_closure_events.sql', import.meta.url), 'utf8');
  const inserts = sql.split('-- 3. Assign closure episode numbers')[0].replace(/^[\s\S]*?BEGIN;/, '');
  await pg.exec(inserts);
  assert.equal((await events('#LEG-01')).length, 2);
});

// ============================ PERMISSIONS ==================================
await test('P01 Admin-only engine events stay Admin-only (AVI_PARENT_VALIDATED, CASE_REOPENED)', async () => {
  await seed('#PERM-01', { admission_status: 'AVI Applied', procedure_status: 'In progress' });
  const r = await run('#PERM-01', 'AVI_PARENT_VALIDATED', { parentCapacityVerified: true }, SECRETARY);
  assert.equal(r.status, 403);
  const ok = await run('#PERM-01', 'AVI_PARENT_VALIDATED', { parentCapacityVerified: true }, ADMIN);
  assert.equal(ok.status, 200);
});

await test('P02 Finance Officer and close/reopen adapters keep existing API restrictions (source check)', async () => {
  const life = fs.readFileSync(new URL('../src/app/api/candidats/lifecycle/route.ts', import.meta.url), 'utf8');
  assert.ok(life.includes("access.scope === 'relevant_avi_only'"));
  const cands = fs.readFileSync(new URL('../src/app/api/candidats/route.ts', import.meta.url), 'utf8');
  assert.ok(cands.includes("if (auth.user.business_profile !== 'Admin')"), 'reopen_student remains Admin-profile only');
  assert.ok(cands.includes("event: 'CASE_REOPENED'"));
  assert.ok(cands.includes("lifecycleEvent = closureStatus === 'CLOSED_COMPLETE' ? 'CASE_CLOSED_COMPLETE' : 'CASE_CLOSED_INCOMPLETE'"));
  const ret = fs.readFileSync(new URL('../src/app/api/retention/route.ts', import.meta.url), 'utf8');
  assert.ok(ret.includes('canManageDocumentRetention(user)'));
});

await test('P03 Partially reopened record rejects already-reached idempotent event with 409 (not 200 no_op)', async () => {
  await seed('#REOP-IDEM', {
    admission_status: 'School admitted',
    procedure_status: 'In progress',
  });
  await pg.query(`UPDATE candidats SET reopened_for_correction = TRUE WHERE ref = '#REOP-IDEM'`);
  const r = await run('#REOP-IDEM', 'SCHOOL_ADMITTED', {}, ADMIN);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'REOPENED_FOR_CORRECTION');
});

await test('P04 Role-based StudentLifecyclePanel restricts Finance Officer, Secretary, Admin, and partial reopening', async () => {
  const panel = fs.readFileSync(new URL('../src/components/StudentLifecyclePanel.tsx', import.meta.url), 'utf8');
  assert.ok(panel.includes("if (params.role === 'avi') return [];"), 'Finance Officer receives no lifecycle transitions');
  assert.ok(panel.includes('if (opt.adminOnly && !params.isAdmin) return false;'), 'Secretary excludes Admin-only events');
  assert.ok(panel.includes('if (params.reopenedForCorrection && !opt.isClosure) return false;'), 'Partial reopening allows only closure events');
  assert.ok(panel.includes("'Idempotency-Key': idempotencyKey"), 'Panel sends Idempotency-Key on every transition');
  assert.ok(!panel.includes('firstInstalmentVerified'), 'No client-side firstInstalmentVerified bypass checkbox');
  assert.ok(!panel.includes('2m retention'), 'Outdated 2m retention label removed');
  assert.ok(!panel.includes('RECORD_ARCHIVED'), 'Removed RECORD_ARCHIVED is not exposed');
  assert.ok(!panel.includes("'QUALIFIED'"), 'System-driven QUALIFIED is not exposed in panel');
});

await test('P05 CandidatsScreen mounts StudentLifecyclePanel inside Section A with role and reopenedForCorrection props', async () => {
  const screen = fs.readFileSync(new URL('../src/components/CandidatsScreen.tsx', import.meta.url), 'utf8');
  assert.ok(screen.includes("import StudentLifecyclePanel from '@/components/StudentLifecyclePanel';"));
  assert.ok(screen.includes('<StudentLifecyclePanel'));
  assert.ok(screen.includes('reopenedForCorrection={Boolean(selectedCandidat?.reopened_for_correction)}'));
});

// ======================== Q1 OPTION B: ADMINISTRATIVE CLOSURE ==============
await test('AC01 CASE_CLOSED_ADMINISTRATIVE enforces Admin-only, controlled closing code, and 10-char notes', async () => {
  await seed('#ADM-01', { admission_status: 'School admitted', procedure_status: 'In progress' });
  const sec = await run('#ADM-01', 'CASE_CLOSED_ADMINISTRATIVE', {
    closingCode: 'ADMIN_COMPLIANCE_CLOSURE',
    closingNotes: 'Valid compliance reason for closure',
  }, SECRETARY);
  assert.equal(sec.status, 403);

  const badCode = await run('#ADM-01', 'CASE_CLOSED_ADMINISTRATIVE', {
    closingCode: 'Closed by advisor',
    closingNotes: 'Valid compliance reason for closure',
  }, ADMIN);
  assert.equal(badCode.status, 400);
  assert.equal(badCode.body.code, 'ADMIN_CLOSING_CODE_REQUIRED');

  const shortNote = await run('#ADM-01', 'CASE_CLOSED_ADMINISTRATIVE', {
    closingCode: 'DUPLICATE_RECORD',
    closingNotes: 'too short',
  }, ADMIN);
  assert.equal(shortNote.status, 400);
  assert.equal(shortNote.body.code, 'CLOSING_NOTES_REQUIRED');
});

await test('AC02 CASE_CLOSED_ADMINISTRATIVE sets CLOSED_ADMINISTRATIVE, Close incomplete, preserves admission_status, allocates episode 1', async () => {
  const ok = await run('#ADM-01', 'CASE_CLOSED_ADMINISTRATIVE', {
    closingCode: 'DUPLICATE_RECORD',
    closingNotes: 'Duplicate student file consolidated under primary reference.',
  }, ADMIN, 'adm-close-key-0001');
  assert.equal(ok.status, 200);
  const c = await cand('#ADM-01');
  assert.equal(c.closure_status, 'CLOSED_ADMINISTRATIVE');
  assert.equal(c.procedure_status, 'Close incomplete');
  assert.equal(c.admission_status, 'School admitted');
  assert.equal(c.closing_code, 'DUPLICATE_RECORD');
  assert.equal(isRecordClosed(c), true);
  const ev = await events('#ADM-01');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].event_type, 'CASE_CLOSED_ADMINISTRATIVE');
  assert.equal(ev[0].episode_no, 1);
});

await test('AC03 CASE_CLOSED_ADMINISTRATIVE idempotency replay and terminal-state protection', async () => {
  const replay = await run('#ADM-01', 'CASE_CLOSED_ADMINISTRATIVE', {
    closingCode: 'DUPLICATE_RECORD',
    closingNotes: 'Duplicate student file consolidated under primary reference.',
  }, ADMIN, 'adm-close-key-0001');
  assert.equal(replay.status, 200);
  assert.equal(replay.body.replayed, true);
  assert.equal((await events('#ADM-01')).length, 1);

  const dup = await run('#ADM-01', 'CASE_CLOSED_ADMINISTRATIVE', {
    closingCode: 'WITHDRAWN_BY_ADMIN',
    closingNotes: 'Second closure attempt on already-closed record.',
  }, ADMIN, 'adm-close-key-0002');
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'RECORD_CLOSED');
});

await test('AC04 Partial reopening works on CLOSED_ADMINISTRATIVE and re-closure increments episode to 2', async () => {
  const reop = await run('#ADM-01', 'CASE_REOPENED', {
    reopenReason: 'Admin correction needed on duplicate merge reference.',
  }, ADMIN);
  assert.equal(reop.status, 200);
  const c1 = await cand('#ADM-01');
  assert.equal(c1.closure_status, null);
  assert.equal(c1.procedure_status, 'In progress');
  assert.equal(c1.reopened_for_correction, true);
  assert.equal(isRecordClosed(c1), false);

  const blocked = await run('#ADM-01', 'CAMPUS_FRANCE_SUBMITTED', {}, ADMIN);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.code, 'REOPENED_FOR_CORRECTION');

  const close2 = await run('#ADM-01', 'CASE_CLOSED_ADMINISTRATIVE', {
    closingCode: 'ADMIN_COMPLIANCE_CLOSURE',
    closingNotes: 'Re-closed administratively after reference correction.',
  }, ADMIN);
  assert.equal(close2.status, 200);
  const c2 = await cand('#ADM-01');
  assert.equal(c2.closure_status, 'CLOSED_ADMINISTRATIVE');
  assert.equal(c2.reopened_for_correction, false);
  const ev2 = await events('#ADM-01');
  assert.equal(ev2[ev2.length - 1].episode_no, 2);
});

await test('AC05 Reporting and module counters recognise CLOSED_ADMINISTRATIVE as closed (excluded from active)', async () => {
  const counts = computeClosureCounts(
    [
      { closure_status: null, closed_at: null },
      { closure_status: 'CLOSED_COMPLETE', closed_at: '2026-05-01T00:00:00Z' },
      { closure_status: 'CLOSED_INCOMPLETE', closed_at: '2026-05-01T00:00:00Z' },
      { closure_status: 'CLOSED_ADMINISTRATIVE', closed_at: '2026-05-01T00:00:00Z' },
    ],
    'live',
    null
  );
  assert.deepEqual(counts, {
    active_students_count: 1,
    closed_complete_count: 1,
    closed_incomplete_count: 1,
    closed_administrative_count: 1,
  });
  assert.equal(
    isActionableCandidat({ procedure_status: 'New', closure_status: 'CLOSED_ADMINISTRATIVE' }),
    false
  );
});

// ======================== Q9: AMBIGUOUS PROSPECT MATCH SAFEGUARD ===========
await test('Q9-01 Zero matching prospects: qualification rejected fail-closed (even with client flag)', async () => {
  await pg.exec(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS prospect_id INTEGER;`);
  await seed('#Q9-ZERO', { procedure_status: 'New', registration_completed: true, first_instalment_paid: true });
  const r = await run('#Q9-ZERO', 'QUALIFIED', { eligibilityConfirmed: true });
  assert.equal(r.status, 400);
  assert.deepEqual(r.body.missing, ['eligibility_confirmed']);
  assert.equal((await events('#Q9-ZERO')).length, 0);
});

await test('Q9-02 One eligible matching prospect: qualification succeeds without client flags', async () => {
  await seed('#Q9-ONE-ELIG', { procedure_status: 'New', registration_completed: true, first_instalment_paid: true });
  await pg.query(`INSERT INTO public.prospects (converted_candidate_ref, eligibility_status) VALUES ('#Q9-ONE-ELIG', 'Eligible')`);
  const r = await run('#Q9-ONE-ELIG', 'QUALIFIED', {});
  assert.equal(r.status, 200);
  assert.ok((await cand('#Q9-ONE-ELIG')).qualified_at);
});

await test('Q9-03 One ineligible matching prospect: qualification rejected (client flag cannot bypass)', async () => {
  await seed('#Q9-ONE-INELIG', { procedure_status: 'New', registration_completed: true, first_instalment_paid: true });
  await pg.query(`INSERT INTO public.prospects (converted_candidate_ref, eligibility_status) VALUES ('#Q9-ONE-INELIG', 'Not Eligible')`);
  const r = await run('#Q9-ONE-INELIG', 'QUALIFIED', { eligibilityConfirmed: true });
  assert.equal(r.status, 400);
  assert.deepEqual(r.body.missing, ['eligibility_confirmed']);
  assert.equal((await events('#Q9-ONE-INELIG')).length, 0);
});

await test('Q9-04 Two matching prospects, both eligible: rejected with 409 AMBIGUOUS_PROSPECT_LINK and zero rows written', async () => {
  await seed('#Q9-TWO-ELIG', { procedure_status: 'New', registration_completed: true, first_instalment_paid: true });
  await pg.query(`INSERT INTO public.prospects (converted_candidate_ref, eligibility_status) VALUES ('#Q9-TWO-ELIG', 'Eligible'), ('#Q9-TWO-ELIG', 'Eligible')`);
  const auditBefore = Number((await pg.query(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE entity_ref = '#Q9-TWO-ELIG'`)).rows[0].n);
  const r = await run('#Q9-TWO-ELIG', 'QUALIFIED', { eligibilityConfirmed: true });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'AMBIGUOUS_PROSPECT_LINK');
  assert.equal(r.body.matching_prospect_ids.length, 2);
  assert.equal((await cand('#Q9-TWO-ELIG')).qualified_at, null);
  assert.equal((await events('#Q9-TWO-ELIG')).length, 0);
  const auditAfter = Number((await pg.query(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE entity_ref = '#Q9-TWO-ELIG'`)).rows[0].n);
  assert.equal(auditAfter, auditBefore);
});

await test('Q9-05 Two matching prospects with conflicting eligibility: rejected with 409 AMBIGUOUS_PROSPECT_LINK', async () => {
  await seed('#Q9-TWO-CONF', { procedure_status: 'New', registration_completed: true, first_instalment_paid: true });
  await pg.query(`INSERT INTO public.prospects (converted_candidate_ref, eligibility_status) VALUES ('#Q9-TWO-CONF', 'Pending Review'), ('#Q9-TWO-CONF', 'Eligible')`);
  const r = await run('#Q9-TWO-CONF', 'QUALIFIED', { eligibilityConfirmed: true });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'AMBIGUOUS_PROSPECT_LINK');
  assert.equal((await events('#Q9-TWO-CONF')).length, 0);
  assert.equal(Number((await pg.query(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE entity_ref = '#Q9-TWO-CONF'`)).rows[0].n), 0);
});

await test('Q9-06 Same prospect matched by both prospect_id and converted_candidate_ref: deduplicated as one unique prospect', async () => {
  await seed('#Q9-DUAL-SAME', { procedure_status: 'New', registration_completed: true, first_instalment_paid: true });
  const p = await pg.query(`INSERT INTO public.prospects (converted_candidate_ref, eligibility_status) VALUES ('#Q9-DUAL-SAME', 'Eligible') RETURNING id`);
  await pg.query(`UPDATE public.candidats SET prospect_id = $1 WHERE ref = '#Q9-DUAL-SAME'`, [p.rows[0].id]);
  const r = await run('#Q9-DUAL-SAME', 'QUALIFIED', {});
  assert.equal(r.status, 200);
  assert.ok((await cand('#Q9-DUAL-SAME')).qualified_at);
});

console.log(`ALL LIFECYCLE REMEDIATION TESTS PASSED (${passed}/${passed})`);
