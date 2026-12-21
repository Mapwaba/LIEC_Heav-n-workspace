import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { withTransaction } from '../src/lib/db.ts';
import {
  computeSecondInstalmentSchedule,
  scheduleSecondInstalmentReminders,
  processDueSecondInstalmentReminders,
  resolveRegisteredRecipients,
} from '../src/lib/secondInstalmentReminders.ts';

const pg = new PGlite();

// Base tables + real migration 20261221_second_instalment_reminders.sql
await pg.exec(`
  CREATE TABLE public.candidats (
    id SERIAL PRIMARY KEY,
    ref VARCHAR(64) UNIQUE NOT NULL,
    full_name VARCHAR(160) NOT NULL,
    email VARCHAR(160),
    parent_email VARCHAR(160)
  );
  CREATE TABLE public.prepa_payments (
    id SERIAL PRIMARY KEY,
    payment_ref VARCHAR(64),
    candidate_ref VARCHAR(64),
    candidate_name VARCHAR(160),
    instalment_number INTEGER NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'Pending',
    is_settled_totally BOOLEAN DEFAULT FALSE
  );
  CREATE TABLE public.audit_logs (
    id SERIAL PRIMARY KEY,
    actor VARCHAR(160) NOT NULL,
    action VARCHAR(160) NOT NULL,
    entity_ref VARCHAR(160) NOT NULL,
    outcome VARCHAR(64) NOT NULL DEFAULT 'Succès',
    details TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );
`);

const migrationSql = fs.readFileSync(
  new URL('../migrations/20261221_second_instalment_reminders.sql', import.meta.url),
  'utf8'
);
await pg.exec(migrationSql);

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

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

const VALIDATED_AT = '2026-01-01T10:00:00.000Z';
const DAY_25 = new Date('2026-01-26T10:00:00.000Z');
const DAY_30 = new Date('2026-01-31T10:00:00.000Z');
const DAY_45 = new Date('2026-02-15T10:00:00.000Z');

console.log("Running LIEC Heav'n Second & Final Instalment Automatic Reminders Test Suite...");

await test('1-3. First-instalment validation schedules Day 25 and Day 45 reminders with Day 30 due date', async () => {
  await db.query(
    `INSERT INTO public.candidats (ref, full_name, email, parent_email)
     VALUES ('#REM-01', 'Student One', 'student1@test.local', 'parent1@test.local')`
  );
  const res = await scheduleSecondInstalmentReminders(db, {
    studentRef: '#REM-01',
    studentName: 'Student One',
    validatedAt: VALIDATED_AT,
    sourcePaymentRef: 'PAY-001',
  });
  assert.equal(res.scheduled, 2);
  assert.equal(res.schedule.finalDueAt.toISOString(), DAY_30.toISOString());
  assert.equal(res.schedule.firstReminderAt.toISOString(), DAY_25.toISOString());
  assert.equal(res.schedule.secondReminderAt.toISOString(), DAY_45.toISOString());

  const rows = (
    await db.query(
      `SELECT reminder_type, final_instalment_due_at, scheduled_for, status
       FROM public.second_instalment_reminders WHERE student_ref = '#REM-01' ORDER BY scheduled_for`
    )
  ).rows;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].reminder_type, 'FIRST_REMINDER_DAY_25');
  assert.equal(new Date(rows[0].scheduled_for).toISOString(), DAY_25.toISOString());
  assert.equal(rows[1].reminder_type, 'SECOND_REMINDER_DAY_45');
  assert.equal(new Date(rows[1].scheduled_for).toISOString(), DAY_45.toISOString());
});

await test('4. Both registered recipients (student + parent) receive the same reminder email on Day 25', async () => {
  const sentEmails = [];
  const summary = await processDueSecondInstalmentReminders(db, {
    withTransaction,
    now: () => DAY_25,
    sendReminderEmail: async (payload) => {
      sentEmails.push(payload);
      return { success: true, messageId: 'msg-day25-01' };
    },
  });
  assert.equal(summary.sent, 1);
  assert.equal(sentEmails.length, 1);
  assert.deepEqual(sentEmails[0].to, ['student1@test.local', 'parent1@test.local']);
  assert.ok(sentEmails[0].subject.includes('Student One'));
  assert.ok(sentEmails[0].text.includes('2026-01-31'));
});

await test('5. Payment validated before first reminder suppresses it (SUPPRESSED_PAID, 0 emails)', async () => {
  await db.query(
    `INSERT INTO public.candidats (ref, full_name, email, parent_email)
     VALUES ('#REM-02', 'Student Two', 'student2@test.local', 'parent2@test.local')`
  );
  await scheduleSecondInstalmentReminders(db, {
    studentRef: '#REM-02',
    studentName: 'Student Two',
    validatedAt: VALIDATED_AT,
  });
  await db.query(
    `INSERT INTO public.prepa_payments (payment_ref, candidate_ref, candidate_name, instalment_number, status)
     VALUES ('PAY-002-2', '#REM-02', 'Student Two', 2, 'Validated')`
  );

  const sentEmails = [];
  const summary = await processDueSecondInstalmentReminders(db, {
    withTransaction,
    now: () => DAY_25,
    sendReminderEmail: async (payload) => {
      sentEmails.push(payload);
      return { success: true, messageId: 'should-not-send' };
    },
  });
  assert.equal(summary.suppressed, 1);
  assert.equal(sentEmails.length, 0);
  const row = (
    await db.query(
      `SELECT status, suppressed_at FROM public.second_instalment_reminders
       WHERE student_ref = '#REM-02' AND reminder_type = 'FIRST_REMINDER_DAY_25'`
    )
  ).rows[0];
  assert.equal(row.status, 'SUPPRESSED_PAID');
  assert.ok(row.suppressed_at);
});

await test('6. Payment validated before second reminder suppresses Day 45 reminder', async () => {
  await db.query(
    `INSERT INTO public.prepa_payments (payment_ref, candidate_ref, candidate_name, instalment_number, status)
     VALUES ('PAY-001-2', '#REM-01', 'Student One', 2, 'Validated')`
  );
  const sentEmails = [];
  const summary = await processDueSecondInstalmentReminders(db, {
    withTransaction,
    now: () => DAY_45,
    sendReminderEmail: async (payload) => {
      sentEmails.push(payload);
      return { success: true, messageId: 'should-not-send' };
    },
  });
  assert.equal(sentEmails.length, 0);
  const row = (
    await db.query(
      `SELECT status FROM public.second_instalment_reminders
       WHERE student_ref = '#REM-01' AND reminder_type = 'SECOND_REMINDER_DAY_45'`
    )
  ).rows[0];
  assert.equal(row.status, 'SUPPRESSED_PAID');
});

await test('7. Repeated first-instalment validation does not create duplicate schedules', async () => {
  const dup = await scheduleSecondInstalmentReminders(db, {
    studentRef: '#REM-01',
    studentName: 'Student One',
    validatedAt: VALIDATED_AT,
  });
  assert.equal(dup.scheduled, 0);
  const count = Number(
    (await db.query(`SELECT COUNT(*)::int AS n FROM public.second_instalment_reminders WHERE student_ref = '#REM-01'`)).rows[0].n
  );
  assert.equal(count, 2);
});

await test('8. Failed delivery is marked FAILED_RETRYABLE and retried safely until SENT', async () => {
  await db.query(
    `INSERT INTO public.candidats (ref, full_name, email, parent_email)
     VALUES ('#REM-03', 'Student Three', 'student3@test.local', 'parent3@test.local')`
  );
  await scheduleSecondInstalmentReminders(db, {
    studentRef: '#REM-03',
    studentName: 'Student Three',
    validatedAt: VALIDATED_AT,
  });

  let callCount = 0;
  const firstRun = await processDueSecondInstalmentReminders(db, {
    withTransaction,
    now: () => DAY_25,
    sendReminderEmail: async () => {
      callCount++;
      return { success: false, error: 'SMTP temporary 421 error' };
    },
  });
  assert.equal(firstRun.failedRetryable, 1);

  const afterFail = (
    await db.query(
      `SELECT status, attempts, last_error FROM public.second_instalment_reminders
       WHERE student_ref = '#REM-03' AND reminder_type = 'FIRST_REMINDER_DAY_25'`
    )
  ).rows[0];
  assert.equal(afterFail.status, 'FAILED_RETRYABLE');
  assert.equal(afterFail.attempts, 1);
  assert.ok(afterFail.last_error.includes('421'));

  const retryRun = await processDueSecondInstalmentReminders(db, {
    withTransaction,
    now: () => DAY_25,
    sendReminderEmail: async () => {
      callCount++;
      return { success: true, messageId: 'msg-retry-ok' };
    },
  });
  assert.equal(retryRun.sent, 1);
  assert.equal(callCount, 2);
});

await test('9. Successful delivery is not duplicated by subsequent processing', async () => {
  const sentEmails = [];
  const nextRun = await processDueSecondInstalmentReminders(db, {
    withTransaction,
    now: () => DAY_25,
    sendReminderEmail: async (payload) => {
      sentEmails.push(payload);
      return { success: true, messageId: 'dup' };
    },
  });
  assert.equal(nextRun.claimed, 0);
  assert.equal(sentEmails.length, 0);
});

await test('10. Concurrent processing does not result in duplicate sends', async () => {
  await db.query(
    `INSERT INTO public.candidats (ref, full_name, email, parent_email)
     VALUES ('#REM-04', 'Student Four', 'student4@test.local', 'parent4@test.local')`
  );
  await scheduleSecondInstalmentReminders(db, {
    studentRef: '#REM-04',
    studentName: 'Student Four',
    validatedAt: VALIDATED_AT,
  });

  const sentEmails = [];
  const deps = {
    withTransaction,
    now: () => DAY_25,
    sendReminderEmail: async (payload) => {
      sentEmails.push(payload);
      return { success: true, messageId: 'msg-conc-ok' };
    },
  };
  const [r1, r2] = await Promise.all([
    processDueSecondInstalmentReminders(db, deps),
    processDueSecondInstalmentReminders(db, deps),
  ]);
  assert.equal(r1.sent + r2.sent, 1);
  assert.equal(sentEmails.length, 1);
});

await test('11. Missing or invalid recipient addresses are handled safely and recorded (FAILED_PERMANENT)', async () => {
  await db.query(
    `INSERT INTO public.candidats (ref, full_name, email, parent_email)
     VALUES ('#REM-05', 'Student Five', 'not-an-email', '')`
  );
  await scheduleSecondInstalmentReminders(db, {
    studentRef: '#REM-05',
    studentName: 'Student Five',
    validatedAt: VALIDATED_AT,
  });

  const sentEmails = [];
  const summary = await processDueSecondInstalmentReminders(db, {
    withTransaction,
    now: () => DAY_25,
    sendReminderEmail: async (payload) => {
      sentEmails.push(payload);
      return { success: true, messageId: 'should-not-send' };
    },
  });
  assert.equal(summary.failedPermanent, 1);
  assert.equal(sentEmails.length, 0);
  const row = (
    await db.query(
      `SELECT status, last_error FROM public.second_instalment_reminders
       WHERE student_ref = '#REM-05' AND reminder_type = 'FIRST_REMINDER_DAY_25'`
    )
  ).rows[0];
  assert.equal(row.status, 'FAILED_PERMANENT');
  assert.ok(row.last_error.includes('not-an-email'));
});

console.log(`ALL SECOND INSTALMENT REMINDER TESTS PASSED (${passed}/${passed})`);
