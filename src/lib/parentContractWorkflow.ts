import crypto from 'crypto';
import { withTransaction } from '@/lib/db';
import {
  AUTHORITATIVE_CONTRACT_TEMPLATE_VERSION,
  generateParentContractPdf,
} from '@/lib/parentContractPdf';

export type ParentContractStatus =
  | 'GENERATED'
  | 'PREVIEWED'
  | 'APPROVED_FOR_DISPATCH'
  | 'SENT'
  | 'DELIVERY_FAILED'
  | 'RETURNED'
  | 'VERIFIED'
  | 'REJECTED'
  | 'REQUIRES_ADMIN_REVIEW';

export type ParentContractActivityType =
  | 'PARENT_CONTRACT_GENERATED'
  | 'PARENT_CONTRACT_PREVIEWED'
  | 'PARENT_CONTRACT_APPROVED_FOR_DISPATCH'
  | 'PARENT_CONTRACT_SENT'
  | 'PARENT_CONTRACT_DELIVERY_FAILED'
  | 'PARENT_CONTRACT_SIGNED'
  | 'PARENT_CONTRACT_RETURNED'
  | 'PARENT_CONTRACT_VERIFIED'
  | 'PARENT_CONTRACT_REJECTED'
  | 'PARENT_CONTRACT_RESENT';

export interface ESignatureAdapter {
  readonly providerName: string;
  readonly configured: boolean;
  sendForParentSignature?(params: {
    contractRef: string;
    parentFullName: string;
    parentEmail: string;
    pdfBytes: Uint8Array;
  }): Promise<{ envelopeId: string }>;
}

export const DEFAULT_ESIGNATURE_ADAPTER: ESignatureAdapter = {
  providerName: 'none',
  configured: false,
};

export interface ContractStorageAdapter {
  storePdf(key: string, pdfBytes: Uint8Array): Promise<string>;
  readPdf(key: string): Promise<Uint8Array>;
}

export interface ContractEmailAdapter {
  sendContractEmail(params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    filename: string;
    pdfBytes: Uint8Array;
    idempotencyKey: string;
  }): Promise<{ ok: boolean; messageId?: string; error?: string }>;
}

export interface ContractWorkflowDeps {
  storage?: ContractStorageAdapter;
  email?: ContractEmailAdapter;
  eSignature?: ESignatureAdapter;
  assetsDir?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmailAddress(email: string | null | undefined): boolean {
  if (!email) return false;
  return EMAIL_REGEX.test(email.trim());
}

export interface ResolvedRecipient {
  email: string | null;
  source: 'parent_email' | 'student_email_fallback' | 'none';
}

/**
 * Recipient resolution rule:
 * 1. Prefer registered parent_email.
 * 2. Fallback to student email as delivery channel only (student NEVER becomes signatory).
 * 3. If neither is valid -> null (REQUIRES_ADMIN_REVIEW).
 */
export function resolveContractRecipient(candidate: {
  parent_email?: string | null;
  email?: string | null;
}): ResolvedRecipient {
  if (isValidEmailAddress(candidate.parent_email)) {
    return { email: candidate.parent_email!.trim().toLowerCase(), source: 'parent_email' };
  }
  if (isValidEmailAddress(candidate.email)) {
    return { email: candidate.email!.trim().toLowerCase(), source: 'student_email_fallback' };
  }
  return { email: null, source: 'none' };
}

export function formatFrenchIssueDate(date: Date = new Date()): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = date.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function buildContractRef(studentRef: string, cycleKey: string): string {
  const cleanRef = studentRef.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 18);
  const hash = crypto.createHash('sha256').update(`${studentRef}:${cycleKey}`).digest('hex').slice(0, 6).toUpperCase();
  return `CTR-${cleanRef}-${hash}`;
}

export async function appendContractActivity(
  tx: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> },
  studentRef: string,
  params: {
    contractRef: string;
    activityType: ParentContractActivityType;
    eventSeq: number;
    actor: string;
    title: string;
    summary: string;
    status: ParentContractStatus;
    recipientEmail?: string | null;
    recipientSource?: string | null;
  }
): Promise<boolean> {
  const candRes = await tx.query(
    `SELECT id, history_json FROM candidats WHERE ref = $1 FOR UPDATE`,
    [studentRef]
  );
  if (!candRes.rows.length) return false;

  const row = candRes.rows[0];
  let history: any[] = [];
  if (Array.isArray(row.history_json)) {
    history = row.history_json;
  } else if (typeof row.history_json === 'string' && row.history_json.trim()) {
    try {
      const parsed = JSON.parse(row.history_json);
      if (Array.isArray(parsed)) history = parsed;
    } catch {
      history = [];
    }
  }

  const dedupeKey = `${params.contractRef}:${params.activityType}:${params.eventSeq}`;
  const alreadyExists = history.some((item) => item && item.dedupe_key === dedupeKey);
  if (alreadyExists) return false;

  const newEntry = {
    id: `ctr-act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    dedupe_key: dedupeKey,
    type: params.activityType,
    category: 'parent_contract',
    contract_ref: params.contractRef,
    title: params.title,
    summary: params.summary,
    status: params.status,
    recipient_email: params.recipientEmail || null,
    recipient_source: params.recipientSource || null,
    actor: params.actor,
    occurred_at: new Date().toISOString(),
  };

  history.unshift(newEntry);

  await tx.query(
    `UPDATE candidats SET history_json = $1::jsonb, updated_at = NOW() WHERE id = $2`,
    [JSON.stringify(history), row.id]
  );
  return true;
}

export interface GenerateParentContractInput {
  studentRef: string;
  prospectId?: number | null;
  eligibilityCycleKey: string;
  actorEmail: string;
  templateVersion?: string;
}

export async function generateParentContract(
  db: any,
  input: GenerateParentContractInput,
  deps: ContractWorkflowDeps = {}
): Promise<{ contract: any; created: boolean; pdfBytes?: Uint8Array }> {
  const templateVersion = input.templateVersion || AUTHORITATIVE_CONTRACT_TEMPLATE_VERSION;

  const existing = await db.query(
    `SELECT * FROM parent_contracts
     WHERE student_ref = $1 AND eligibility_cycle_key = $2 AND template_version = $3`,
    [input.studentRef, input.eligibilityCycleKey, templateVersion]
  );
  if (existing.rows.length > 0) {
    return { contract: existing.rows[0], created: false };
  }

  const candRes = await db.query(
    `SELECT ref, full_name, email, parent_full_name, parent_email, parent_relation
     FROM candidats WHERE ref = $1`,
    [input.studentRef]
  );
  if (!candRes.rows.length) {
    throw new Error(`Candidate ${input.studentRef} not found.`);
  }
  const cand = candRes.rows[0];

  const parentFullName = (cand.parent_full_name || '').trim();
  const parentRelation = (cand.parent_relation || 'Parent / Tuteur légal').trim();
  const recipient = resolveContractRecipient(cand);
  const issueDate = formatFrenchIssueDate();
  const contractRef = buildContractRef(cand.ref, input.eligibilityCycleKey);

  const missingReasons: string[] = [];
  if (!parentFullName) missingReasons.push('parent_full_name missing');
  if (!recipient.email) missingReasons.push('no valid parent_email or student email');

  const needsAdminReview = missingReasons.length > 0;
  let pdfBytes: Uint8Array | undefined;
  let unsignedStorageKey: string | null = null;

  if (!needsAdminReview) {
    pdfBytes = await generateParentContractPdf({
      contractRef,
      studentFullName: cand.full_name,
      parentFullName,
      parentRelation,
      issueDate,
      assetsDir: deps.assetsDir,
    });
    const key = `contracts/unsigned/${contractRef}.pdf`;
    unsignedStorageKey = deps.storage ? await deps.storage.storePdf(key, pdfBytes) : key;
  }

  const status: ParentContractStatus = needsAdminReview ? 'REQUIRES_ADMIN_REVIEW' : 'GENERATED';

  const result = await withTransaction(db, async (tx) => {
    const insertRes = await tx.query(
      `INSERT INTO parent_contracts (
         contract_ref, student_ref, prospect_id, eligibility_cycle_key, template_version,
         status, student_full_name, parent_full_name, parent_relation,
         recipient_email, recipient_source, issue_date, unsigned_storage_key, last_error
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (student_ref, eligibility_cycle_key, template_version) DO NOTHING
       RETURNING *`,
      [
        contractRef,
        cand.ref,
        input.prospectId ?? null,
        input.eligibilityCycleKey,
        templateVersion,
        status,
        cand.full_name,
        parentFullName || null,
        parentRelation,
        recipient.email,
        recipient.source,
        issueDate,
        unsignedStorageKey,
        needsAdminReview ? missingReasons.join('; ') : null,
      ]
    );

    if (insertRes.rows.length === 0) {
      const raced = await tx.query(
        `SELECT * FROM parent_contracts
         WHERE student_ref = $1 AND eligibility_cycle_key = $2 AND template_version = $3`,
        [cand.ref, input.eligibilityCycleKey, templateVersion]
      );
      return { contract: raced.rows[0], created: false };
    }

    const contract = insertRes.rows[0];

    await appendContractActivity(tx, cand.ref, {
      contractRef: contract.contract_ref,
      activityType: 'PARENT_CONTRACT_GENERATED',
      eventSeq: 1,
      actor: input.actorEmail,
      title: needsAdminReview
        ? 'Parent Contract Requires Admin Review'
        : 'Parent Engagement Contract Generated (Preview Required)',
      summary: needsAdminReview
        ? `Contract ${contract.contract_ref} held for admin review: ${missingReasons.join('; ')}.`
        : `Personalised contract ${contract.contract_ref} generated for ${parentFullName} (${parentRelation}). Awaiting preview & approval before dispatch.`,
      status,
      recipientEmail: recipient.email,
      recipientSource: recipient.source,
    });

    await tx.query(
      `INSERT INTO audit_logs (actor, action, entity_ref, outcome, details)
       VALUES ($1, 'PARENT_CONTRACT_GENERATED', $2, 'Succès', $3)`,
      [
        input.actorEmail,
        cand.ref,
        `Contract ${contract.contract_ref} status=${status} recipient_source=${recipient.source}`,
      ]
    );

    return { contract, created: true };
  });

  return { ...result, pdfBytes };
}

export async function markContractPreviewed(
  db: any,
  contractRef: string,
  actorEmail: string
): Promise<any> {
  return withTransaction(db, async (tx) => {
    const res = await tx.query(
      `SELECT * FROM parent_contracts WHERE contract_ref = $1 FOR UPDATE`,
      [contractRef]
    );
    if (!res.rows.length) throw new Error(`Contract ${contractRef} not found.`);
    const contract = res.rows[0];

    if (contract.status === 'REQUIRES_ADMIN_REVIEW') {
      throw new Error('Contract requires admin review before preview.');
    }

    const nextStatus: ParentContractStatus =
      contract.status === 'GENERATED' ? 'PREVIEWED' : contract.status;

    const updated = await tx.query(
      `UPDATE parent_contracts SET status = $1, updated_at = NOW() WHERE contract_ref = $2 RETURNING *`,
      [nextStatus, contractRef]
    );

    await appendContractActivity(tx, contract.student_ref, {
      contractRef,
      activityType: 'PARENT_CONTRACT_PREVIEWED',
      eventSeq: 1,
      actor: actorEmail,
      title: 'Parent Contract Previewed',
      summary: `Contract ${contractRef} previewed by ${actorEmail}.`,
      status: nextStatus,
      recipientEmail: contract.recipient_email,
      recipientSource: contract.recipient_source,
    });

    return updated.rows[0];
  });
}

export async function approveContractForDispatch(
  db: any,
  contractRef: string,
  actorEmail: string,
  deps: ContractWorkflowDeps = {}
): Promise<any> {
  const preRes = await db.query(`SELECT * FROM parent_contracts WHERE contract_ref = $1`, [contractRef]);
  if (!preRes.rows.length) throw new Error(`Contract ${contractRef} not found.`);
  const preContract = preRes.rows[0];
  if (preContract.status !== 'PREVIEWED') {
    throw new Error(
      `Contract ${contractRef} must be PREVIEWED before approval (current status: ${preContract.status}).`
    );
  }

  // Stamp LIEC issue date to the approval/dispatch date and freeze the exact PDF bytes + SHA-256
  const dispatchIssueDate = formatFrenchIssueDate(new Date());
  const exactApprovedPdfBytes = await generateParentContractPdf({
    contractRef: preContract.contract_ref,
    studentFullName: preContract.student_full_name,
    parentFullName: preContract.parent_full_name || 'Parent / Tuteur légal',
    parentRelation: preContract.parent_relation || 'Parent / Tuteur légal',
    issueDate: dispatchIssueDate,
    assetsDir: deps.assetsDir,
  });
  const approvedPdfSha256 = crypto.createHash('sha256').update(exactApprovedPdfBytes).digest('hex');
  const approvedPdfBase64 = Buffer.from(exactApprovedPdfBytes).toString('base64');

  if (deps.storage && preContract.unsigned_storage_key) {
    await deps.storage.storePdf(preContract.unsigned_storage_key, exactApprovedPdfBytes);
  }

  return withTransaction(db, async (tx) => {
    const res = await tx.query(
      `SELECT * FROM parent_contracts WHERE contract_ref = $1 FOR UPDATE`,
      [contractRef]
    );
    if (!res.rows.length) throw new Error(`Contract ${contractRef} not found.`);
    const contract = res.rows[0];

    if (contract.status !== 'PREVIEWED') {
      throw new Error(
        `Contract ${contractRef} must be PREVIEWED before approval (current status: ${contract.status}).`
      );
    }

    const updated = await tx.query(
      `UPDATE parent_contracts
       SET status = 'APPROVED_FOR_DISPATCH',
           issue_date = $1,
           approved_pdf_sha256 = $2,
           approved_pdf_base64 = $3,
           approved_by = $4,
           approved_at = NOW(),
           updated_at = NOW()
       WHERE contract_ref = $5
       RETURNING *`,
      [dispatchIssueDate, approvedPdfSha256, approvedPdfBase64, actorEmail, contractRef]
    );

    await appendContractActivity(tx, contract.student_ref, {
      contractRef,
      activityType: 'PARENT_CONTRACT_APPROVED_FOR_DISPATCH',
      eventSeq: 1,
      actor: actorEmail,
      title: 'Parent Contract Approved for Dispatch',
      summary: `Contract ${contractRef} explicitly approved for dispatch by ${actorEmail} (SHA-256: ${approvedPdfSha256.slice(0, 12)}).`,
      status: 'APPROVED_FOR_DISPATCH',
      recipientEmail: contract.recipient_email,
      recipientSource: contract.recipient_source,
    });

    await tx.query(
      `INSERT INTO audit_logs (actor, action, entity_ref, outcome, details)
       VALUES ($1, 'PARENT_CONTRACT_APPROVED_FOR_DISPATCH', $2, 'Succès', $3)`,
      [actorEmail, contract.student_ref, `Approved ${contractRef} for dispatch (sha256=${approvedPdfSha256})`]
    );

    return updated.rows[0];
  });
}

export async function dispatchParentContract(
  db: any,
  contractRef: string,
  actorEmail: string,
  deps: ContractWorkflowDeps = {}
): Promise<any> {
  const preRes = await db.query(`SELECT * FROM parent_contracts WHERE contract_ref = $1`, [contractRef]);
  if (!preRes.rows.length) throw new Error(`Contract ${contractRef} not found.`);
  const contract = preRes.rows[0];

  if (contract.status !== 'APPROVED_FOR_DISPATCH') {
    throw new Error(
      `Dispatch blocked: contract ${contractRef} must be APPROVED_FOR_DISPATCH (current status: ${contract.status}).`
    );
  }
  if (!contract.recipient_email || (!contract.approved_pdf_base64 && !contract.unsigned_storage_key)) {
    throw new Error(`Dispatch blocked: missing recipient email or approved PDF for ${contractRef}.`);
  }
  if (!deps.email) {
    throw new Error('Email adapter is required for dispatch.');
  }

  // Strictly send the exact immutable PDF approved for dispatch (never silently regenerate)
  const pdfBytes = contract.approved_pdf_base64
    ? new Uint8Array(Buffer.from(contract.approved_pdf_base64, 'base64'))
    : await deps.storage!.readPdf(contract.unsigned_storage_key);

  if (contract.approved_pdf_sha256) {
    const actualSha = crypto.createHash('sha256').update(pdfBytes).digest('hex');
    if (actualSha !== contract.approved_pdf_sha256) {
      throw new Error(
        `Dispatch blocked: approved PDF integrity mismatch for ${contractRef} (expected ${contract.approved_pdf_sha256}, got ${actualSha}).`
      );
    }
  }
  const idempotencyKey = `parent-contract:${contractRef}:send:0`;

  const emailRes = await deps.email.sendContractEmail({
    to: contract.recipient_email,
    subject: `LIEC — Contrat d'Engagement (${contract.student_full_name})`,
    html: `<p>Bonjour ${contract.parent_full_name},</p><p>Veuillez trouver ci-joint le contrat d'engagement LIEC concernant l'étudiant <strong>${contract.student_full_name}</strong> (${contractRef}).</p><p>En tant que parent / tuteur légal, vous êtes l'unique signataire requis. Merci d'imprimer, signer avec la mention « Lu et approuvé, Bon pour accord », numériser et nous retourner le contrat signé.</p>`,
    text: `Bonjour ${contract.parent_full_name}, veuillez trouver ci-joint le contrat d'engagement LIEC pour ${contract.student_full_name} (${contractRef}).`,
    filename: `${contractRef}.pdf`,
    pdfBytes,
    idempotencyKey,
  });

  const nextStatus: ParentContractStatus = emailRes.ok ? 'SENT' : 'DELIVERY_FAILED';

  return withTransaction(db, async (tx) => {
    const updated = await tx.query(
      `UPDATE parent_contracts
       SET status = $1::varchar,
           dispatched_by = $2,
           dispatched_at = CASE WHEN $1::text = 'SENT' THEN NOW() ELSE dispatched_at END,
           provider_message_id = COALESCE($3, provider_message_id),
           idempotency_key = $4,
           last_error = $5,
           updated_at = NOW()
       WHERE contract_ref = $6
       RETURNING *`,
      [
        nextStatus,
        actorEmail,
        emailRes.messageId || null,
        idempotencyKey,
        emailRes.ok ? null : emailRes.error || 'Unknown email delivery error',
        contractRef,
      ]
    );

    await appendContractActivity(tx, contract.student_ref, {
      contractRef,
      activityType: emailRes.ok ? 'PARENT_CONTRACT_SENT' : 'PARENT_CONTRACT_DELIVERY_FAILED',
      eventSeq: 1,
      actor: actorEmail,
      title: emailRes.ok ? 'Parent Contract Sent' : 'Parent Contract Delivery Failed',
      summary: emailRes.ok
        ? `Contract ${contractRef} sent to ${contract.recipient_email} (${contract.recipient_source}).`
        : `Contract ${contractRef} delivery failed: ${emailRes.error || 'Unknown error'}.`,
      status: nextStatus,
      recipientEmail: contract.recipient_email,
      recipientSource: contract.recipient_source,
    });

    await tx.query(
      `INSERT INTO audit_logs (actor, action, entity_ref, outcome, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        actorEmail,
        emailRes.ok ? 'PARENT_CONTRACT_SENT' : 'PARENT_CONTRACT_DELIVERY_FAILED',
        contract.student_ref,
        emailRes.ok ? 'Succès' : 'Échec',
        `Contract ${contractRef} -> ${contract.recipient_email}`,
      ]
    );

    return updated.rows[0];
  });
}

export async function resendParentContract(
  db: any,
  contractRef: string,
  actorEmail: string,
  deps: ContractWorkflowDeps = {}
): Promise<any> {
  const preRes = await db.query(`SELECT * FROM parent_contracts WHERE contract_ref = $1`, [contractRef]);
  if (!preRes.rows.length) throw new Error(`Contract ${contractRef} not found.`);
  const contract = preRes.rows[0];

  if (contract.status !== 'SENT' && contract.status !== 'DELIVERY_FAILED') {
    throw new Error(`Resend requires SENT or DELIVERY_FAILED status (current: ${contract.status}).`);
  }
  if (!deps.storage || !deps.email) {
    throw new Error('Storage and email adapters are required for resend.');
  }

  const nextResendCount = Number(contract.resend_count || 0) + 1;
  const pdfBytes = await deps.storage.readPdf(contract.unsigned_storage_key);
  const idempotencyKey = `parent-contract:${contractRef}:resend:${nextResendCount}`;

  const emailRes = await deps.email.sendContractEmail({
    to: contract.recipient_email,
    subject: `LIEC — Contrat d'Engagement [Rappel #${nextResendCount}] (${contract.student_full_name})`,
    html: `<p>Bonjour ${contract.parent_full_name},</p><p>Nous vous renvoyons ci-joint le contrat d'engagement LIEC concernant l'étudiant <strong>${contract.student_full_name}</strong> (${contractRef}).</p>`,
    text: `Bonjour ${contract.parent_full_name}, renvoi du contrat d'engagement LIEC (${contractRef}).`,
    filename: `${contractRef}.pdf`,
    pdfBytes,
    idempotencyKey,
  });

  const nextStatus: ParentContractStatus = emailRes.ok ? 'SENT' : 'DELIVERY_FAILED';

  return withTransaction(db, async (tx) => {
    const updated = await tx.query(
      `UPDATE parent_contracts
       SET status = $1::varchar,
           resend_count = $2,
           dispatched_by = $3,
           dispatched_at = CASE WHEN $1::text = 'SENT' THEN NOW() ELSE dispatched_at END,
           provider_message_id = COALESCE($4, provider_message_id),
           idempotency_key = $5,
           last_error = $6,
           updated_at = NOW()
       WHERE contract_ref = $7
       RETURNING *`,
      [
        nextStatus,
        nextResendCount,
        actorEmail,
        emailRes.messageId || null,
        idempotencyKey,
        emailRes.ok ? null : emailRes.error || 'Unknown resend error',
        contractRef,
      ]
    );

    await appendContractActivity(tx, contract.student_ref, {
      contractRef,
      activityType: emailRes.ok ? 'PARENT_CONTRACT_RESENT' : 'PARENT_CONTRACT_DELIVERY_FAILED',
      eventSeq: nextResendCount,
      actor: actorEmail,
      title: emailRes.ok ? `Parent Contract Resent (#${nextResendCount})` : 'Parent Contract Resend Failed',
      summary: emailRes.ok
        ? `Contract ${contractRef} resent (#${nextResendCount}) to ${contract.recipient_email}.`
        : `Contract ${contractRef} resend #${nextResendCount} failed: ${emailRes.error || 'Unknown error'}.`,
      status: nextStatus,
      recipientEmail: contract.recipient_email,
      recipientSource: contract.recipient_source,
    });

    return updated.rows[0];
  });
}

export async function recordReturnedSignedContract(
  db: any,
  contractRef: string,
  actorEmail: string,
  signedPdfBytes: Uint8Array,
  deps: ContractWorkflowDeps = {}
): Promise<any> {
  if (!signedPdfBytes || signedPdfBytes.length === 0) {
    throw new Error('Signed contract PDF payload is required.');
  }
  const key = `contracts/signed/${contractRef}-signed.pdf`;
  const signedStorageKey = deps.storage ? await deps.storage.storePdf(key, signedPdfBytes) : key;

  return withTransaction(db, async (tx) => {
    const res = await tx.query(
      `SELECT * FROM parent_contracts WHERE contract_ref = $1 FOR UPDATE`,
      [contractRef]
    );
    if (!res.rows.length) throw new Error(`Contract ${contractRef} not found.`);
    const contract = res.rows[0];

    const updated = await tx.query(
      `UPDATE parent_contracts
       SET status = 'RETURNED',
           signed_storage_key = $1,
           returned_by = $2,
           returned_at = NOW(),
           updated_at = NOW()
       WHERE contract_ref = $3
       RETURNING *`,
      [signedStorageKey, actorEmail, contractRef]
    );

    await appendContractActivity(tx, contract.student_ref, {
      contractRef,
      activityType: 'PARENT_CONTRACT_RETURNED',
      eventSeq: 1,
      actor: actorEmail,
      title: 'Signed Parent Contract Returned',
      summary: `Physically signed contract ${contractRef} uploaded and stored securely by ${actorEmail}. Awaiting verification.`,
      status: 'RETURNED',
      recipientEmail: contract.recipient_email,
      recipientSource: contract.recipient_source,
    });

    return updated.rows[0];
  });
}

export async function verifyReturnedSignedContract(
  db: any,
  contractRef: string,
  actorEmail: string,
  decision: 'VERIFIED' | 'REJECTED',
  notes: string = ''
): Promise<any> {
  return withTransaction(db, async (tx) => {
    const res = await tx.query(
      `SELECT * FROM parent_contracts WHERE contract_ref = $1 FOR UPDATE`,
      [contractRef]
    );
    if (!res.rows.length) throw new Error(`Contract ${contractRef} not found.`);
    const contract = res.rows[0];

    if (contract.status !== 'RETURNED') {
      throw new Error(`Verification requires RETURNED status (current: ${contract.status}).`);
    }

    const updated = await tx.query(
      `UPDATE parent_contracts
       SET status = $1,
           verified_by = $2,
           verified_at = NOW(),
           verification_notes = $3,
           updated_at = NOW()
       WHERE contract_ref = $4
       RETURNING *`,
      [decision, actorEmail, notes || null, contractRef]
    );

    await appendContractActivity(tx, contract.student_ref, {
      contractRef,
      activityType: decision === 'VERIFIED' ? 'PARENT_CONTRACT_VERIFIED' : 'PARENT_CONTRACT_REJECTED',
      eventSeq: 1,
      actor: actorEmail,
      title: decision === 'VERIFIED' ? 'Signed Parent Contract Verified' : 'Signed Parent Contract Rejected',
      summary:
        decision === 'VERIFIED'
          ? `Signed contract ${contractRef} verified by ${actorEmail}.${notes ? ` Notes: ${notes}` : ''}`
          : `Signed contract ${contractRef} rejected by ${actorEmail}.${notes ? ` Reason: ${notes}` : ''}`,
      status: decision,
      recipientEmail: contract.recipient_email,
      recipientSource: contract.recipient_source,
    });

    return updated.rows[0];
  });
}
