import type { DBClient } from './db';
import type { RecordLifecycleEventInput } from './lifecycleTransaction';
import type { PurgeGuardResult, RetentionRecord, DeletionItemSpec } from './retentionPolicy';

/**
 * LIEC Heav'n — recoverable document deletion workflow and Legal Hold controls (D4, Q4, §7).
 *
 * Purge sequence (never reports success merely because an S3 request was sent):
 *   1. startDeletionOperation  (DB tx)  : lock candidate, check hold/approval/eligibility,
 *                                         persist operation + one row per S3 object.
 *   2. processDeletionOperation (no tx) : delete each object; record per-item DELETED/FAILED.
 *                                         Legal Hold / approval re-checked before every object.
 *   3. finalize               (DB tx)  : only when every item is DELETED: sanitise payloads,
 *                                         revoke tokens, documents_purged = TRUE, retention log,
 *                                         audit and RECORD_PURGED lifecycle event, op COMPLETED.
 * Partial failures leave documents_purged = FALSE and the operation PARTIAL_FAILURE; a retry
 * re-processes only unfinished items (S3 DELETE is idempotent).
 *
 * Dependencies are injected (no runtime relative imports) so the workflow is testable in PGlite.
 */
export interface RetentionDeps {
  withTransaction: <T>(db: DBClient, cb: (tx: DBClient) => Promise<T>) => Promise<T>;
  recordLifecycleEvent: (tx: DBClient, e: RecordLifecycleEventInput) => Promise<number>;
  evaluatePurgeGuard: (rec: RetentionRecord, now?: Date) => PurgeGuardResult;
  collectDeletionItems: (
    piecesJson: string | null | undefined,
    accommodationRows: Array<{ id: number; attachments_json?: string | null }>
  ) => DeletionItemSpec[];
  deleteObject: (key: string) => Promise<{ success: boolean; error?: string }>;
  now?: () => Date;
}

export interface RetentionActor {
  email: string;
  label: string; // "Name (Profile)" for logs
  isAdmin: boolean;
}

type Result = { status: number; body: Record<string, any> };

async function lockCandidate(tx: DBClient, ref: string) {
  const r = await tx.query('SELECT * FROM public.candidats WHERE ref = $1 FOR UPDATE', [ref]);
  return r.rows[0] || null;
}

async function audit(db: DBClient, actor: string, action: string, ref: string, outcome: string, details: string) {
  await db.query(
    `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details) VALUES ($1, $2, $3, $4, $5)`,
    [actor, action, ref, outcome, details]
  );
}

/** Admin-only Legal Hold / deletion-approval decisions, each recorded as RETENTION_LEGAL_REVIEWED. */
export async function applyLegalReviewDecision(
  db: DBClient,
  input: { ref: string; decision: 'SET_LEGAL_HOLD' | 'RELEASE_LEGAL_HOLD' | 'APPROVE_DELETION'; reason: string; actor: RetentionActor },
  deps: RetentionDeps
): Promise<Result> {
  if (!input.actor.isAdmin) {
    return { status: 403, body: { ok: false, code: 'FORBIDDEN', error: 'Only an authorised Admin may change Legal Hold or approve deletion.' } };
  }
  const reason = (input.reason || '').trim();
  if (reason.length < 10) {
    return { status: 400, body: { ok: false, code: 'REASON_REQUIRED', error: 'A documented reason of at least 10 characters is required.' } };
  }
  const now = (deps.now ? deps.now() : new Date()).toISOString();

  return deps.withTransaction(db, async (tx) => {
    const cand = await lockCandidate(tx, input.ref);
    if (!cand) return { status: 404, body: { ok: false, error: `Candidate ${input.ref} not found.` } };
    const previous = cand.legal_review_status || 'REQUIRES_REVIEW';

    let next: string;
    if (input.decision === 'SET_LEGAL_HOLD') {
      if (previous === 'LEGAL_HOLD') {
        return { status: 409, body: { ok: false, code: 'LEGAL_HOLD_ALREADY_ACTIVE', error: 'A Legal Hold is already active.' } };
      }
      next = 'LEGAL_HOLD';
      // A hold supersedes any earlier approval: approval is cleared and must be re-granted after release.
      await tx.query(
        `UPDATE public.candidats SET legal_review_status = 'LEGAL_HOLD', legal_hold_by = $1, legal_hold_at = $2,
           legal_hold_reason = $3, deletion_approved_by = NULL, deletion_approved_at = NULL WHERE ref = $4`,
        [input.actor.email, now, reason, input.ref]
      );
    } else if (input.decision === 'RELEASE_LEGAL_HOLD') {
      if (previous !== 'LEGAL_HOLD') {
        return { status: 409, body: { ok: false, code: 'LEGAL_HOLD_NOT_ACTIVE', error: 'No active Legal Hold to release.' } };
      }
      next = 'REQUIRES_REVIEW';
      await tx.query(
        `UPDATE public.candidats SET legal_review_status = 'REQUIRES_REVIEW' WHERE ref = $1`,
        [input.ref]
      );
    } else {
      if (previous === 'LEGAL_HOLD') {
        return { status: 423, body: { ok: false, code: 'LEGAL_HOLD_ACTIVE', error: 'Deletion cannot be approved while a Legal Hold is active.' } };
      }
      if (cand.documents_purged) {
        return { status: 409, body: { ok: false, code: 'ALREADY_PURGED', error: 'Documents have already been purged.' } };
      }
      if (previous === 'APPROVED_FOR_DELETION') {
        return { status: 409, body: { ok: false, code: 'ALREADY_APPROVED', error: 'Deletion is already approved.' } };
      }
      next = 'APPROVED_FOR_DELETION';
      await tx.query(
        `UPDATE public.candidats SET legal_review_status = 'APPROVED_FOR_DELETION', deletion_approved_by = $1,
           deletion_approved_at = $2 WHERE ref = $3`,
        [input.actor.email, now, input.ref]
      );
    }

    const eventId = await deps.recordLifecycleEvent(tx, {
      candidateRef: input.ref,
      eventType: 'RETENTION_LEGAL_REVIEWED',
      actorEmail: input.actor.email,
      occurredAt: now,
      note: reason,
      metadata: { decision: input.decision, previous_legal_review_status: previous, new_legal_review_status: next },
      source: 'retention',
    });
    await audit(tx, input.actor.label, `RETENTION_${input.decision}`, input.ref, 'Succès', JSON.stringify({ lifecycle_event_id: eventId, previous, next, reason }));
    return { status: 200, body: { ok: true, ref: input.ref, legal_review_status: next, event_id: eventId } };
  });
}

/** Step 1: validate and persist a durable deletion operation. Nothing is deleted here. */
export async function startDeletionOperation(
  db: DBClient,
  input: { ref: string; actor: RetentionActor; requestedTrigger?: 'early_purge_visa' | 'deadline_purge' },
  deps: RetentionDeps
): Promise<Result> {
  const now = deps.now ? deps.now() : new Date();
  return deps.withTransaction(db, async (tx) => {
    const cand = await lockCandidate(tx, input.ref);
    if (!cand) return { status: 404, body: { ok: false, error: `Candidate ${input.ref} not found.` } };

    const open = await tx.query(
      `SELECT id, status FROM public.document_deletion_operations
       WHERE candidate_ref = $1 AND status IN ('IN_PROGRESS','PARTIAL_FAILURE','HALTED_LEGAL_HOLD')`,
      [cand.ref]
    );
    if (open.rows.length > 0) {
      return {
        status: 409,
        body: { ok: false, code: 'DELETION_OPERATION_OPEN', operation_id: open.rows[0].id, operation_status: open.rows[0].status, error: 'An unfinished deletion operation already exists; retry it instead.' },
      };
    }

    const guard = deps.evaluatePurgeGuard(cand, now);
    if (!guard.allowed) {
      return { status: guard.httpStatus || 409, body: { ok: false, code: guard.code, error: guard.error, eligibility: guard.eligibility } };
    }
    if (input.requestedTrigger === 'early_purge_visa' && !guard.eligibility.earlyEligible) {
      return { status: 409, body: { ok: false, code: 'NOT_ELIGIBLE', error: "Early purge requires admission_status 'Visa obtained' and a recorded visa receipt." } };
    }
    if (input.requestedTrigger === 'deadline_purge' && !guard.eligibility.standardEligible) {
      return { status: 409, body: { ok: false, code: 'NOT_ELIGIBLE', error: 'The 11-month retention deadline has not been reached.' } };
    }
    const triggerReason =
      input.requestedTrigger === 'early_purge_visa' ? 'VISA_OBTAINED_CONFIRMED'
      : input.requestedTrigger === 'deadline_purge' ? '11_MONTH_DEADLINE_EXPIRED'
      : guard.eligibility.triggerReason;

    const accRes = await tx.query(
      `SELECT id, attachments_json FROM public.accommodation_requests
       WHERE student_ref = $1 OR LOWER(student_name) = LOWER($2)`,
      [cand.ref, cand.full_name || '']
    );
    const items = deps.collectDeletionItems(cand.pieces_json, accRes.rows);

    const opRes = await tx.query<{ id: number }>(
      `INSERT INTO public.document_deletion_operations (candidate_ref, status, trigger_reason, requested_by, approval_snapshot_json)
       VALUES ($1, 'IN_PROGRESS', $2, $3, $4) RETURNING id`,
      [
        cand.ref,
        triggerReason,
        input.actor.email,
        JSON.stringify({ deletion_approved_by: cand.deletion_approved_by || null, deletion_approved_at: cand.deletion_approved_at || null, legal_review_status: cand.legal_review_status, eligibility: guard.eligibility }),
      ]
    );
    const opId = opRes.rows[0].id;
    for (const it of items) {
      await tx.query(
        `INSERT INTO public.document_deletion_items (operation_id, source, source_row_id, storage_key, item_name)
         VALUES ($1, $2, $3, $4, $5)`,
        [opId, it.source, it.sourceRowId, it.storageKey, it.itemName]
      );
    }
    await audit(tx, input.actor.label, 'RETENTION_DELETION_OPERATION_STARTED', cand.ref, 'Succès', JSON.stringify({ operation_id: opId, item_count: items.length, trigger_reason: triggerReason }));
    return { status: 201, body: { ok: true, operation_id: opId, item_count: items.length, trigger_reason: triggerReason } };
  });
}

/** Steps 2 + 3: delete outstanding objects, then finalise only if every item is confirmed deleted. */
export async function processDeletionOperation(
  db: DBClient,
  input: { operationId: number; actor: RetentionActor },
  deps: RetentionDeps
): Promise<Result> {
  const opRes = await db.query(`SELECT * FROM public.document_deletion_operations WHERE id = $1`, [input.operationId]);
  const op = opRes.rows[0];
  if (!op) return { status: 404, body: { ok: false, error: 'Deletion operation not found.' } };
  if (op.status === 'COMPLETED') return { status: 200, body: { ok: true, operation_id: op.id, status: 'COMPLETED', already_completed: true } };

  await db.query(
    `UPDATE public.document_deletion_operations SET status = 'IN_PROGRESS', attempts = attempts + 1, updated_at = NOW() WHERE id = $1`,
    [op.id]
  );

  const halt = async (reason: string): Promise<Result> => {
    await db.query(
      `UPDATE public.document_deletion_operations SET status = 'HALTED_LEGAL_HOLD', last_error = $1, updated_at = NOW() WHERE id = $2`,
      [reason, op.id]
    );
    await audit(db, input.actor.label, 'RETENTION_DELETION_HALTED', op.candidate_ref, 'Bloqué', JSON.stringify({ operation_id: op.id, reason }));
    return { status: 423, body: { ok: false, code: 'LEGAL_HOLD_ACTIVE', operation_id: op.id, status: 'HALTED_LEGAL_HOLD', error: reason } };
  };

  const pending = await db.query(
    `SELECT * FROM public.document_deletion_items WHERE operation_id = $1 AND status <> 'DELETED' ORDER BY id`,
    [op.id]
  );
  for (const item of pending.rows) {
    // Re-check Legal Hold and approval before every irreversible deletion.
    const c = await db.query(`SELECT legal_review_status FROM public.candidats WHERE ref = $1`, [op.candidate_ref]);
    const lrs = c.rows[0]?.legal_review_status;
    if (lrs === 'LEGAL_HOLD') return halt('Legal Hold activated during deletion; remaining objects were not deleted.');
    if (lrs !== 'APPROVED_FOR_DELETION') return halt('Deletion approval is no longer in force; remaining objects were not deleted.');

    let r: { success: boolean; error?: string };
    try {
      r = await deps.deleteObject(item.storage_key);
    } catch (e: any) {
      r = { success: false, error: e?.message || 'Storage deletion threw an error' };
    }
    if (r.success) {
      await db.query(
        `UPDATE public.document_deletion_items SET status = 'DELETED', attempts = attempts + 1, last_error = NULL, deleted_at = NOW() WHERE id = $1`,
        [item.id]
      );
    } else {
      await db.query(
        `UPDATE public.document_deletion_items SET status = 'FAILED', attempts = attempts + 1, last_error = $1 WHERE id = $2`,
        [r.error || 'S3 object deletion failed', item.id]
      );
    }
  }

  const failed = await db.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM public.document_deletion_items WHERE operation_id = $1 AND status <> 'DELETED'`,
    [op.id]
  );
  const failedCount = Number(failed.rows[0]?.n || 0);
  if (failedCount > 0) {
    await db.query(
      `UPDATE public.document_deletion_operations SET status = 'PARTIAL_FAILURE', last_error = $1, updated_at = NOW() WHERE id = $2`,
      [`${failedCount} storage object(s) not yet deleted`, op.id]
    );
    await audit(db, input.actor.label, 'Student Sensitive Document Purge', op.candidate_ref, 'Échec Partiel',
      `Operation ${op.id}: ${failedCount} S3 object(s) failed deletion. documents_purged remains FALSE. Retry required.`);
    return { status: 502, body: { ok: false, code: 'PARTIAL_FAILURE', operation_id: op.id, status: 'PARTIAL_FAILURE', failed_items: failedCount } };
  }

  return finalizeDeletionOperation(db, { operationId: op.id, actor: input.actor }, deps);
}

async function finalizeDeletionOperation(
  db: DBClient,
  input: { operationId: number; actor: RetentionActor },
  deps: RetentionDeps
): Promise<Result> {
  return deps.withTransaction(db, async (tx) => {
    const op = (await tx.query(`SELECT * FROM public.document_deletion_operations WHERE id = $1 FOR UPDATE`, [input.operationId])).rows[0];
    if (op.status === 'COMPLETED') return { status: 200, body: { ok: true, operation_id: op.id, status: 'COMPLETED', already_completed: true } };
    const cand = await lockCandidate(tx, op.candidate_ref);
    if (!cand) throw new Error(`RETENTION_FINALIZE_CANDIDATE_MISSING: ${op.candidate_ref}`);
    if (cand.legal_review_status !== 'APPROVED_FOR_DELETION') {
      await tx.query(
        `UPDATE public.document_deletion_operations SET status = 'HALTED_LEGAL_HOLD', last_error = $1, updated_at = NOW() WHERE id = $2`,
        ['Approval not in force at finalisation (Legal Hold or approval withdrawn).', op.id]
      );
      return { status: 423, body: { ok: false, code: 'LEGAL_HOLD_ACTIVE', operation_id: op.id, status: 'HALTED_LEGAL_HOLD' } };
    }
    const items = (await tx.query(`SELECT * FROM public.document_deletion_items WHERE operation_id = $1`, [op.id])).rows;
    if (items.some((i: any) => i.status !== 'DELETED')) {
      throw new Error('RETENTION_FINALIZE_UNVERIFIED_ITEMS');
    }
    const deletedKeys = new Set(items.map((i: any) => i.storage_key));
    const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

    // Sanitise candidate pieces (only keys confirmed deleted are removed; inline payloads are cleared)
    let pieces: any[] = [];
    try { pieces = JSON.parse(cand.pieces_json || '[]'); } catch { pieces = []; }
    const sanitizedPieces = (Array.isArray(pieces) ? pieces : []).map((p: any) => {
      if (p?.s3_key && !deletedKeys.has(String(p.s3_key))) return p;
      return { ...p, status: 'purged', meta: 'Document purgé (Politique de rétention)', data_base64: undefined, s3_url: undefined, s3_key: undefined, purged_at: nowIso };
    });

    // Sanitise accommodation attachments and revoke access tokens
    const accRows = (await tx.query(
      `SELECT id, ref, attachments_json FROM public.accommodation_requests WHERE student_ref = $1 OR LOWER(student_name) = LOWER($2)`,
      [cand.ref, cand.full_name || '']
    )).rows;
    for (const row of accRows) {
      let atts: any[] = [];
      try { atts = JSON.parse(row.attachments_json || '[]'); } catch { atts = []; }
      const sanitized = (Array.isArray(atts) ? atts : []).map((a: any) =>
        a?.s3_key && !deletedKeys.has(String(a.s3_key))
          ? a
          : { name: a?.name, type: a?.type, purged: true, purged_at: nowIso, status_note: '[SENSITIVE DOCUMENT PURGED UNDER LIEC RETENTION POLICY]' }
      );
      await tx.query(`UPDATE public.accommodation_requests SET attachments_json = $1 WHERE id = $2`, [JSON.stringify(sanitized), row.id]);
    }
    await tx.query(
      `UPDATE public.accommodation_access_tokens SET revoked = TRUE, revoked_at = CURRENT_TIMESTAMP, revoked_by = $1
       WHERE request_ref IN (SELECT ref FROM public.accommodation_requests WHERE student_ref = $2 OR LOWER(student_name) = LOWER($3))
          OR request_ref = $2`,
      [input.actor.label, cand.ref, cand.full_name || '']
    );

    const history = JSON.parse(cand.history_json || '[]');
    history.unshift({
      timestamp: nowIso.replace('T', ' ').substring(0, 19),
      author: input.actor.label,
      activity_type: 'SENSITIVE_DOCUMENTS_PURGED',
      details: `Sensitive documents permanently deleted (operation ${op.id}). Reason: ${op.trigger_reason}. ${items.length} storage object(s) verified deleted.`,
    });
    const upd = await tx.query(
      `UPDATE public.candidats SET documents_purged = TRUE, pieces_json = $1, history_json = $2
       WHERE ref = $3 AND documents_purged = FALSE AND legal_review_status = 'APPROVED_FOR_DELETION'`,
      [JSON.stringify(sanitizedPieces), JSON.stringify(history), cand.ref]
    );
    if ((upd.rowCount ?? 0) !== 1) throw new Error('RETENTION_FINALIZE_STATE_CHANGED');

    const filesDetail = items.map((i: any) => ({ name: i.item_name, key: i.storage_key, source: i.source, status: 'DELETED_S3' }));
    await tx.query(
      `INSERT INTO public.document_retention_logs (student_ref, student_name, trigger_reason, purged_by, purged_at,
         files_count, files_detail_json, storage_verification, status)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, $5, $6, 'SUCCESS_DELETED_FROM_S3', 'PURGED')`,
      [cand.ref, cand.full_name, op.trigger_reason, input.actor.label, items.length, JSON.stringify(filesDetail)]
    );
    const eventId = await deps.recordLifecycleEvent(tx, {
      candidateRef: cand.ref,
      eventType: 'RECORD_PURGED',
      actorEmail: input.actor.email,
      occurredAt: nowIso,
      note: `Documents purged under 11-month retention policy (${op.trigger_reason}).`,
      metadata: { deletion_operation_id: op.id, trigger_reason: op.trigger_reason, objects_deleted: items.length, approval: op.approval_snapshot_json || null },
      source: 'retention',
      idempotencyKey: `retention-purge-op-${op.id}`,
    });
    await audit(tx, input.actor.label, 'Student Sensitive Document Purge', cand.ref, 'Succès',
      `Operation ${op.id}: purged ${items.length} storage object(s). Trigger: ${op.trigger_reason}. Lifecycle event ${eventId}.`);
    await tx.query(
      `UPDATE public.document_deletion_operations SET status = 'COMPLETED', completed_at = NOW(), updated_at = NOW(), last_error = NULL WHERE id = $1`,
      [op.id]
    );
    return { status: 200, body: { ok: true, operation_id: op.id, status: 'COMPLETED', files_purged_count: items.length, event_id: eventId } };
  });
}
