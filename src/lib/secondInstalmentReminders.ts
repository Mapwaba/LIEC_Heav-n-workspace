import type { DBClient } from './db';

export type SecondInstalmentReminderType = 'FIRST_REMINDER_DAY_25' | 'SECOND_REMINDER_DAY_45';

export type ReminderDeliveryStatus =
  | 'SCHEDULED'
  | 'SENDING'
  | 'SENT'
  | 'SUPPRESSED_PAID'
  | 'FAILED_RETRYABLE'
  | 'FAILED_PERMANENT';

export interface ReminderScheduleDates {
  validatedAt: Date;
  finalDueAt: Date;
  firstReminderAt: Date;
  secondReminderAt: Date;
}

export interface ReminderEmailSenderInput {
  to: string[];
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
}

export interface ReminderEmailSenderResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

export interface ProcessRemindersDeps {
  withTransaction: <T>(db: DBClient, cb: (tx: DBClient) => Promise<T>) => Promise<T>;
  sendReminderEmail: (input: ReminderEmailSenderInput) => Promise<ReminderEmailSenderResult>;
  now?: () => Date;
  batchLimit?: number;
  leaseDurationMs?: number;
  workerId?: string;
}

export function buildReminderIdempotencyKey(
  studentRef: string,
  reminderType: SecondInstalmentReminderType
): string {
  return `sir:${studentRef.trim()}:${reminderType}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Computes exact UTC calendar-day schedule from first-instalment validation:
 * - Final instalment due date: +30 calendar days
 * - First reminder:            +25 calendar days
 * - Second reminder:           +45 calendar days (+15 days after due date)
 */
export function computeSecondInstalmentSchedule(validatedAt: Date | string): ReminderScheduleDates {
  const base = typeof validatedAt === 'string' ? new Date(validatedAt) : new Date(validatedAt.getTime());
  if (Number.isNaN(base.getTime())) {
    throw new Error('INVALID_VALIDATION_TIMESTAMP');
  }
  return {
    validatedAt: base,
    finalDueAt: new Date(base.getTime() + 30 * DAY_MS),
    firstReminderAt: new Date(base.getTime() + 25 * DAY_MS),
    secondReminderAt: new Date(base.getTime() + 45 * DAY_MS),
  };
}

/**
 * Extracts and validates registered student & parent email addresses without fabricating or substituting.
 */
export function resolveRegisteredRecipients(record: {
  email?: string | null;
  parent_email?: string | null;
}): { recipients: string[]; invalidAddresses: string[] } {
  const raw = [record.email, record.parent_email]
    .map((v) => String(v || '').trim())
    .filter((v) => v.length > 0);

  const seen = new Set<string>();
  const recipients: string[] = [];
  const invalidAddresses: string[] = [];

  for (const addr of raw) {
    const lower = addr.toLowerCase();
    if (!EMAIL_REGEX.test(addr)) {
      invalidAddresses.push(addr);
      continue;
    }
    if (!seen.has(lower)) {
      seen.add(lower);
      recipients.push(addr);
    }
  }
  return { recipients, invalidAddresses };
}

/**
 * Builds the reminder email content (addressed to both registered parent and student).
 */
export function buildSecondInstalmentReminderEmail(params: {
  studentRef: string;
  studentName: string;
  reminderType: SecondInstalmentReminderType;
  finalDueAt: Date | string;
}): { subject: string; html: string; text: string } {
  const dueIso = (typeof params.finalDueAt === 'string' ? new Date(params.finalDueAt) : params.finalDueAt)
    .toISOString()
    .slice(0, 10);
  const isSecond = params.reminderType === 'SECOND_REMINDER_DAY_45';
  const reminderLabel = isSecond
    ? 'Second & Overdue Reminder (15 days past due date)'
    : 'First Reminder (5 days before due date)';

  const subject = isSecond
    ? `[LIEC Heav'n] Overdue Final Instalment Reminder — ${params.studentName} (${params.studentRef})`
    : `[LIEC Heav'n] Upcoming Final Instalment Reminder — ${params.studentName} (${params.studentRef})`;

  const text = [
    `LIEC Heav'n — Second & Final Instalment Payment Reminder`,
    ``,
    `Student: ${params.studentName} (${params.studentRef})`,
    `Reminder: ${reminderLabel}`,
    `Final Instalment Due Date: ${dueIso}`,
    ``,
    isSecond
      ? `Our financial records indicate that the second and final instalment for ${params.studentName} remains unpaid past the ${dueIso} deadline. Please settle the balance promptly and submit your payment proof to LIEC.`
      : `This is a courtesy reminder that the second and final instalment for ${params.studentName} is due on ${dueIso}. Please arrange payment before the deadline and submit your payment proof to LIEC.`,
    ``,
    `If you have already settled this instalment, please disregard this notice once our Finance team validates your payment.`,
    ``,
    `LIEC Consulting — Admissions & Finance Desk`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #092342; line-height: 1.5; max-width: 600px;">
      <h2 style="color: #0f3d4c; margin-bottom: 8px;">LIEC Heav’n — Second &amp; Final Instalment Reminder</h2>
      <p style="margin: 4px 0;"><strong>Student:</strong> ${params.studentName} (${params.studentRef})</p>
      <p style="margin: 4px 0;"><strong>Notice:</strong> ${reminderLabel}</p>
      <p style="margin: 4px 0;"><strong>Final Instalment Due Date:</strong> ${dueIso}</p>
      <p style="margin-top: 16px;">
        ${
          isSecond
            ? `Our financial records indicate that the second and final instalment for <strong>${params.studentName}</strong> remains unpaid past the <strong>${dueIso}</strong> deadline. Please settle the balance promptly and submit your payment proof to LIEC.`
            : `This is a courtesy reminder that the second and final instalment for <strong>${params.studentName}</strong> is due on <strong>${dueIso}</strong>. Please arrange payment before the deadline and submit your payment proof to LIEC.`
        }
      </p>
      <p style="font-size: 12px; color: #64748b; margin-top: 20px;">
        LIEC Consulting — Admissions &amp; Finance Desk
      </p>
    </div>
  `.trim();

  return { subject, html, text };
}

/**
 * Authoritative database check: returns true if the student's 2nd instalment
 * has already been validated in prepa_payments or approved in payment_submissions.
 */
export async function isSecondInstalmentPaid(
  db: DBClient,
  studentRef: string,
  studentName: string
): Promise<boolean> {
  const prepaRes = await db.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n
     FROM public.prepa_payments
     WHERE instalment_number = 2
       AND (status IN ('Validated', 'Settled') OR is_settled_totally = TRUE)
       AND (
         candidate_ref = $1
         OR ($2 <> '' AND LOWER(candidate_name) = LOWER($2))
       )`,
    [studentRef, (studentName || '').trim()]
  );
  if (Number(prepaRes.rows[0]?.n || 0) > 0) return true;

  const hasSub = await db.query<{ exists: boolean }>(
    `SELECT to_regclass('public.payment_submissions') IS NOT NULL AS exists`
  );
  if (hasSub.rows[0]?.exists) {
    const subRes = await db.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n
       FROM public.payment_submissions
       WHERE instalment_number = 2
         AND UPPER(status) = 'APPROVED'
         AND (
           candidate_ref = $1
           OR ($2 <> '' AND LOWER(student_name) = LOWER($2))
         )`,
      [studentRef, (studentName || '').trim()]
    );
    if (Number(subRes.rows[0]?.n || 0) > 0) return true;
  }

  return false;
}

/**
 * Schedules the Day-25 and Day-45 reminders idempotently when first instalment is validated.
 * Uses ON CONFLICT (student_ref, reminder_type) DO NOTHING so repeated validations never duplicate schedules.
 */
export async function scheduleSecondInstalmentReminders(
  db: DBClient,
  input: {
    studentRef: string;
    studentName: string;
    validatedAt: Date | string;
    sourcePaymentRef?: string | null;
  }
): Promise<{ scheduled: number; schedule: ReminderScheduleDates }> {
  const schedule = computeSecondInstalmentSchedule(input.validatedAt);
  const rows: Array<{ type: SecondInstalmentReminderType; scheduledFor: Date }> = [
    { type: 'FIRST_REMINDER_DAY_25', scheduledFor: schedule.firstReminderAt },
    { type: 'SECOND_REMINDER_DAY_45', scheduledFor: schedule.secondReminderAt },
  ];

  let inserted = 0;
  for (const r of rows) {
    const idempotencyKey = buildReminderIdempotencyKey(input.studentRef, r.type);
    const res = await db.query(
      `INSERT INTO public.second_instalment_reminders (
         student_ref, student_name, reminder_type,
         first_instalment_validated_at, final_instalment_due_at, scheduled_for,
         status, idempotency_key, source_payment_ref
       ) VALUES ($1, $2, $3, $4, $5, $6, 'SCHEDULED', $7, $8)
       ON CONFLICT (student_ref, reminder_type) DO NOTHING
       RETURNING id`,
      [
        input.studentRef,
        input.studentName,
        r.type,
        schedule.validatedAt.toISOString(),
        schedule.finalDueAt.toISOString(),
        r.scheduledFor.toISOString(),
        idempotencyKey,
        input.sourcePaymentRef || null,
      ]
    );
    if (res.rows.length > 0) inserted++;
  }

  return { scheduled: inserted, schedule };
}

/**
 * Processes due reminders safely with FOR UPDATE SKIP LOCKED claiming,
 * authoritative 2nd-instalment payment verification, and safe retry state transitions.
 */
export async function processDueSecondInstalmentReminders(
  db: DBClient,
  deps: ProcessRemindersDeps
): Promise<{
  claimed: number;
  recovered: number;
  sent: number;
  suppressed: number;
  failedRetryable: number;
  failedPermanent: number;
}> {
  const now = deps.now ? deps.now() : new Date();
  const nowIso = now.toISOString();
  const limit = deps.batchLimit ?? 25;
  const leaseDurationMs = deps.leaseDurationMs ?? 10 * 60 * 1000;
  const leaseExpiresIso = new Date(now.getTime() + leaseDurationMs).toISOString();
  const workerId = deps.workerId || `worker-${process.pid}`;

  let exhaustedAbandoned = 0;

  // Step 1: Atomically expire exhausted SENDING leases and claim due / recoverable reminders
  // in a single UPDATE ... FOR UPDATE SKIP LOCKED transaction.
  const claimedRows = await deps.withTransaction(db, async (tx) => {
    const exp = await tx.query(
      `UPDATE public.second_instalment_reminders
       SET status = 'FAILED_PERMANENT',
           lease_expires_at = NULL,
           last_error = COALESCE(last_error || ' | ', '') || 'Abandoned in SENDING after reaching max_attempts; manual investigation required',
           updated_at = $1
       WHERE status = 'SENDING'
         AND lease_expires_at <= $1
         AND attempts >= max_attempts
       RETURNING id`,
      [nowIso]
    );
    exhaustedAbandoned = exp.rows.length;

    const upd = await tx.query<any>(
      `UPDATE public.second_instalment_reminders
       SET status = 'SENDING',
           attempts = attempts + 1,
           claimed_at = $1,
           lease_expires_at = $3,
           claimed_by = $4,
           last_attempt_at = $1,
           recovery_count = CASE WHEN status = 'SENDING' THEN recovery_count + 1 ELSE recovery_count END,
           last_error = CASE
             WHEN status = 'SENDING'
             THEN COALESCE(last_error || ' | ', '') || 'Recovered expired SENDING lease'
             ELSE last_error
           END,
           updated_at = $1
       WHERE id IN (
         SELECT id
         FROM public.second_instalment_reminders
         WHERE (
           (status IN ('SCHEDULED', 'FAILED_RETRYABLE') AND scheduled_for <= $1)
           OR (status = 'SENDING' AND lease_expires_at <= $1)
         )
           AND attempts < max_attempts
         ORDER BY scheduled_for ASC, id ASC
         LIMIT $2
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *`,
      [nowIso, limit, leaseExpiresIso, workerId]
    );
    return upd.rows;
  });

  const recovered = claimedRows.filter((r) => Number(r.recovery_count) > 0 && Number(r.attempts) > 1).length;
  let sent = 0;
  let suppressed = 0;
  let failedRetryable = 0;
  let failedPermanent = exhaustedAbandoned;

  // Step 2: Process each claimed reminder independently
  for (const rem of claimedRows) {
    // 2a. Authoritative payment status check before sending
    const paid = await isSecondInstalmentPaid(db, rem.student_ref, rem.student_name);
    if (paid) {
      await db.query(
        `UPDATE public.second_instalment_reminders
         SET status = 'SUPPRESSED_PAID',
             suppressed_at = $1,
             lease_expires_at = NULL,
             last_error = NULL,
             updated_at = $1
         WHERE id = $2`,
        [nowIso, rem.id]
      );
      await db.query(
        `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details)
         VALUES ('System (Reminder Cron)', 'SECOND_INSTALMENT_REMINDER_SUPPRESSED', $1, 'Succès', $2)`,
        [rem.student_ref, `${rem.reminder_type} suppressed: 2nd instalment already validated.`]
      ).catch(() => {});
      suppressed++;
      continue;
    }

    // 2b. Resolve registered student & parent email addresses from candidats
    const candRes = await db.query<{ email?: string | null; parent_email?: string | null; full_name?: string | null }>(
      `SELECT email, parent_email, full_name FROM public.candidats WHERE ref = $1 LIMIT 1`,
      [rem.student_ref]
    );
    const cand = candRes.rows[0] || {};
    const { recipients, invalidAddresses } = resolveRegisteredRecipients(cand);

    if (recipients.length === 0) {
      const errMsg =
        invalidAddresses.length > 0
          ? `No valid recipient email addresses (invalid: ${invalidAddresses.join(', ')})`
          : 'No registered student or parent email address found on candidate record.';
      await db.query(
        `UPDATE public.second_instalment_reminders
         SET status = 'FAILED_PERMANENT',
             lease_expires_at = NULL,
             recipients_json = '[]'::jsonb,
             last_error = $1,
             updated_at = $2
         WHERE id = $3`,
        [errMsg, nowIso, rem.id]
      );
      failedPermanent++;
      continue;
    }

    // 2c. Send single email addressed to both registered parent & student emails
    // Reuses the stable per-reminder idempotency_key so retries/recoveries are deduplicated by Resend.
    const emailContent = buildSecondInstalmentReminderEmail({
      studentRef: rem.student_ref,
      studentName: cand.full_name || rem.student_name,
      reminderType: rem.reminder_type as SecondInstalmentReminderType,
      finalDueAt: rem.final_instalment_due_at,
    });
    const idempotencyKey =
      rem.idempotency_key || buildReminderIdempotencyKey(rem.student_ref, rem.reminder_type as SecondInstalmentReminderType);

    let sendRes: ReminderEmailSenderResult;
    try {
      sendRes = await deps.sendReminderEmail({
        to: recipients,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
        idempotencyKey,
      });
    } catch (err: any) {
      sendRes = { success: false, error: err?.message || 'Email provider threw an error' };
    }

    if (sendRes.success) {
      await db.query(
        `UPDATE public.second_instalment_reminders
         SET status = 'SENT',
             sent_at = $1,
             lease_expires_at = NULL,
             recipients_json = $2::jsonb,
             provider_message_id = $3,
             last_error = $4,
             updated_at = $1
         WHERE id = $5`,
        [
          nowIso,
          JSON.stringify(recipients),
          sendRes.messageId || null,
          invalidAddresses.length > 0 ? `Skipped invalid address(es): ${invalidAddresses.join(', ')}` : null,
          rem.id,
        ]
      );
      await db.query(
        `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details)
         VALUES ('System (Reminder Cron)', 'SECOND_INSTALMENT_REMINDER_SENT', $1, 'Succès', $2)`,
        [rem.student_ref, `${rem.reminder_type} sent to ${recipients.join(', ')}`]
      ).catch(() => {});
      sent++;
    } else {
      const nextStatus: ReminderDeliveryStatus =
        Number(rem.attempts) >= Number(rem.max_attempts) ? 'FAILED_PERMANENT' : 'FAILED_RETRYABLE';
      await db.query(
        `UPDATE public.second_instalment_reminders
         SET status = $1,
             lease_expires_at = NULL,
             recipients_json = $2::jsonb,
             last_error = $3,
             updated_at = $4
         WHERE id = $5`,
        [nextStatus, JSON.stringify(recipients), sendRes.error || 'Email delivery failed', nowIso, rem.id]
      );
      if (nextStatus === 'FAILED_PERMANENT') failedPermanent++;
      else failedRetryable++;
    }
  }

  return {
    claimed: claimedRows.length,
    recovered,
    sent,
    suppressed,
    failedRetryable,
    failedPermanent,
  };
}
