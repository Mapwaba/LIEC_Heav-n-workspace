import type { DBClient } from './db';

export type SecondInstalmentReminderType =
  | 'FIRST_REMINDER_DAY_25'
  | 'SECOND_REMINDER_DAY_45'
  | 'ADVISOR_ESCALATION_DAY_55';

export type ReminderLanguage = 'fr' | 'en';

export const LIEC_SIGNATURE_IMAGE_URL =
  'https://workspace.liecconsulting.com/email/liec-admissions-finance-signature.jpg';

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

const FRANCOPHONE_TOKENS = [
  'rdc', 'drc', 'congo', 'kinshasa', 'lubumbashi', 'goma', 'bukavu', 'matadi', 'kisangani',
  'brazzaville', 'pointe-noire', 'gabon', 'libreville', 'senegal', 'sénégal', 'dakar',
  'cote d\'ivoire', 'côte d\'ivoire', 'ivory coast', 'abidjan', 'benin', 'bénin', 'cotonou',
  'togo', 'lome', 'lomé', 'mali', 'bamako', 'burkina', 'ouagadougou', 'niger', 'niamey',
  'guinea', 'guinée', 'guinee', 'conakry', 'chad', 'tchad', 'n\'djamena',
  'central african', 'centrafrique', 'bangui', 'france', 'lyon', 'paris',
  'madagascar', 'antananarivo', 'burundi', 'bujumbura', 'djibouti', 'comoros', 'comores',
  'haiti', 'haïti', 'mauritania', 'mauritanie', 'tunisia', 'tunisie', 'morocco', 'maroc', 'algeria', 'algérie',
];

const ANGLOPHONE_TOKENS = [
  'nigeria', 'lagos', 'abuja', 'ghana', 'accra', 'kenya', 'nairobi', 'uganda', 'kampala',
  'south africa', 'johannesburg', 'cape town', 'pretoria', 'zimbabwe', 'harare',
  'zambia', 'lusaka', 'tanzania', 'dar es salaam', 'botswana', 'gaborone',
  'namibia', 'windhoek', 'liberia', 'monrovia', 'sierra leone', 'freetown',
  'gambia', 'banjul', 'malawi', 'lilongwe', 'united kingdom', 'uk', 'london',
  'united states', 'usa', 'australia', 'new zealand', 'ireland',
];

const MULTILINGUAL_OR_AMBIGUOUS_TOKENS = [
  'cameroon', 'cameroun', 'yaounde', 'yaoundé', 'douala',
  'canada', 'belgium', 'belgique', 'switzerland', 'suisse', 'rwanda', 'kigali',
  'mauritius', 'maurice', 'seychelles',
];

function matchesToken(norm: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-zà-ÿ])${escaped}($|[^a-zà-ÿ])`, 'i').test(norm);
}

/**
 * Resolves reminder email language strictly from the student's registered country/town.
 * Returns 'fr', 'en', or null when missing, multilingual, or unrecognised (never guesses).
 */
export function resolveReminderLanguage(countryOrTown: string | null | undefined): ReminderLanguage | null {
  const norm = String(countryOrTown || '').trim().toLowerCase();
  if (!norm) return null;
  if (MULTILINGUAL_OR_AMBIGUOUS_TOKENS.some((t) => matchesToken(norm, t))) return null;
  if (FRANCOPHONE_TOKENS.some((t) => matchesToken(norm, t))) return 'fr';
  if (ANGLOPHONE_TOKENS.some((t) => matchesToken(norm, t))) return 'en';
  return null;
}

const OFFICIAL_FOOTER_TEXT = [
  `LIEC - Lyon International Education Consulting`,
  `Bld du 30 Juin, arrêt Sabena / Réf Centre Elite, C/ Gombe,`,
  `Bâtiment AIHOM meubles de maison, 4e niveau ; V/ Kinshasa`,
  `VAT number: FR39131632598`,
  `SIREN: 131632598`,
  `SIRET: 13163259800010`,
  `contacts@liecconsulting.com • liecconsulting.com`,
  `Tel / WhatsApp: +243 803 615 543 • France: +33 7 69 86 09 13`,
].join('\n');

const OFFICIAL_FOOTER_HTML = `
  <div style="margin-top: 24px;">
    <img
      src="${LIEC_SIGNATURE_IMAGE_URL}"
      alt="LIEC Admissions &amp; Finance Desk"
      width="560"
      style="width: 100%; max-width: 560px; height: auto; display: block; border: 0; border-radius: 6px;"
    />
  </div>
  <div style="margin-top: 14px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-size: 11px; line-height: 1.55; color: #475569;">
    <strong style="color: #092342;">LIEC - Lyon International Education Consulting</strong><br/>
    Bld du 30 Juin, arrêt Sabena / Réf Centre Elite, C/ Gombe,<br/>
    Bâtiment AIHOM meubles de maison, 4e niveau ; V/ Kinshasa<br/>
    VAT number: FR39131632598 &nbsp;|&nbsp; SIREN: 131632598 &nbsp;|&nbsp; SIRET: 13163259800010<br/>
    <a href="mailto:contacts@liecconsulting.com" style="color: #0f3d4c; text-decoration: none;">contacts@liecconsulting.com</a> &bull;
    <a href="https://liecconsulting.com" style="color: #0f3d4c; text-decoration: none;">liecconsulting.com</a><br/>
    Tel / WhatsApp: +243 803 615 543 &bull; France: +33 7 69 86 09 13
  </div>
`.trim();

/**
 * Builds the localised Day-25 / Day-45 reminder email content (French or English)
 * with the official LIEC signature card and selectable company footer.
 */
export function buildSecondInstalmentReminderEmail(params: {
  studentRef: string;
  studentName: string;
  reminderType: SecondInstalmentReminderType;
  finalDueAt: Date | string;
  language?: ReminderLanguage;
}): { subject: string; html: string; text: string } {
  const dueIso = (typeof params.finalDueAt === 'string' ? new Date(params.finalDueAt) : params.finalDueAt)
    .toISOString()
    .slice(0, 10);
  const isSecond = params.reminderType === 'SECOND_REMINDER_DAY_45';
  const lang: ReminderLanguage = params.language || 'en';

  if (lang === 'fr') {
    const reminderLabel = isSecond
      ? 'Second rappel — Échéance dépassée (15 jours après la date limite)'
      : 'Premier rappel (5 jours avant la date limite)';
    const subject = isSecond
      ? `[LIEC Heav'n] Rappel urgent : Deuxième et dernier versement en retard — ${params.studentName} (${params.studentRef})`
      : `[LIEC Heav'n] Rappel : Échéance du deuxième et dernier versement — ${params.studentName} (${params.studentRef})`;
    const bodyLead = isSecond
      ? `Selon nos registres financiers, le deuxième et dernier versement pour ${params.studentName} demeure impayé après la date limite du ${dueIso}. Nous vous prions de bien vouloir régulariser le solde dans les plus brefs délais et de transmettre votre preuve de paiement à LIEC.`
      : `Nous vous rappelons que l’échéance du deuxième et dernier versement pour ${params.studentName} est fixée au ${dueIso}. Merci d’effectuer le règlement avant cette date limite et de transmettre votre preuve de paiement à LIEC.`;
    const disregard = `Si vous avez déjà effectué ce règlement, veuillez ne pas tenir compte de ce message dès validation par notre service Finance.`;

    const text = [
      `LIEC Heav'n — Rappel du deuxième et dernier versement`,
      ``,
      `Étudiant(e) : ${params.studentName} (${params.studentRef})`,
      `Objet du rappel : ${reminderLabel}`,
      `Date limite du dernier versement : ${dueIso}`,
      ``,
      bodyLead,
      ``,
      disregard,
      ``,
      `---`,
      OFFICIAL_FOOTER_TEXT,
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; color: #092342; line-height: 1.55; max-width: 600px;">
        <h2 style="color: #0f3d4c; margin-bottom: 8px;">LIEC Heav’n — Rappel du deuxième et dernier versement</h2>
        <p style="margin: 4px 0;"><strong>Étudiant(e) :</strong> ${params.studentName} (${params.studentRef})</p>
        <p style="margin: 4px 0;"><strong>Avis :</strong> ${reminderLabel}</p>
        <p style="margin: 4px 0;"><strong>Date limite du dernier versement :</strong> ${dueIso}</p>
        <p style="margin-top: 16px;">${bodyLead}</p>
        <p style="margin-top: 12px; font-size: 13px; color: #475569;">${disregard}</p>
        ${OFFICIAL_FOOTER_HTML}
      </div>
    `.trim();

    return { subject, html, text };
  }

  const reminderLabel = isSecond
    ? 'Second & Overdue Reminder (15 days past due date)'
    : 'First Reminder (5 days before due date)';

  const subject = isSecond
    ? `[LIEC Heav'n] Overdue Final Instalment Reminder — ${params.studentName} (${params.studentRef})`
    : `[LIEC Heav'n] Upcoming Final Instalment Reminder — ${params.studentName} (${params.studentRef})`;

  const bodyLead = isSecond
    ? `Our financial records indicate that the second and final instalment for ${params.studentName} remains unpaid past the ${dueIso} deadline. Please settle the balance promptly and submit your payment proof to LIEC.`
    : `This is a courtesy reminder that the second and final instalment for ${params.studentName} is due on ${dueIso}. Please arrange payment before the deadline and submit your payment proof to LIEC.`;
  const disregard = `If you have already settled this instalment, please disregard this notice once our Finance team validates your payment.`;

  const text = [
    `LIEC Heav'n — Second & Final Instalment Payment Reminder`,
    ``,
    `Student: ${params.studentName} (${params.studentRef})`,
    `Reminder: ${reminderLabel}`,
    `Final Instalment Due Date: ${dueIso}`,
    ``,
    bodyLead,
    ``,
    disregard,
    ``,
    `---`,
    OFFICIAL_FOOTER_TEXT,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #092342; line-height: 1.55; max-width: 600px;">
      <h2 style="color: #0f3d4c; margin-bottom: 8px;">LIEC Heav’n — Second &amp; Final Instalment Reminder</h2>
      <p style="margin: 4px 0;"><strong>Student:</strong> ${params.studentName} (${params.studentRef})</p>
      <p style="margin: 4px 0;"><strong>Notice:</strong> ${reminderLabel}</p>
      <p style="margin: 4px 0;"><strong>Final Instalment Due Date:</strong> ${dueIso}</p>
      <p style="margin-top: 16px;">${bodyLead}</p>
      <p style="margin-top: 12px; font-size: 13px; color: #475569;">${disregard}</p>
      ${OFFICIAL_FOOTER_HTML}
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

export type ReminderActivityType =
  | 'SECOND_INSTALMENT_FIRST_REMINDER_SENT'
  | 'SECOND_INSTALMENT_FINAL_REMINDER_SENT'
  | 'SECOND_INSTALMENT_ADVISOR_ESCALATION_SENT';

export interface ReminderActivityEntry {
  timestamp: string;
  author: string;
  activity_type: ReminderActivityType;
  details: string;
  reminder_id: number;
  idempotency_key: string;
  stage: 'Day 25' | 'Day 45' | 'Day 55';
  recipients: string[];
  language?: 'French' | 'English';
  subject?: string;
  delivery_status: 'Sent';
  source: string;
  is_internal_escalation?: boolean;
  assigned_advisor?: string;
}

/**
 * Atomically appends a deduplicated Activity entry to candidats.history_json
 * inside the caller's transaction (locked via SELECT ... FOR UPDATE).
 * Preserves all existing history entries and never duplicates by reminder_id or idempotency_key.
 */
async function appendReminderActivity(
  tx: DBClient,
  studentRef: string,
  entry: ReminderActivityEntry
): Promise<boolean> {
  const res = await tx.query<{ history_json?: string | null }>(
    `SELECT history_json FROM public.candidats WHERE ref = $1 FOR UPDATE`,
    [studentRef]
  );
  if (res.rows.length === 0) return false;

  let history: any[] = [];
  try {
    const parsed = JSON.parse(res.rows[0].history_json || '[]');
    if (Array.isArray(parsed)) history = parsed;
  } catch {
    history = [];
  }

  const alreadyRecorded = history.some(
    (h) =>
      h &&
      ((entry.reminder_id && h.reminder_id === entry.reminder_id) ||
        (entry.idempotency_key && h.idempotency_key === entry.idempotency_key))
  );
  if (alreadyRecorded) return false;

  history.unshift(entry);
  await tx.query(
    `UPDATE public.candidats SET history_json = $1 WHERE ref = $2`,
    [JSON.stringify(history), studentRef]
  );
  return true;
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
      country?: string | null;
    }>(
      `SELECT email, parent_email, parent_full_name, parent_phone, adviser, full_name, country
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
        const activityTimestamp = nowIso.replace('T', ' ').substring(0, 19);
        const activityEntry: ReminderActivityEntry = {
          timestamp: activityTimestamp,
          author: "LIEC Heav'n automatic reminder service",
          activity_type: 'SECOND_INSTALMENT_ADVISOR_ESCALATION_SENT',
          details: `Advisor escalation initiated (Day 55 — internal notification, no student/parent email sent) | Assigned advisor: ${advisorName} (${advisorEmail}) | Reason: Second instalment remains unpaid after the final reminder | Status: Sent`,
          reminder_id: Number(rem.id),
          idempotency_key: idempotencyKey,
          stage: 'Day 55',
          recipients: [advisorEmail],
          subject: escEmail.subject,
          delivery_status: 'Sent',
          source: "LIEC Heav'n automatic reminder service",
          is_internal_escalation: true,
          assigned_advisor: advisorName,
        };
        await deps.withTransaction(db, async (tx) => {
          await tx.query(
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
          await appendReminderActivity(tx, rem.student_ref, activityEntry);
          await tx.query(
            `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details)
             VALUES ('System (Reminder Cron)', 'SECOND_INSTALMENT_ADVISOR_ESCALATED', $1, 'Succès', $2)`,
            [rem.student_ref, `Day-55 escalation sent to advisor ${advisorName} (${advisorEmail}).`]
          );
        });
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
    const reminderLang = resolveReminderLanguage(cand.country);
    if (!reminderLang) {
      const errMsg = cand.country
        ? `Cannot reliably determine reminder language for registered country/town "${cand.country}"; administrative review required.`
        : 'Missing student country/town for reminder language localisation; administrative review required.';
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
         VALUES ('System (Reminder Cron)', 'SECOND_INSTALMENT_REMINDER_ADMIN_REVIEW', $1, 'Revue Requise', $2)`,
        [rem.student_ref, errMsg]
      ).catch(() => {});
      adminReviewRequired++;
      continue;
    }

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
      language: reminderLang,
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
      const isSecond = rem.reminder_type === 'SECOND_REMINDER_DAY_45';
      const activityType: ReminderActivityType = isSecond
        ? 'SECOND_INSTALMENT_FINAL_REMINDER_SENT'
        : 'SECOND_INSTALMENT_FIRST_REMINDER_SENT';
      const title = isSecond ? 'Final reminder sent' : 'First reminder sent';
      const stage = isSecond ? 'Day 45' : 'Day 25';
      const langLabel = reminderLang === 'fr' ? 'French' : 'English';
      const activityTimestamp = nowIso.replace('T', ' ').substring(0, 19);
      const activityEntry: ReminderActivityEntry = {
        timestamp: activityTimestamp,
        author: "LIEC Heav'n automatic reminder service",
        activity_type: activityType,
        details: `${title} (${stage}) | Recipients: ${recipients.join(', ')} | Language: ${langLabel} | Subject: ${emailContent.subject} | Delivery status: Sent | Source: LIEC Heav'n automatic reminder service`,
        reminder_id: Number(rem.id),
        idempotency_key: idempotencyKey,
        stage,
        recipients,
        language: langLabel,
        subject: emailContent.subject,
        delivery_status: 'Sent',
        source: "LIEC Heav'n automatic reminder service",
        is_internal_escalation: false,
      };
      await deps.withTransaction(db, async (tx) => {
        await tx.query(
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
        await appendReminderActivity(tx, rem.student_ref, activityEntry);
        await tx.query(
          `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details)
           VALUES ('System (Reminder Cron)', 'SECOND_INSTALMENT_REMINDER_SENT', $1, 'Succès', $2)`,
          [rem.student_ref, `${rem.reminder_type} sent to ${recipients.join(', ')}`]
        );
      });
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
