import { createHash } from 'node:crypto';
import type { DBClient } from './db';
import type {
  LifecycleEventType,
  CandidateLifecycleRecord,
  TransitionPayload,
  TransitionResult,
} from './studentLifecycle';

/**
 * Engine dependencies are injected so this module has no runtime relative imports
 * (keeps it executable from the isolated PGlite test harness).
 */
export interface LifecycleTxDeps {
  validateLifecycleTransition: (current: CandidateLifecycleRecord, payload: TransitionPayload) => TransitionResult;
  isRecordClosed: (record: CandidateLifecycleRecord) => boolean;
  isIdempotentTargetReached?: (current: CandidateLifecycleRecord, event: LifecycleEventType) => boolean;
  closureEvents?: readonly string[];
  idempotentEvents?: readonly string[];
}

export interface LifecycleTxInput {
  ref: string;
  event: LifecycleEventType;
  actorEmail: string;
  actorRole: string;
  isAdmin: boolean;
  body: Record<string, any>;
  /** Client-supplied Idempotency-Key (one per user action). Optional. */
  idempotencyKey?: string | null;
}

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;

/** HTTP status for engine rejection codes. Conflicts and repeated terminal operations are 409 (Q8). */
export function statusForLifecycleCode(code?: string): number {
  switch (code) {
    case 'FORBIDDEN':
      return 403;
    case 'RECORD_CLOSED':
    case 'RECORD_NOT_CLOSED':
    case 'APPEAL_STATE_CONFLICT':
    case 'REOPENED_FOR_CORRECTION':
    case 'IDEMPOTENCY_KEY_CONFLICT':
      return 409;
    default:
      return 400;
  }
}

/** Stable SHA-256 of the semantic request (event + body with sorted keys). */
export function computeRequestHash(event: string, body: Record<string, any>): string {
  const canonical = (value: any): any => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
      return Object.keys(value)
        .sort()
        .reduce((acc: Record<string, any>, k) => {
          if (value[k] !== undefined) acc[k] = canonical(value[k]);
          return acc;
        }, {});
    }
    return value;
  };
  return createHash('sha256').update(JSON.stringify({ event, body: canonical(body || {}) })).digest('hex');
}

export interface RecordLifecycleEventInput {
  candidateRef: string;
  eventType: string;
  previousAdmissionStatus?: string | null;
  newAdmissionStatus?: string | null;
  previousProcedureStatus?: string | null;
  newProcedureStatus?: string | null;
  actorEmail: string;
  occurredAt?: string;
  note?: string | null;
  metadata?: Record<string, any>;
  episodeNo?: number | null;
  idempotencyKey?: string | null;
  requestHash?: string | null;
  source?: string;
  provenance?: Record<string, any> | null;
  supersedesEventId?: number | null;
}

/**
 * Shared transactional lifecycle-event writer (used by the lifecycle engine and /api/retention).
 * Must be called inside withTransaction(); any failure aborts the caller's transaction.
 */
export async function recordLifecycleEvent(tx: DBClient, e: RecordLifecycleEventInput): Promise<number> {
  const res = await tx.query<{ id: number }>(
    `INSERT INTO public.student_lifecycle_events (
       candidate_ref, event_type,
       previous_admission_status, new_admission_status,
       previous_procedure_status, new_procedure_status,
       actor_email, occurred_at, note, metadata_json,
       episode_no, idempotency_key, request_hash, source, provenance_json, supersedes_event_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     RETURNING id`,
    [
      e.candidateRef,
      e.eventType,
      e.previousAdmissionStatus ?? null,
      e.newAdmissionStatus ?? null,
      e.previousProcedureStatus ?? null,
      e.newProcedureStatus ?? null,
      e.actorEmail,
      e.occurredAt || new Date().toISOString(),
      e.note ?? null,
      JSON.stringify(e.metadata || {}),
      e.episodeNo ?? null,
      e.idempotencyKey ?? null,
      e.requestHash ?? null,
      e.source || 'lifecycle',
      e.provenance ? JSON.stringify(e.provenance) : null,
      e.supersedesEventId ?? null,
    ]
  );
  return res.rows[0].id;
}

/**
 * Allocates the closure episode number inside the candidate's locked transaction.
 * Closure events open a new episode (max + 1); a reopening belongs to the latest episode.
 */
async function allocateEpisodeNo(
  tx: DBClient,
  ref: string,
  event: string,
  closureEvents: readonly string[]
): Promise<number | null> {
  const isClosure = closureEvents.includes(event);
  if (!isClosure && event !== 'CASE_REOPENED') return null;
  const r = await tx.query<{ max_ep: number | null }>(
    `SELECT MAX(episode_no) AS max_ep FROM public.student_lifecycle_events WHERE candidate_ref = $1`,
    [ref]
  );
  const maxEp = Number(r.rows[0]?.max_ep || 0);
  if (isClosure) return maxEp + 1;
  return maxEp > 0 ? maxEp : null;
}

export async function executeLifecycleTransaction(
  tx: DBClient,
  input: LifecycleTxInput,
  deps: LifecycleTxDeps
) {
  const { validateLifecycleTransition, isRecordClosed } = deps;
  const closureEvents = deps.closureEvents || [];
  const idempotentEvents = deps.idempotentEvents || [];
  const { ref, event, actorEmail, actorRole, isAdmin, body } = input;
  const idempotencyKey = (input.idempotencyKey || '').trim() || null;

  if (idempotencyKey && !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
    return {
      status: 400,
      body: { ok: false, code: 'IDEMPOTENCY_KEY_INVALID', error: 'Idempotency-Key must be 8-128 characters [A-Za-z0-9_.:-].' },
    };
  }

  // Row lock serialises concurrent transitions for this candidate.
  const candRes = await tx.query('SELECT * FROM public.candidats WHERE ref = $1 FOR UPDATE', [ref]);
  if (candRes.rows.length === 0) {
    return { status: 404, body: { error: `Candidate ${ref} not found` } };
  }
  const cand = candRes.rows[0];
  const requestHash = computeRequestHash(event, body || {});

  // Same-key replay: identical payload -> replay; different payload -> explicit conflict.
  if (idempotencyKey) {
    const prior = await tx.query<{ id: number; request_hash: string | null; event_type: string }>(
      `SELECT id, request_hash, event_type FROM public.student_lifecycle_events
       WHERE candidate_ref = $1 AND idempotency_key = $2`,
      [ref, idempotencyKey]
    );
    if (prior.rows.length > 0) {
      const p = prior.rows[0];
      if (p.request_hash === requestHash) {
        return {
          status: 200,
          body: {
            ok: true,
            replayed: true,
            ref,
            event_id: p.id,
            admission_status: cand.admission_status ?? null,
            procedure_status: cand.procedure_status ?? null,
            closure_status: cand.closure_status ?? null,
            is_closed: isRecordClosed(cand),
          },
        };
      }
      return {
        status: 409,
        body: {
          ok: false,
          code: 'IDEMPOTENCY_KEY_CONFLICT',
          error: 'This Idempotency-Key was already used for a different request.',
        },
      };
    }
  }

  // Idempotent class: target already reached -> no-op, nothing written.
  // Never short-circuit while reopened_for_correction is active so partial-reopening
  // consistently rejects unrelated lifecycle events with 409 REOPENED_FOR_CORRECTION_ONLY.
  if (
    idempotentEvents.includes(event) &&
    !isRecordClosed(cand) &&
    !cand.reopened_for_correction &&
    deps.isIdempotentTargetReached &&
    deps.isIdempotentTargetReached(cand, event)
  ) {
    return {
      status: 200,
      body: {
        ok: true,
        no_op: true,
        ref,
        admission_status: cand.admission_status ?? null,
        procedure_status: cand.procedure_status ?? null,
        closure_status: cand.closure_status ?? null,
        is_closed: isRecordClosed(cand),
      },
    };
  }

  // Q9: For QUALIFIED, resolve trusted server-side eligibility from linked prospect (if any).
  // Deduplicates by prospect id so matching via both prospect_id and converted_candidate_ref
  // counts as one unique prospect; >1 distinct prospects fail closed with 409 AMBIGUOUS_PROSPECT_LINK.
  if (event === 'QUALIFIED' && cand.prospect_eligibility_status === undefined) {
    const hasProspects = await tx.query<{ exists: boolean }>(
      `SELECT to_regclass('public.prospects') IS NOT NULL AS exists`
    );
    if (hasProspects.rows[0]?.exists) {
      const pRes = await tx.query<{ id: number; eligibility_status: string | null }>(
        `SELECT DISTINCT id, eligibility_status FROM public.prospects
         WHERE ($1::int IS NOT NULL AND id = $1::int)
            OR converted_candidate_ref = $2
         ORDER BY id ASC`,
        [cand.prospect_id ?? null, ref]
      );
      if (pRes.rows.length > 1) {
        return {
          status: 409,
          body: {
            ok: false,
            code: 'AMBIGUOUS_PROSPECT_LINK',
            error: 'Multiple prospect records match this candidate; qualification cannot proceed until the link is resolved.',
            matching_prospect_ids: pRes.rows.map((r) => r.id),
          },
        };
      }
      if (pRes.rows.length === 1) {
        cand.prospect_eligibility_status = pRes.rows[0].eligibility_status ?? null;
      }
    }
  }

  const validation = validateLifecycleTransition(cand, {
    event,
    actorEmail,
    actorRole,
    isAdmin,
    note: body.note,
    eligibilityConfirmed: Boolean(body.eligibilityConfirmed),
    // registrationCompleted / firstInstalmentVerified are no longer authoritative (Q9, D6):
    // the engine reads registration_completed, first_instalment_paid and qualified_at from the record.
    registrationCompleted: Boolean(body.registrationCompleted),
    firstInstalmentVerified: Boolean(body.firstInstalmentVerified),
    partnerConfirmed: Boolean(body.partnerConfirmed),
    adminApproved: Boolean(body.adminApproved),
    parentCapacityVerified: Boolean(body.parentCapacityVerified),
    consularAppointmentDate: body.consularAppointmentDate,
    visaReceivedConfirmed: Boolean(body.visaReceivedConfirmed),
    closingCode: body.closingCode,
    closingNotes: body.closingNotes,
    reopenReason: body.reopenReason,
  });

  if (!validation.ok || !validation.updates || !validation.eventRecord) {
    return {
      status: statusForLifecycleCode(validation.code),
      body: {
        ok: false,
        error: validation.error || 'Lifecycle transition rejected',
        code: validation.code,
        ...(validation.missing ? { missing: validation.missing } : {}),
      },
    };
  }

  const u = validation.updates;
  const ev = validation.eventRecord;
  const isReopen = event === 'CASE_REOPENED';

  const history = JSON.parse(cand.history_json || '[]');
  history.unshift({
    timestamp: ev.occurred_at.replace('T', ' ').substring(0, 19),
    action: `Lifecycle: ${ev.event_type} (${ev.new_admission_status} / ${ev.new_procedure_status})`,
    actor: ev.actor,
    note: ev.note,
  });

  const updateRes = await tx.query(
    `UPDATE public.candidats
     SET admission_status = $1,
         procedure_status = $2,
         initial_consular_appointment_date = COALESCE($3, initial_consular_appointment_date),
         second_consular_appointment_date = COALESCE($4, second_consular_appointment_date),
         visa_received_at = COALESCE($5, visa_received_at),
         closure_status = CASE WHEN $17 = 'CASE_REOPENED' THEN NULL ELSE COALESCE($6, closure_status) END,
         closing_code = CASE WHEN $17 = 'CASE_REOPENED' THEN NULL ELSE COALESCE($7, closing_code) END,
         closing_notes = CASE WHEN $17 = 'CASE_REOPENED' THEN NULL ELSE COALESCE($8, closing_notes) END,
         closure_note = CASE WHEN $17 = 'CASE_REOPENED' THEN NULL ELSE COALESCE($8, closure_note) END,
         closed_by = COALESCE($9, closed_by),
         closed_at = COALESCE($10, closed_at),
         reopened_by = COALESCE($11, reopened_by),
         reopened_at = COALESCE($12, reopened_at),
         reopen_reason = COALESCE($13, reopen_reason),
         qualified_at = COALESCE($14, qualified_at),
         reopened_for_correction = COALESCE($15, reopened_for_correction),
         archive_due_at = CASE WHEN $17 = 'CASE_REOPENED' THEN NULL ELSE archive_due_at END,
         deletion_due_at = CASE WHEN $17 = 'CASE_REOPENED' THEN NULL ELSE deletion_due_at END,
         history_json = $16
     WHERE ref = $18
       AND (
         $17 <> 'CASE_REOPENED'
         OR procedure_status IN ('Close complete', 'Close incomplete')
         OR closure_status IN ('CLOSED_COMPLETE', 'CLOSED_INCOMPLETE', 'CLOSED_ADMINISTRATIVE')
       )`,
    [
      u.admission_status,
      u.procedure_status,
      u.initial_consular_appointment_date ?? null,
      u.second_consular_appointment_date ?? null,
      u.visa_received_at ?? null,
      u.closure_status ?? null,
      u.closing_code ?? null,
      u.closing_notes ?? null,
      u.closed_by ?? null,
      u.closed_at ?? null,
      u.reopened_by ?? null,
      u.reopened_at ?? null,
      u.reopen_reason ?? null,
      u.qualified_at ?? null,
      typeof u.reopened_for_correction === 'boolean' ? u.reopened_for_correction : null,
      JSON.stringify(history),
      event,
      ref,
    ]
  );

  if ((updateRes.rowCount ?? 0) !== 1) {
    if (isReopen) {
      return {
        status: 409,
        body: {
          ok: false,
          code: 'RECORD_NOT_CLOSED',
          error: `Candidate ${ref} is already open or was modified concurrently.`,
        },
      };
    }
    throw new Error(`LIFECYCLE_UPDATE_ROWCOUNT_MISMATCH: Expected 1 row updated for ${ref}, got ${updateRes.rowCount ?? 0}.`);
  }

  const episodeNo = await allocateEpisodeNo(tx, ref, event, closureEvents);

  const eventId = await recordLifecycleEvent(tx, {
    candidateRef: ref,
    eventType: ev.event_type,
    previousAdmissionStatus: ev.previous_admission_status,
    newAdmissionStatus: ev.new_admission_status,
    previousProcedureStatus: ev.previous_procedure_status,
    newProcedureStatus: ev.new_procedure_status,
    actorEmail: ev.actor,
    occurredAt: ev.occurred_at,
    note: ev.note,
    metadata: ev.metadata || {},
    episodeNo,
    idempotencyKey,
    requestHash,
    source: 'lifecycle',
  });

  // Mandatory transactional audit log (no .catch() — failure aborts & rolls back transaction)
  await tx.query(
    `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details)
     VALUES ($1, $2, $3, 'Succès', $4)`,
    [
      ev.actor,
      `STUDENT_LIFECYCLE_${ev.event_type}`,
      ref,
      JSON.stringify({
        lifecycle_event_id: eventId,
        episode_no: episodeNo,
        previous_admission_status: ev.previous_admission_status,
        new_admission_status: ev.new_admission_status,
        previous_procedure_status: ev.previous_procedure_status,
        new_procedure_status: ev.new_procedure_status,
        note: ev.note,
      }),
    ]
  );

  const persistedClosureStatus = isReopen ? null : (u.closure_status ?? cand.closure_status ?? null);
  return {
    status: 200,
    body: {
      ok: true,
      ref,
      event_id: eventId,
      episode_no: episodeNo,
      admission_status: u.admission_status,
      procedure_status: u.procedure_status,
      closure_status: persistedClosureStatus,
      is_closed: isRecordClosed({
        procedure_status: u.procedure_status,
        closure_status: persistedClosureStatus,
      }),
      event: ev,
    },
  };
}

/**
 * Q10 auditable correction: history rows are never updated or deleted. A correction is a new
 * EVENT_CORRECTION row referencing the original via supersedes_event_id. Admin only.
 */
export async function recordCorrectionEvent(
  tx: DBClient,
  input: { ref: string; originalEventId: number; actorEmail: string; isAdmin: boolean; reason: string; correction: Record<string, any> }
) {
  if (!input.isAdmin) {
    return { status: 403, body: { ok: false, code: 'FORBIDDEN', error: 'Only an authorised Admin may record a lifecycle correction.' } };
  }
  const reason = (input.reason || '').trim();
  if (reason.length < 10) {
    return { status: 400, body: { ok: false, code: 'CORRECTION_REASON_REQUIRED', error: 'A correction reason of at least 10 characters is required.' } };
  }
  const orig = await tx.query<{ id: number; candidate_ref: string; event_type: string }>(
    `SELECT id, candidate_ref, event_type FROM public.student_lifecycle_events WHERE id = $1`,
    [input.originalEventId]
  );
  if (orig.rows.length === 0 || orig.rows[0].candidate_ref !== input.ref) {
    return { status: 404, body: { ok: false, code: 'EVENT_NOT_FOUND', error: 'Original lifecycle event not found for this candidate.' } };
  }
  const id = await recordLifecycleEvent(tx, {
    candidateRef: input.ref,
    eventType: 'EVENT_CORRECTION',
    actorEmail: input.actorEmail,
    note: reason,
    metadata: { corrected_event_type: orig.rows[0].event_type, correction: input.correction || {} },
    source: 'correction',
    supersedesEventId: input.originalEventId,
  });
  await tx.query(
    `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details) VALUES ($1, 'STUDENT_LIFECYCLE_EVENT_CORRECTION', $2, 'Succès', $3)`,
    [input.actorEmail, input.ref, JSON.stringify({ correction_event_id: id, supersedes_event_id: input.originalEventId, reason })]
  );
  return { status: 200, body: { ok: true, ref: input.ref, correction_event_id: id, supersedes_event_id: input.originalEventId } };
}
