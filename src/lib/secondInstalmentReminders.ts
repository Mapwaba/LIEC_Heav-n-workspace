import type { DBClient } from './db';

export type SecondInstalmentReminderType =
  | 'FIRST_REMINDER_DAY_25'
  | 'SECOND_REMINDER_DAY_45'
  | 'ADVISOR_ESCALATION_DAY_55';

export type ReminderDeliveryStatus =
  | 'SCHEDULED'
  | 'SENDING'
  | 'SENT'
  | 'SUPPRESSED_PAID'
  | 'SUPPRESSED_OVERDUE_SUPERSEDED'
  | 'REQUIRES_ADMIN_REVIEW'
  | 'FAILED_RETRYABLE'
  | 'FAILED_PERMANENT';

export interface ReminderScheduleDates {
  validatedAt: Date;
  finalDueAt: Date;
  firstReminderAt: Date;
  secondReminderAt: Date;
  advisorEscalationAt: Date;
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
 * - First reminder:            +25 calendar days (5 days before due date)
 * - Second reminder:           +45 calendar days (15 days after due date)
 * - Advisor escalation:        +55 calendar days (10 days after second reminder)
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
    advisorEscalationAt: new Date(base.getTime() + 55 * DAY_MS),
  };
}

/**
 * Resolves registered student & parent email addresses according to owner rules:
 * - Valid student + valid parent -> [student, parent] (deduplicated)
 * - Valid student + missing/invalid parent -> [student] (NOT an error)
 * - Missing/invalid student -> blocked (studentEmailValid = false, recipients = [])
 * Never fabricates or substitutes email addresses.
 */
export function resolveRegisteredRecipients(record: {
  email?: string | null;
  parent_email?: string | null;
}): {
  studentEmailValid: boolean;
  recipients: string[];
  invalidStudentEmail: string | null;
  missingParentEmail: boolean;
} {
  const studentRaw = String(record.email || '').trim();
  const parentRaw = String(record.parent_email || '').trim();

  if (!studentRaw || !EMAIL_REGEX.test(studentRaw)) {
    return {
      studentEmailValid: false,
      recipients: [],
      invalidStudentEmail: studentRaw || null,
      missingParentEmail: !parentRaw || !EMAIL_REGEX.test(parentRaw),
    };
  }

  const recipients: string[] = [studentRaw];
  const parentValid = Boolean(parentRaw && EMAIL_REGEX.test(parentRaw));
  if (parentValid && parentRaw.toLowerCase() !== studentRaw.toLowerCase()) {
    recipients.push(parentRaw);
  }

  return {
    studentEmailValid: true,
    recipients,
    invalidStudentEmail: null,
    missingParentEmail: !parentValid,
  };
}

/**
 * Builds the Day-55 Advisor Escalation notification asking the assigned advisor
 * to organise a follow-up call with the parent regarding the outstanding final instalment.
 */
export function buildAdvisorEscalationEmail(params: {
  studentRef: string;
  studentName: string;
  advisorName: string;
  firstValidatedAt: Date | string;
  finalDueAt: Date | string;
  secondReminderAt: Date | string;
  parentFullName?: string | null;
  parentPhone?: string | null;
  parentEmail?: string | null;
}): { subject: string; html: string; text: string } {
  const fmt = (d: Date | string) =>
    (typeof d === 'string' ? new Date(d) : d).toISOString().slice(0, 10);
  const valIso = fmt(params.firstValidatedAt);
  const dueIso = fmt(params.finalDueAt);
  const rem2Iso = fmt(params.secondReminderAt);
  const parentName = (params.parentFullName || '').trim() || 'Not registered';
  const parentPhone = (params.parentPhone || '').trim() || 'Not registered';
  const parentEmail = (params.parentEmail || '').trim() || 'Not registered';

  const subject = `[LIEC Heav'n] Action Required (Day 55 Escalation) — Follow-Up Call for ${params.studentName} (${params.studentRef})`;
  const text = [
    `LIEC Heav'n — Day 55 Final Instalment Advisor Escalation`,
    ``,
    `Assigned Advisor: ${params.advisorName}`,
    `Student: ${params.studentName} (${params.studentRef})`,
    `First Instalment Validated: ${valIso}`,
    `Final Instalment Due Date: ${dueIso}`,
    `Second Reminder Date: ${rem2Iso}`,
    `Payment Status: Second & final instalment remains UNPAID`,
    ``,
    `Required Action:`,
    `No further automated payment reminder emails will be sent to the student or parent. Please contact the parent directly and organise a follow-up call regarding the outstanding final instalment.`,
    ``,
    `Registered Parent Contact Information:`,
    `- Name: ${parentName}`,
    `- Phone: ${parentPhone}`,
    `- Email: ${parentEmail}`,
    ``,
    `LIEC Heav'n — Automated Finance & Advisory Escalation`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #092342; line-height: 1.5; max-width: 600px;">
      <h2 style="color: #b45309; margin-bottom: 8px;">LIEC Heav’n — Day 55 Final Instalment Advisor Escalation</h2>
      <p style="margin: 4px 0;"><strong>Assigned Advisor:</strong> ${params.advisorName}</p>
      <p style="margin: 4px 0;"><strong>Student:</strong> ${params.studentName} (${params.studentRef})</p>
      <p style="margin: 4px 0;"><strong>First Instalment Validated:</strong> ${valIso}</p>
      <p style="margin: 4px 0;"><strong>Final Instalment Due Date:</strong> ${dueIso}</p>
      <p style="margin: 4px 0;"><strong>Second Reminder Date:</strong> ${rem2Iso}</p>
      <p style="margin: 4px 0;"><strong>Outstanding Payment Status:</strong> Second &amp; final instalment remains UNPAID</p>
      <p style="margin-top: 16px;">
        <strong>Required Action:</strong> No further automated payment reminder emails will be sent to the student or parent.
        Please contact the parent directly and organise a follow-up call concerning the outstanding final instalment.
      </p>
      <div style="margin-top: 14px; padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
        <strong>Registered Parent Contact Information</strong><br/>
        Name: ${parentName}<br/>
        Phone: ${parentPhone}<br/>
        Email: ${parentEmail}
      </div>
      <p style="font-size: 12px; color: #64748b; margin-top: 20px;">
        LIEC Heav’n — Automated Finance &amp; Advisory Escalation
      </p>
    </div>
  `.trim();

  return { subject, html, text };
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
    { type: 'ADVISOR_ESCALATION_DAY_55', scheduledFor: schedule.advisorEscalationAt },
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
  adminReviewRequired: number;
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
  let adminReviewRequired = 0;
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

    const candRes = await db.query<{
      email?: string | null;
      parent_email?: string | null;
      parent_full_name?: string | null;
      parent_phone?: string | null;
      adviser?: string | null;
      full_name?: string | null;
    }>(
      `SELECT email, parent_email, parent_full_name, parent_phone, adviser, full_name
       FROM public.candidats WHERE ref = $1 LIMIT 1`,
      [rem.student_ref]
    );
    const cand = candRes.rows[0] || {};
    const idempotencyKey =
      rem.idempotency_key || buildReminderIdempotencyKey(rem.student_ref, rem.reminder_type as SecondInstalmentReminderType);

    // 2b. Day-55 Advisor Escalation (never sends a student/parent payment email)
    if (rem.reminder_type === 'ADVISOR_ESCALATION_DAY_55') {
      const advisorName = String(cand.adviser || '').trim();
      let advisorEmail: string | null = null;
      if (advisorName) {
        if (EMAIL_REGEX.test(advisorName)) {
          advisorEmail = advisorName;
        } else {
          const hasUsers = await db.query<{ exists: boolean }>(
            `SELECT to_regclass('public.users') IS NOT NULL AS exists`
          );
          if (hasUsers.rows[0]?.exists) {
            const uRes = await db.query<{ email: string | null }>(
              `SELECT email FROM public.users
               WHERE (LOWER(name) = LOWER($1) OR LOWER(email) = LOWER($1))
               LIMIT 1`,
              [advisorName]
            );
            const foundEmail = String(uRes.rows[0]?.email || '').trim();
            if (EMAIL_REGEX.test(foundEmail)) advisorEmail = foundEmail;
          }
        }
      }

      if (!advisorName || !advisorEmail) {
        const errMsg = advisorName
          ? `Assigned advisor "${advisorName}" has no resolvable email; administrative review required.`
          : 'No assigned advisor found on student record; administrative review required.';
        await db.query(
          `UPDATE public.second_instalment_reminders
           SET status = 'REQUIRES_ADMIN_REVIEW',
               lease_expires_at = NULL,
               recipients_json = '[]'::jsonb,
               last_error = $1,
               updated_at = $2
           WHERE id = $3`,
          [errMsg, nowIso, rem.id]
        );
        await db.query(
          `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details)
           VALUES ('System (Reminder Cron)', 'SECOND_INSTALMENT_ESCALATION_ADMIN_REVIEW', $1, 'Revue Requise', $2)`,
          [rem.student_ref, errMsg]
        ).catch(() => {});
        adminReviewRequired++;
        continue;
      }

      const secondReminderDate = new Date(new Date(rem.first_instalment_validated_at).getTime() + 45 * DAY_MS);
      const escEmail = buildAdvisorEscalationEmail({
        studentRef: rem.student_ref,
        studentName: cand.full_name || rem.student_name,
        advisorName,
        firstValidatedAt: rem.first_instalment_validated_at,
        finalDueAt: rem.final_instalment_due_at,
        secondReminderAt: secondReminderDate,
        parentFullName: cand.parent_full_name,
        parentPhone: cand.parent_phone,
        parentEmail: cand.parent_email,
      });

      let escRes: ReminderEmailSenderResult;
      try {
        escRes = await deps.sendReminderEmail({
          to: [advisorEmail],
          subject: escEmail.subject,
          html: escEmail.html,
          text: escEmail.text,
          idempotencyKey,
        });
      } catch (err: any) {
        escRes = { success: false, error: err?.message || 'Advisor escalation delivery failed' };
      }

      if (escRes.success) {
        await db.query(
          `UPDATE public.second_instalment_reminders
           SET status = 'SENT',
               sent_at = $1,
               lease_expires_at = NULL,
               recipients_json = $2::jsonb,
               provider_message_id = $3,
               last_error = NULL,
               updated_at = $1
           WHERE id = $4`,
          [nowIso, JSON.stringify([advisorEmail]), escRes.messageId || null, rem.id]
        );
        await db.query(
          `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details)
           VALUES ('System (Reminder Cron)', 'SECOND_INSTALMENT_ADVISOR_ESCALATED', $1, 'Succès', $2)`,
          [rem.student_ref, `Day-55 escalation sent to advisor ${advisorName} (${advisorEmail}).`]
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
          [nextStatus, JSON.stringify([advisorEmail]), escRes.error || 'Advisor escalation failed', nowIso, rem.id]
        );
        if (nextStatus === 'FAILED_PERMANENT') failedPermanent++;
        else failedRetryable++;
      }
      continue;
    }

    // 2c. Day-25 / Day-45 Student & Parent Email Reminders
    const { studentEmailValid, recipients, invalidStudentEmail } = resolveRegisteredRecipients(cand);

    if (!studentEmailValid || recipients.length === 0) {
      const errMsg = invalidStudentEmail
        ? `Invalid registered student email address (${invalidStudentEmail}); reminder not sent.`
        : 'Missing registered student email address; reminder not sent.';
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

    const emailContent = buildSecondInstalmentReminderEmail({
      studentRef: rem.student_ref,
      studentName: cand.full_name || rem.student_name,
      reminderType: rem.reminder_type as SecondInstalmentReminderType,
      finalDueAt: rem.final_instalment_due_at,
    });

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
             last_error = NULL,
             updated_at = $1
         WHERE id = $4`,
        [nowIso, JSON.stringify(recipients), sendRes.messageId || null, rem.id]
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
    adminReviewRequired,
    failedRetryable,
    failedPermanent,
  };
}
