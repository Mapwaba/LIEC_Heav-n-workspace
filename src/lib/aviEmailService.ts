import type { DBClient } from './db';

export type AviPartnerId = 'yimmiline' | 'trustavi';
export type AviNotificationRole = 'partner' | 'liec_admin';

export const LIEC_ADMIN_EMAIL = 'bmapwabantoro@liecconsulting.com';

const PROTECTED_PROD_EMAILS = new Set([
  'noutatiemgyouri@yahoo.fr',
  'contact@trust-avi.com',
  'trustavi@yahoo.com',
  'bmapwabantoro@liecconsulting.com',
]);

export const AVI_PARTNER_ROUTING: Record<
  AviPartnerId,
  { partnerName: string; email: string; fallbackEmail?: string; salutation: string }
> = {
  yimmiline: {
    partnerName: 'YIMMILINE',
    email: 'noutatiemgyouri@yahoo.fr',
    salutation: 'Dear Sir Youri NOUTATI GUIAFAING,',
  },
  trustavi: {
    partnerName: 'TrustAVI SAS',
    email: 'contact@trust-avi.com',
    fallbackEmail: 'trustavi@yahoo.com',
    salutation: 'Dear Sir Serge Benoit BEFOLO NKILI,',
  },
};

export interface AviEmailPayload {
  ref: string;
  submittedAt: string;
  partner_id: AviPartnerId;
  offer_key: string;
  offer_name: string;
  offer_version: string;
  status: string;
  responsible_staff: string;
  // Parent / Guarantor
  parent_name: string;
  phone: string;
  email: string;
  country: string;
  town: string;
  nationality: string;
  occupation: string;
  physical_address: string;
  other_guarantor: boolean;
  guarantor_details: string;
  // Student
  student_name: string;
  student_program: string;
  expected_start: string;
  student_id_doc: string;
  // Documents
  files_count: number;
  supporting_docs: string;
  // Financial (partner-safe)
  principal_eur: number;
  principal_usd: number;
  principal_xaf: number;
  usd_eur_rate: number;
  usd_xaf_rate: number;
  interest_rate: number;
  duration_months: number;
  total_interest_eur: number;
  // Internal LIEC commercial figures (STRICTLY LIEC ADMIN ONLY - NEVER IN PARTNER EMAILS)
  liec_commission_eur?: number | null;
  net_partner_eur?: number | null;
  // TrustAVI specific
  deposit_reference?: string | null;
  deposit_payment_date?: string | null;
  trustavi_checklist?: Array<{ id?: string; label?: string; title?: string; status?: string }> | null;
}

export interface AviNotificationOutcome {
  notification_key: string;
  role: AviNotificationRole;
  intended_recipient: string;
  actual_recipient: string | null;
  status: 'sent' | 'failed' | 'uncertain' | 'blocked_preview' | 'duplicate_skipped';
  definitive_failure?: boolean;
  resend_message_id: string | null;
  error: string | null;
}

let aviOutboxEnsured = false;

export async function ensureAviEmailOutboxSchema(db: DBClient): Promise<void> {
  if (aviOutboxEnsured) return;
  await db
    .query(
      `CREATE TABLE IF NOT EXISTS avi_email_outbox (
        id SERIAL PRIMARY KEY,
        notification_key VARCHAR(160) UNIQUE NOT NULL,
        avi_ref VARCHAR(64) NOT NULL,
        partner_id VARCHAR(32) NOT NULL,
        notification_role VARCHAR(32) NOT NULL,
        intended_recipient VARCHAR(255) NOT NULL,
        actual_recipient VARCHAR(255),
        subject VARCHAR(255) NOT NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        resend_message_id VARCHAR(128),
        last_error TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        sent_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )`
    )
    .catch(() => {});
  aviOutboxEnsured = true;
}

function valOrNotProvided(v: string | number | null | undefined): string {
  if (v === null || v === undefined || String(v).trim() === '') return 'Not provided';
  return String(v).trim();
}

function fmtNum(n: number | null | undefined, decimals = 2): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return 'Not provided';
  return Number(n).toFixed(decimals);
}

/**
 * Builds the partner-facing email (strictly excludes LIEC internal commissions/margins).
 * Never attaches raw identity documents.
 */
export function buildPartnerAviEmail(payload: AviEmailPayload): {
  to: string;
  replyTo: string;
  subject: string;
  text: string;
  html: string;
} {
  const routing = AVI_PARTNER_ROUTING[payload.partner_id];
  const isTrustAvi = payload.partner_id === 'trustavi';
  const subject = `[LIEC AVI] New ${routing.partnerName} AVI Application — ${payload.ref} (${payload.student_name})`;

  const checklistLines =
    isTrustAvi && Array.isArray(payload.trustavi_checklist) && payload.trustavi_checklist.length > 0
      ? payload.trustavi_checklist
          .map((item, i) => `  ${i + 1}. ${item.label || item.title || item.id || 'Item'} — ${item.status || 'Pending'}`)
          .join('\n')
      : null;

  const text = [
    routing.salutation,
    '',
    `Please find below the complete details of a new ${routing.partnerName} AVI application registered through LIEC Heav'n.`,
    '',
    '1. APPLICATION SUMMARY',
    `- AVI Reference: ${payload.ref}`,
    `- Submission Date (UTC): ${payload.submittedAt}`,
    `- Partner: ${routing.partnerName}`,
    `- Commercial Offer: ${payload.offer_name} (${payload.offer_key}, ${payload.offer_version})`,
    `- Status: ${payload.status}`,
    `- Responsible LIEC Staff: ${valOrNotProvided(payload.responsible_staff)}`,
    '',
    '2. STUDENT & ACADEMIC INFORMATION (SUBMITTED)',
    `- Student Full Name: ${valOrNotProvided(payload.student_name)}`,
    `- Academic Programme: ${valOrNotProvided(payload.student_program)}`,
    `- Expected Start: ${valOrNotProvided(payload.expected_start)}`,
    `- Identity Document / Passport Ref: ${valOrNotProvided(payload.student_id_doc)}`,
    '',
    '3. PARENT / GUARANTOR INFORMATION (SUBMITTED)',
    `- Parent / Guarantor Name: ${valOrNotProvided(payload.parent_name)}`,
    `- Phone: ${valOrNotProvided(payload.phone)}`,
    `- Email: ${valOrNotProvided(payload.email)}`,
    `- Country / Town: ${valOrNotProvided(payload.country)} / ${valOrNotProvided(payload.town)}`,
    `- Nationality: ${valOrNotProvided(payload.nationality)}`,
    `- Occupation: ${valOrNotProvided(payload.occupation)}`,
    `- Physical Address: ${valOrNotProvided(payload.physical_address)}`,
    `- Guarantor Details: ${valOrNotProvided(payload.guarantor_details)}`,
    '',
    '4. FINANCIAL BREAKDOWN (SUBMITTED & CALCULATED)',
    `- Principal EUR (Submitted): €${fmtNum(payload.principal_eur)}`,
    `- Principal USD (Calculated): $${fmtNum(payload.principal_usd)} (Rate USD/EUR: ${payload.usd_eur_rate})`,
    `- Principal XAF (Calculated): ${fmtNum(payload.principal_xaf, 0)} XAF (Rate USD/XAF: ${payload.usd_xaf_rate})`,
    `- Duration: ${payload.duration_months} months`,
    ...(!isTrustAvi
      ? [
          `- Interest Rate: ${payload.interest_rate}%`,
          `- Total Interest EUR (Calculated): €${fmtNum(payload.total_interest_eur)}`,
        ]
      : [
          `- Deposit Reference: ${valOrNotProvided(payload.deposit_reference)}`,
          `- Deposit Payment Date: ${valOrNotProvided(payload.deposit_payment_date)}`,
          ...(payload.net_partner_eur != null
            ? [`- Net Payable to TrustAVI EUR (Calculated): €${fmtNum(payload.net_partner_eur)}`]
            : []),
        ]),
    '',
    '5. SUPPORTING DOCUMENTS INVENTORY (NO RAW ID ATTACHED)',
    `- Files Count: ${payload.files_count}`,
    `- Supporting Documents: ${valOrNotProvided(payload.supporting_docs)}`,
    ...(checklistLines ? ['', '6. TRUSTAVI COMPLIANCE CHECKLIST', checklistLines] : []),
    '',
    'Note: For data protection compliance, raw identity documents and bank statements are not attached to ordinary email.',
    '',
    'Kind regards,',
    'LIEC Consulting — Admissions & AVI Operations',
    `Reply-To: ${LIEC_ADMIN_EMAIL}`,
  ].join('\n');

  const html = `<div style="font-family:Arial,sans-serif;color:#092342;line-height:1.5;max-width:680px;">
    <h2 style="color:#092342;border-bottom:2px solid #0c685a;padding-bottom:8px;">LIEC Consulting — ${routing.partnerName} AVI Submission (${payload.ref})</h2>
    <p><strong>${routing.salutation}</strong></p>
    <pre style="white-space:pre-wrap;font-family:Arial,sans-serif;font-size:13px;background:#f8fbff;padding:14px;border-radius:8px;border:1px solid #e2ecf5;">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>
  </div>`;

  return { to: routing.email, replyTo: LIEC_ADMIN_EMAIL, subject, text, html };
}

/**
 * Builds the LIEC administrative copy (preserves complete financials including LIEC internal commission).
 */
export function buildLiecAdminAviEmail(payload: AviEmailPayload): {
  to: string;
  replyTo: string;
  subject: string;
  text: string;
  html: string;
} {
  const partnerMail = buildPartnerAviEmail(payload);
  const routing = AVI_PARTNER_ROUTING[payload.partner_id];
  const subject = `[LIEC ADMIN COPY] ${partnerMail.subject}`;

  const internalSection = [
    '',
    '--- LIEC INTERNAL ADMINISTRATIVE & COMMERCIAL SUMMARY ---',
    `- Intended Partner Recipient: ${routing.partnerName} <${routing.email}>`,
    `- LIEC Internal Commission / Fee (EUR): ${payload.liec_commission_eur != null ? `€${fmtNum(payload.liec_commission_eur)}` : 'Not provided'}`,
    `- Net Partner Settlement / Interest (EUR): ${payload.net_partner_eur != null ? `€${fmtNum(payload.net_partner_eur)}` : 'Not provided'}`,
    '---------------------------------------------------------',
  ].join('\n');

  const text = `${partnerMail.text}\n${internalSection}`;
  const html = `<div style="font-family:Arial,sans-serif;color:#092342;line-height:1.5;max-width:680px;">
    <h2 style="color:#092342;border-bottom:2px solid #0c685a;padding-bottom:8px;">[LIEC ADMIN COPY] ${routing.partnerName} AVI — ${payload.ref}</h2>
    <pre style="white-space:pre-wrap;font-family:Arial,sans-serif;font-size:13px;background:#f8fbff;padding:14px;border-radius:8px;border:1px solid #e2ecf5;">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>
  </div>`;

  return { to: LIEC_ADMIN_EMAIL, replyTo: LIEC_ADMIN_EMAIL, subject, text, html };
}

/**
 * Resolves the safe delivery recipient.
 * In non-Production (Preview/Dev), FAILS CLOSED if AVI_PREVIEW_TEST_EMAIL is missing or points to a real address.
 */
export function resolveSafeAviRecipient(intendedRecipient: string): {
  allowed: boolean;
  actualRecipient: string | null;
  reason: string | null;
} {
  const isProduction = process.env.VERCEL_ENV === 'production';
  if (isProduction) {
    return { allowed: true, actualRecipient: intendedRecipient, reason: null };
  }

  const previewTestEmail = process.env.AVI_PREVIEW_TEST_EMAIL?.trim().toLowerCase();
  if (!previewTestEmail || !previewTestEmail.includes('@')) {
    return {
      allowed: false,
      actualRecipient: null,
      reason: 'Preview safety: AVI_PREVIEW_TEST_EMAIL not configured (fail-closed).',
    };
  }
  if (PROTECTED_PROD_EMAILS.has(previewTestEmail)) {
    return {
      allowed: false,
      actualRecipient: null,
      reason: 'Preview safety: AVI_PREVIEW_TEST_EMAIL cannot target a real partner or Production LIEC mailbox.',
    };
  }
  return { allowed: true, actualRecipient: previewTestEmail, reason: null };
}

function sanitizeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown email error');
  return raw.replace(/re_[A-Za-z0-9_]+/g, '[REDACTED_KEY]').slice(0, 300);
}

async function sendSingleOutboxNotification(
  db: DBClient,
  params: {
    notificationKey: string;
    aviRef: string;
    partnerId: AviPartnerId;
    role: AviNotificationRole;
    intendedRecipient: string;
    replyTo: string;
    subject: string;
    text: string;
    html: string;
  }
): Promise<AviNotificationOutcome> {
  await ensureAviEmailOutboxSchema(db);

  // Atomic concurrency-safe insert
  const insertRes = await db.query<{ id: number }>(
    `INSERT INTO avi_email_outbox (
       notification_key, avi_ref, partner_id, notification_role,
       intended_recipient, subject, status, attempts
     ) VALUES ($1, $2, $3, $4, $5, $6, 'pending', 0)
     ON CONFLICT (notification_key) DO NOTHING
     RETURNING id`,
    [
      params.notificationKey,
      params.aviRef,
      params.partnerId,
      params.role,
      params.intendedRecipient,
      params.subject,
    ]
  );

  if (!insertRes.rows || insertRes.rows.length === 0) {
    // Already exists: check if already sent to prevent duplicate sending
    const existing = await db.query<{ status: string; resend_message_id: string | null; actual_recipient: string | null }>(
      `SELECT status, resend_message_id, actual_recipient FROM avi_email_outbox WHERE notification_key = $1`,
      [params.notificationKey]
    );
    const row = existing.rows?.[0];
    if (row?.status === 'sent') {
      return {
        notification_key: params.notificationKey,
        role: params.role,
        intended_recipient: params.intendedRecipient,
        actual_recipient: row.actual_recipient,
        status: 'duplicate_skipped',
        resend_message_id: row.resend_message_id,
        error: null,
      };
    }
  }

  const safety = resolveSafeAviRecipient(params.intendedRecipient);
  if (!safety.allowed || !safety.actualRecipient) {
    await db
      .query(
        `UPDATE avi_email_outbox SET status = 'blocked_preview', last_error = $1, updated_at = NOW() WHERE notification_key = $2`,
        [safety.reason, params.notificationKey]
      )
      .catch(() => {});
    return {
      notification_key: params.notificationKey,
      role: params.role,
      intended_recipient: params.intendedRecipient,
      actual_recipient: null,
      status: 'blocked_preview',
      resend_message_id: null,
      error: safety.reason,
    };
  }

  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.RESEND_FROM?.trim() || 'LIEC Consulting <onboarding@resend.dev>';
  if (!resendApiKey) {
    const errMsg = 'RESEND_API_KEY is not configured.';
    await db
      .query(
        `UPDATE avi_email_outbox SET status = 'failed', attempts = attempts + 1, actual_recipient = $1, last_error = $2, updated_at = NOW() WHERE notification_key = $3`,
        [safety.actualRecipient, errMsg, params.notificationKey]
      )
      .catch(() => {});
    return {
      notification_key: params.notificationKey,
      role: params.role,
      intended_recipient: params.intendedRecipient,
      actual_recipient: safety.actualRecipient,
      status: 'failed',
      resend_message_id: null,
      error: errMsg,
    };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [safety.actualRecipient],
        reply_to: params.replyTo,
        subject: params.subject,
        text: params.text,
        html: params.html,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Definitive API rejection from Resend (4xx/5xx HTTP response)
      const errMsg = sanitizeError(data?.message || `Resend HTTP ${res.status}`);
      await db
        .query(
          `UPDATE avi_email_outbox
           SET status = 'failed', attempts = attempts + 1, actual_recipient = $1,
               last_error = $2, updated_at = NOW()
           WHERE notification_key = $3`,
          [safety.actualRecipient, errMsg, params.notificationKey]
        )
        .catch(() => {});
      return {
        notification_key: params.notificationKey,
        role: params.role,
        intended_recipient: params.intendedRecipient,
        actual_recipient: safety.actualRecipient,
        status: 'failed',
        definitive_failure: true,
        resend_message_id: null,
        error: errMsg,
      };
    }
    const messageId = typeof data?.id === 'string' ? data.id : null;
    await db
      .query(
        `UPDATE avi_email_outbox
         SET status = 'sent', attempts = attempts + 1, actual_recipient = $1,
             resend_message_id = $2, last_error = NULL, sent_at = NOW(), updated_at = NOW()
         WHERE notification_key = $3`,
        [safety.actualRecipient, messageId, params.notificationKey]
      )
      .catch(() => {});

    return {
      notification_key: params.notificationKey,
      role: params.role,
      intended_recipient: params.intendedRecipient,
      actual_recipient: safety.actualRecipient,
      status: 'sent',
      definitive_failure: false,
      resend_message_id: messageId,
      error: null,
    };
  } catch (err) {
    // Network/timeout exception: delivery outcome is UNCERTAIN — do NOT trigger fallback!
    const errMsg = sanitizeError(err);
    await db
      .query(
        `UPDATE avi_email_outbox
         SET status = 'uncertain', attempts = attempts + 1, actual_recipient = $1,
             last_error = $2, updated_at = NOW()
         WHERE notification_key = $3`,
        [safety.actualRecipient, errMsg, params.notificationKey]
      )
      .catch(() => {});
    return {
      notification_key: params.notificationKey,
      role: params.role,
      intended_recipient: params.intendedRecipient,
      actual_recipient: safety.actualRecipient,
      status: 'uncertain',
      definitive_failure: false,
      resend_message_id: null,
      error: errMsg,
    };
  }
}

/**
 * Pure decision helper: determines whether TrustAVI sequential fallback should be attempted.
 * Fallback is allowed ONLY on a definitive primary failure (never on success or uncertain delivery).
 */
export function shouldTriggerPartnerFallback(
  partnerId: AviPartnerId,
  primaryOutcome: AviNotificationOutcome
): boolean {
  const routing = AVI_PARTNER_ROUTING[partnerId];
  if (!routing.fallbackEmail) return false;
  return primaryOutcome.status === 'failed' && primaryOutcome.definitive_failure === true;
}

/**
 * Dispatches independent outbox-tracked AVI notifications:
 * 1) Partner-facing email (with TrustAVI sequential fallback on definitive primary failure only)
 * 2) LIEC administrative copy (always independent of partner delivery; complete financials)
 * Never throws or rolls back AVI dossier creation.
 */
export async function dispatchAviEmailNotifications(
  db: DBClient,
  payload: AviEmailPayload
): Promise<{
  partner: AviNotificationOutcome;
  partner_fallback?: AviNotificationOutcome | null;
  liec_admin: AviNotificationOutcome;
}> {
  const partnerMail = buildPartnerAviEmail(payload);
  const adminMail = buildLiecAdminAviEmail(payload);
  const routing = AVI_PARTNER_ROUTING[payload.partner_id];

  const partnerOutcome = await sendSingleOutboxNotification(db, {
    notificationKey: `${payload.ref}:partner:${payload.partner_id}:primary`,
    aviRef: payload.ref,
    partnerId: payload.partner_id,
    role: 'partner',
    intendedRecipient: partnerMail.to,
    replyTo: partnerMail.replyTo,
    subject: partnerMail.subject,
    text: partnerMail.text,
    html: partnerMail.html,
  });

  let partnerFallbackOutcome: AviNotificationOutcome | null = null;
  if (routing.fallbackEmail && shouldTriggerPartnerFallback(payload.partner_id, partnerOutcome)) {
    partnerFallbackOutcome = await sendSingleOutboxNotification(db, {
      notificationKey: `${payload.ref}:partner:${payload.partner_id}:fallback`,
      aviRef: payload.ref,
      partnerId: payload.partner_id,
      role: 'partner',
      intendedRecipient: routing.fallbackEmail,
      replyTo: partnerMail.replyTo,
      subject: partnerMail.subject,
      text: partnerMail.text,
      html: partnerMail.html,
    });
  }

  // LIEC administrative copy is strictly independent of partner delivery outcome
  const adminOutcome = await sendSingleOutboxNotification(db, {
    notificationKey: `${payload.ref}:liec_admin`,
    aviRef: payload.ref,
    partnerId: payload.partner_id,
    role: 'liec_admin',
    intendedRecipient: adminMail.to,
    replyTo: adminMail.replyTo,
    subject: adminMail.subject,
    text: adminMail.text,
    html: adminMail.html,
  });

  return {
    partner: partnerOutcome,
    partner_fallback: partnerFallbackOutcome,
    liec_admin: adminOutcome,
  };
}
