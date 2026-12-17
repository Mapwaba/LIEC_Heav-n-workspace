/**
 * LIEC Heav'n — Complete Student Record Lifecycle Engine
 *
 * Implements:
 * - Two independent status dimensions: Admission Status (16 exact values) & Procedure Status (6 exact values)
 * - Event-driven server-side transition validation
 * - Dual AVI funding routes (Partner vs Parent-funded Admin-verified)
 * - Accommodation validation safeguards
 * - Visa appointment (initial + second post-appeal), decision & appeal workflows
 * - Case closure (Close complete / Close incomplete) with 5 closing codes & 5,000-char notes
 * - Closed-record read-only protection (only Section D Comments & Communications editable)
 * - Audited reopening with new 18-month retention clock
 * - DRC-only legal retention safeguards (Ordonnance-loi n° 23/010 Code du Numérique + OHADA AUDCIF Art. 24)
 */

export const ADMISSION_STATUSES = [
  'Qualified',
  'Webinaire in progress',
  'School admitted',
  'Awaiting school-fee deposit',
  'Campus France file submitted',
  'API obtained',
  'AVI Applied',
  'AVI Accepted',
  'AVI from parent',
  'Accommodation applied',
  'Accommodation validated',
  'Visa appointment scheduled',
  'Visa obtained',
  'Visa rejected',
  'Visa appeal',
  'Application rejected',
  'Dropped / cancelled',
] as const;

export type AdmissionStatus = (typeof ADMISSION_STATUSES)[number];

export const PROCEDURE_STATUSES = [
  'New',
  'In progress',
  'On hold',
  'Received',
  'Close complete',
  'Close incomplete',
] as const;

export type ProcedureStatus = (typeof PROCEDURE_STATUSES)[number];

export const CLOSING_CODES = [
  'Closed by advisor',
  'Closed duplicate',
  'Closed without follow-up',
  'Closed complete',
  'Closed incomplete',
] as const;

export type ClosingCode = (typeof CLOSING_CODES)[number];

export const RETENTION_STATUSES = [
  'ACTIVE',
  'ARCHIVED',
  'DUE_FOR_DELETION',
  'REQUIRES_LEGAL_REVIEW',
  'PURGED',
] as const;

export type RetentionStatus = (typeof RETENTION_STATUSES)[number];

export const LEGAL_REVIEW_STATUSES = [
  'REQUIRES_REVIEW',
  'APPROVED_FOR_DELETION',
  'LEGAL_HOLD',
] as const;

export type LegalReviewStatus = (typeof LEGAL_REVIEW_STATUSES)[number];

export type LifecycleEventType =
  | 'QUALIFIED'
  | 'WEBINAIRE_STARTED'
  | 'SCHOOL_ADMITTED'
  | 'AWAITING_SCHOOL_FEE_DEPOSIT'
  | 'SCHOOL_FEES_CONFIRMED'
  | 'CAMPUS_FRANCE_SUBMITTED'
  | 'API_OBTAINED'
  | 'AVI_APPLIED'
  | 'AVI_PARTNER_ACCEPTED'
  | 'AVI_PARENT_VALIDATED'
  | 'ACCOMMODATION_APPLIED'
  | 'ACCOMMODATION_VALIDATED'
  | 'VISA_APPOINTMENT_SCHEDULED'
  | 'VISA_OBTAINED'
  | 'VISA_RECEIVED_CONFIRMED'
  | 'VISA_REJECTED'
  | 'VISA_APPEAL_INITIATED'
  | 'VISA_APPEAL_SUCCEEDED'
  | 'VISA_APPEAL_FAILED'
  | 'APPLICATION_REJECTED'
  | 'DROPPED_CANCELLED'
  | 'CASE_CLOSED_COMPLETE'
  | 'CASE_CLOSED_INCOMPLETE'
  | 'CASE_CLOSED_ADMINISTRATIVE'
  | 'CASE_REOPENED'
  // Recorded by /api/retention only (D4). RECORD_ARCHIVED removed (Q2).
  | 'RETENTION_LEGAL_REVIEWED'
  | 'RECORD_PURGED';

export interface CandidateLifecycleRecord {
  ref?: string;
  admission_status?: string | null;
  procedure_status?: string | null;
  closure_status?: string | null;
  closing_code?: string | null;
  closing_notes?: string | null;
  closed_at?: string | null;
  reopened_at?: string | null;
  initial_consular_appointment_date?: string | null;
  second_consular_appointment_date?: string | null;
  visa_received_at?: string | null;
  retention_start_at?: string | null;
  archive_due_at?: string | null;
  deletion_due_at?: string | null;
  retention_status?: string | null;
  legal_review_status?: string | null;
  // Database-authoritative prerequisites (Q9 / D6)
  qualified_at?: string | null;
  registration_completed?: boolean | null;
  first_instalment_paid?: boolean | null;
  eligibility_confirmed?: boolean | null;
  prospect_eligibility_status?: string | null;
  // Partial reopening restriction (D1)
  reopened_for_correction?: boolean | null;
}

/** Controlled administrative closing codes for CASE_CLOSED_ADMINISTRATIVE (Q1 Option B). */
export const ADMIN_CLOSING_CODES = [
  'ADMIN_COMPLIANCE_CLOSURE',
  'DUPLICATE_RECORD',
  'WITHDRAWN_BY_ADMIN',
] as const;

export type AdminClosingCode = (typeof ADMIN_CLOSING_CODES)[number];

/** Closure events: each starts a new closure episode (D1). */
export const CLOSURE_EVENTS: readonly LifecycleEventType[] = [
  'CASE_CLOSED_COMPLETE',
  'CASE_CLOSED_INCOMPLETE',
  'CASE_CLOSED_ADMINISTRATIVE',
  'APPLICATION_REJECTED',
  'DROPPED_CANCELLED',
  'VISA_APPEAL_FAILED',
];

/** D5 approved classes. All other events keep their existing semantics. */
export const IDEMPOTENT_EVENTS: readonly LifecycleEventType[] = [
  'QUALIFIED',
  'SCHOOL_ADMITTED',
  'API_OBTAINED',
  'VISA_OBTAINED',
  'VISA_RECEIVED_CONFIRMED',
];
export const REPEATABLE_EVENTS: readonly LifecycleEventType[] = [
  'VISA_APPOINTMENT_SCHEDULED',
  'AVI_APPLIED',
  'ACCOMMODATION_APPLIED',
];
export const TERMINAL_EVENTS: readonly LifecycleEventType[] = [
  'CASE_CLOSED_COMPLETE',
  'CASE_CLOSED_INCOMPLETE',
  'CASE_CLOSED_ADMINISTRATIVE',
  'APPLICATION_REJECTED',
  'DROPPED_CANCELLED',
  'VISA_APPEAL_FAILED',
  'CASE_REOPENED',
  'VISA_APPEAL_INITIATED',
  'VISA_APPEAL_SUCCEEDED',
];

/** Lifecycle events that are recorded only by /api/retention, never submitted to the engine (D4). */
export const RETENTION_RECORDED_EVENTS = ['RETENTION_LEGAL_REVIEWED', 'RECORD_PURGED'] as const;

/**
 * For idempotent events: true when the record already reflects the event's target state,
 * so a repeated submission must be a no-op (no new event / audit rows).
 */
export function isIdempotentTargetReached(current: CandidateLifecycleRecord, event: LifecycleEventType): boolean {
  switch (event) {
    case 'QUALIFIED':
      return Boolean(current.qualified_at) && current.admission_status === 'Qualified';
    case 'SCHOOL_ADMITTED':
      return current.admission_status === 'School admitted';
    case 'API_OBTAINED':
      return current.admission_status === 'API obtained';
    case 'VISA_OBTAINED':
      return current.admission_status === 'Visa obtained';
    case 'VISA_RECEIVED_CONFIRMED':
      return current.admission_status === 'Visa obtained' && Boolean(current.visa_received_at);
    default:
      return false;
  }
}

export interface TransitionPayload {
  event: LifecycleEventType;
  actorEmail: string;
  actorRole: string; // 'admin' | 'secretary' | 'advisor' | 'avi' | 'finance'
  isAdmin: boolean;
  note?: string;
  // Qualification prerequisites
  eligibilityConfirmed?: boolean;
  registrationCompleted?: boolean;
  firstInstalmentVerified?: boolean;
  // AVI / Accommodation confirmations
  partnerConfirmed?: boolean;
  adminApproved?: boolean;
  parentCapacityVerified?: boolean;
  // Visa fields
  consularAppointmentDate?: string;
  visaReceivedConfirmed?: boolean;
  // Closure / Reopen fields
  closingCode?: string;
  closingNotes?: string;
  reopenReason?: string;
  now?: Date;
}

export interface TransitionResult {
  ok: boolean;
  error?: string;
  code?: string;
  missing?: string[];
  nextAdmissionStatus?: AdmissionStatus;
  nextProcedureStatus?: ProcedureStatus;
  updates?: Record<string, any>;
  eventRecord?: {
    event_type: LifecycleEventType;
    previous_admission_status: string | null;
    new_admission_status: string | null;
    previous_procedure_status: string | null;
    new_procedure_status: string | null;
    actor: string;
    occurred_at: string;
    note: string;
    metadata: Record<string, any>;
  };
}

export function isRecordClosed(record: CandidateLifecycleRecord): boolean {
  return (
    record.procedure_status === 'Close complete' ||
    record.procedure_status === 'Close incomplete' ||
    record.closure_status === 'CLOSED_COMPLETE' ||
    record.closure_status === 'CLOSED_INCOMPLETE' ||
    record.closure_status === 'CLOSED_ADMINISTRATIVE'
  );
}

/**
 * Reusable server-side guard for related-list endpoints (AVI, Accommodation, Documents, Activities).
 * Returns { closed: true, error } when the parent student record is Close complete or Close incomplete.
 */
export async function checkCandidateClosedInDb(
  db: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
  candidateRef?: string | null
): Promise<{ closed: boolean; error?: string }> {
  const ref = (candidateRef || '').trim();
  if (!ref) return { closed: false };
  const res = await db.query(
    'SELECT procedure_status, closure_status FROM public.candidats WHERE ref = $1',
    [ref]
  );
  if (res.rows.length > 0 && isRecordClosed(res.rows[0])) {
    return {
      closed: true,
      error: `Student record ${ref} is closed and read-only. Related-list mutations are blocked until an authorised Admin reopens the record.`,
    };
  }
  return { closed: false };
}

/**
 * Adds whole calendar months in UTC consistently.
 */
export function addMonthsUtc(baseDate: Date, months: number): Date {
  const d = new Date(baseDate.getTime());
  const targetMonth = d.getUTCMonth() + months;
  d.setUTCMonth(targetMonth);
  return d;
}

export interface RetentionCalculation {
  retention_start_at: string;
  archive_due_at: string;
  deletion_due_at: string;
  retention_status: RetentionStatus;
  legal_review_status: LegalReviewStatus;
  policy_rule: string;
  days_until_deletion: number;
}

/**
 * @deprecated Retired 2/7/18-month model (Owner decision D3). Not used operationally;
 * the authoritative policy is the 11-month document retention in src/lib/retentionPolicy.ts.
 * Kept exported only for historical reference.
 */
export function calculateRetentionSchedule(params: {
  outcome: 'APPLICATION_REJECTED' | 'DROPPED_CANCELLED' | 'CLOSE_COMPLETE' | 'CLOSE_INCOMPLETE';
  eventTimestamp: Date;
  legalReviewStatus?: LegalReviewStatus;
  now?: Date;
}): RetentionCalculation {
  const start = new Date(params.eventTimestamp.getTime());
  const now = params.now ? new Date(params.now.getTime()) : new Date();
  const legalStatus: LegalReviewStatus = params.legalReviewStatus || 'REQUIRES_REVIEW';

  let archiveDue: Date;
  let deletionDue: Date;
  let policyRule: string;

  if (params.outcome === 'APPLICATION_REJECTED' || params.outcome === 'DROPPED_CANCELLED') {
    // Archive immediately after authorised rejection/cancellation; 2-month retention
    archiveDue = new Date(start.getTime());
    deletionDue = addMonthsUtc(start, 2);
    policyRule =
      params.outcome === 'APPLICATION_REJECTED'
        ? 'Application rejected: Archive immediately, 2-month retention (DRC safeguard)'
        : 'Dropped / cancelled: Archive immediately, 2-month retention (DRC safeguard)';
  } else if (params.outcome === 'CLOSE_COMPLETE') {
    // 2-month retention from authorised Close complete (after actual visa receipt)
    archiveDue = addMonthsUtc(start, 2);
    deletionDue = addMonthsUtc(start, 2);
    policyRule = 'Close complete (post visa receipt): Archive & deletion eligible at 2 months (DRC safeguard)';
  } else {
    // Close incomplete (failed appeal OR advisor closure without appeal):
    // Archive after 7 months; 18-month deletion clock starts from closure date (NOT after 7m)
    archiveDue = addMonthsUtc(start, 7);
    deletionDue = addMonthsUtc(start, 18);
    policyRule = 'Close incomplete: Archive at 7 months, deletion eligible at 18 months from closure (DRC safeguard)';
  }

  const msPerDay = 86_400_000;
  const daysUntilDeletion = Math.ceil((deletionDue.getTime() - now.getTime()) / msPerDay);

  let retentionStatus: RetentionStatus = 'ACTIVE';
  if (now.getTime() >= deletionDue.getTime()) {
    retentionStatus = legalStatus === 'APPROVED_FOR_DELETION' ? 'DUE_FOR_DELETION' : 'REQUIRES_LEGAL_REVIEW';
  } else if (now.getTime() >= archiveDue.getTime()) {
    retentionStatus = 'ARCHIVED';
  }

  return {
    retention_start_at: start.toISOString(),
    archive_due_at: archiveDue.toISOString(),
    deletion_due_at: deletionDue.toISOString(),
    retention_status: retentionStatus,
    legal_review_status: legalStatus,
    policy_rule: policyRule,
    days_until_deletion: daysUntilDeletion,
  };
}

/**
 * DRC-Only Permanent Deletion Safeguard:
 * - Blocks permanent deletion if legal_review_status !== 'APPROVED_FOR_DELETION'
 * - Blocks PURGED state if any required S3/storage deletion failed
 * - Protects OHADA AUDCIF Art. 24 10-year financial records from deletion
 */
export function evaluatePermanentDeletionSafeguard(params: {
  record: CandidateLifecycleRecord;
  storageDeletionVerified: boolean;
  hasProtectedFinancialRecords?: boolean;
  now?: Date;
}): { allowed: boolean; reason?: string; resultingStatus: RetentionStatus } {
  const { record, storageDeletionVerified, hasProtectedFinancialRecords } = params;
  const now = params.now || new Date();

  if (!record.deletion_due_at) {
    return {
      allowed: false,
      reason: 'Deletion eligibility date is not established; record flagged for manual legal review.',
      resultingStatus: 'REQUIRES_LEGAL_REVIEW',
    };
  }

  if (now.getTime() < new Date(record.deletion_due_at).getTime()) {
    return {
      allowed: false,
      reason: 'Operational retention period has not yet elapsed.',
      resultingStatus: (record.retention_status as RetentionStatus) || 'ARCHIVED',
    };
  }

  if (record.legal_review_status !== 'APPROVED_FOR_DELETION') {
    return {
      allowed: false,
      reason:
        'DRC legal retention safeguard active: permanent deletion is blocked until legal_review_status is APPROVED_FOR_DELETION.',
      resultingStatus: 'REQUIRES_LEGAL_REVIEW',
    };
  }

  if (!storageDeletionVerified) {
    return {
      allowed: false,
      reason: 'Storage object deletion failed or is unverified; record cannot be declared PURGED.',
      resultingStatus: 'DUE_FOR_DELETION',
    };
  }

  if (hasProtectedFinancialRecords) {
    return {
      allowed: true,
      reason:
        'Personal profile eligible for anonymisation/purge; linked financial records remain retained for 10 years under OHADA AUDCIF Art. 24 (DRC).',
      resultingStatus: 'PURGED',
    };
  }

  return {
    allowed: true,
    resultingStatus: 'PURGED',
  };
}

/**
 * Server-side Event-Driven Lifecycle Transition Validator
 */
export function validateLifecycleTransition(
  current: CandidateLifecycleRecord,
  payload: TransitionPayload
): TransitionResult {
  const now = payload.now || new Date();
  const nowIso = now.toISOString();
  const prevAdm = current.admission_status || null;
  const prevProc = current.procedure_status || null;
  const closed = isRecordClosed(current);

  // Closed-record protection: ONLY CASE_REOPENED is permitted on a closed record
  if (closed && payload.event !== 'CASE_REOPENED') {
    return {
      ok: false,
      code: 'RECORD_CLOSED',
      error:
        'This student record is closed and read-only. Only Section D (Comments & Communications) is editable unless an authorised reopening is performed.',
    };
  }

  // Retention events are owned by /api/retention and are never applied through the engine (D4)
  if ((RETENTION_RECORDED_EVENTS as readonly string[]).includes(payload.event)) {
    return {
      ok: false,
      code: 'RETENTION_EVENT_NOT_SUPPORTED',
      error: 'Retention events are recorded exclusively by the retention service (/api/retention).',
    };
  }

  // Partial reopening (D1): a record reopened for correction must not advance its lifecycle.
  // Only a new closure is accepted until an approved unlock rule exists.
  if (!closed && current.reopened_for_correction && !CLOSURE_EVENTS.includes(payload.event)) {
    return {
      ok: false,
      code: 'REOPENED_FOR_CORRECTION',
      error:
        'This record was reopened for correction only. Lifecycle progression events are blocked; only a new closure may be recorded.',
    };
  }

  const buildSuccess = (
    nextAdm: AdmissionStatus | null,
    nextProc: ProcedureStatus | null,
    updates: Record<string, any> = {},
    metadata: Record<string, any> = {}
  ): TransitionResult => {
    const finalAdm = (nextAdm ?? prevAdm) as AdmissionStatus;
    const finalProc = (nextProc ?? prevProc ?? 'New') as ProcedureStatus;
    return {
      ok: true,
      nextAdmissionStatus: finalAdm,
      nextProcedureStatus: finalProc,
      updates: {
        admission_status: finalAdm,
        procedure_status: finalProc,
        ...updates,
      },
      eventRecord: {
        event_type: payload.event,
        previous_admission_status: prevAdm,
        new_admission_status: finalAdm,
        previous_procedure_status: prevProc,
        new_procedure_status: finalProc,
        actor: payload.actorEmail,
        occurred_at: nowIso,
        note: (payload.note || payload.closingNotes || payload.reopenReason || '').trim(),
        metadata,
      },
    };
  };

  switch (payload.event) {
    case 'QUALIFIED': {
      // Q9: all three qualification gates are verified server-side from database state,
      // never from client-supplied booleans. Eligibility is read from linked prospect's
      // eligibility_status ('Eligible') or candidats.eligibility_confirmed.
      const eligibilityServerConfirmed =
        current.eligibility_confirmed === true ||
        String(current.prospect_eligibility_status || '').trim().toLowerCase() === 'eligible';
      const missing: string[] = [];
      if (!eligibilityServerConfirmed) missing.push('eligibility_confirmed');
      if (current.registration_completed !== true) missing.push('registration_completed');
      if (current.first_instalment_paid !== true) missing.push('first_instalment_paid');
      if (missing.length > 0) {
        return {
          ok: false,
          code: 'PREREQUISITE_MISSING',
          missing,
          error:
            'Qualification requires eligibility confirmed, administrative registration completed and first instalment paid (registration and payment are verified from the student record).',
        };
      }
      return buildSuccess('Qualified', 'New', { qualified_at: nowIso });
    }

    case 'WEBINAIRE_STARTED': {
      // D6: database-authoritative prerequisites; client-supplied flags are ignored.
      const missing: string[] = [];
      if (current.first_instalment_paid !== true) missing.push('first_instalment_paid');
      if (!current.qualified_at) missing.push('qualified_at');
      if (missing.length > 0) {
        return {
          ok: false,
          code: 'PREREQUISITE_MISSING',
          missing,
          error: `Webinaire in progress requires a verified first instalment and a recorded qualification date (missing: ${missing.join(', ')}).`,
        };
      }
      return buildSuccess('Webinaire in progress', 'In progress');
    }

    case 'SCHOOL_ADMITTED': {
      // School admitted sets Procedure Status -> On hold while awaiting tuition deposit
      return buildSuccess('School admitted', 'On hold');
    }

    case 'AWAITING_SCHOOL_FEE_DEPOSIT': {
      // Awaiting school-fee deposit automatically sets Procedure Status -> On hold
      return buildSuccess('Awaiting school-fee deposit', 'On hold');
    }

    case 'SCHOOL_FEES_CONFIRMED': {
      if (prevAdm !== 'School admitted' && prevAdm !== 'Awaiting school-fee deposit') {
        return {
          ok: false,
          code: 'INVALID_STATE',
          error: 'School fees confirmation requires Admission Status to be School admitted or Awaiting school-fee deposit.',
        };
      }
      // Preserves Admission Status without overwriting it; moves Procedure Status -> 'In progress'
      return buildSuccess(prevAdm as AdmissionStatus, 'In progress', {}, { school_fees_confirmed: true });
    }

    case 'CAMPUS_FRANCE_SUBMITTED': {
      return buildSuccess('Campus France file submitted', 'In progress');
    }

    case 'API_OBTAINED': {
      return buildSuccess('API obtained', 'In progress');
    }

    case 'AVI_APPLIED': {
      return buildSuccess('AVI Applied', 'In progress');
    }

    case 'AVI_PARTNER_ACCEPTED': {
      if (!payload.partnerConfirmed) {
        return {
          ok: false,
          code: 'PARTNER_CONFIRMATION_REQUIRED',
          error: 'AVI Accepted requires verified partner confirmation. Sending an AVI application alone is insufficient.',
        };
      }
      return buildSuccess('AVI Accepted', 'In progress', {}, { avi_route: 'partner' });
    }

    case 'AVI_PARENT_VALIDATED': {
      if (!payload.isAdmin) {
        return {
          ok: false,
          code: 'FORBIDDEN',
          error: 'Only an authorised Admin may validate parent-funded AVI capacity.',
        };
      }
      if (!payload.parentCapacityVerified) {
        return {
          ok: false,
          code: 'PARENT_VERIFICATION_REQUIRED',
          error: 'Admin verification of parent financial capacity is mandatory before setting AVI from parent.',
        };
      }
      return buildSuccess('AVI from parent', 'In progress', {}, { avi_route: 'parent' });
    }

    case 'ACCOMMODATION_APPLIED': {
      return buildSuccess('Accommodation applied', 'In progress');
    }

    case 'ACCOMMODATION_VALIDATED': {
      if (!payload.partnerConfirmed && !(payload.isAdmin && payload.adminApproved)) {
        return {
          ok: false,
          code: 'CONFIRMATION_REQUIRED',
          error:
            'Accommodation validated requires explicit partner confirmation or authorised Admin approval. Sending a request alone is insufficient.',
        };
      }
      return buildSuccess('Accommodation validated', 'In progress');
    }

    case 'VISA_APPOINTMENT_SCHEDULED': {
      const apptDate = (payload.consularAppointmentDate || '').trim();
      if (!apptDate) {
        return {
          ok: false,
          code: 'APPOINTMENT_DATE_REQUIRED',
          error: 'A consular appointment date in Section C is mandatory before setting Visa appointment scheduled.',
        };
      }
      const isSecond = prevAdm === 'Visa appeal' || Boolean(current.initial_consular_appointment_date);
      const updates: Record<string, any> = isSecond
        ? { second_consular_appointment_date: apptDate }
        : { initial_consular_appointment_date: apptDate };
      return buildSuccess('Visa appointment scheduled', 'In progress', updates, {
        appointment_slot: isSecond ? 'second' : 'initial',
        consular_appointment_date: apptDate,
      });
    }

    case 'VISA_OBTAINED': {
      // Does NOT automatically close the case!
      return buildSuccess('Visa obtained', prevProc === 'On hold' ? 'In progress' : (prevProc as ProcedureStatus) || 'In progress');
    }

    case 'VISA_RECEIVED_CONFIRMED': {
      if (prevAdm !== 'Visa obtained') {
        return {
          ok: false,
          code: 'INVALID_STATE',
          error: 'Actual visa receipt can only be confirmed when Admission Status is Visa obtained.',
        };
      }
      return buildSuccess('Visa obtained', 'Received', { visa_received_at: nowIso });
    }

    case 'VISA_REJECTED': {
      return buildSuccess('Visa rejected', 'In progress');
    }

    case 'VISA_APPEAL_INITIATED': {
      if (prevAdm !== 'Visa rejected') {
        return {
          ok: false,
          code: 'APPEAL_STATE_CONFLICT',
          error: 'A visa appeal can only be initiated after Visa rejected.',
        };
      }
      return buildSuccess('Visa appeal', 'In progress');
    }

    case 'VISA_APPEAL_SUCCEEDED': {
      if (prevAdm !== 'Visa appeal') {
        return {
          ok: false,
          code: 'APPEAL_STATE_CONFLICT',
          error: 'Appeal success requires Admission Status to be Visa appeal.',
        };
      }
      const secondDate = (payload.consularAppointmentDate || '').trim();
      if (!secondDate) {
        return {
          ok: false,
          code: 'SECOND_APPOINTMENT_DATE_REQUIRED',
          error: 'A second consular appointment date is mandatory after a successful appeal (initial appointment date is preserved).',
        };
      }
      return buildSuccess(
        'Visa appointment scheduled',
        'In progress',
        { second_consular_appointment_date: secondDate },
        { appeal_outcome: 'succeeded', second_consular_appointment_date: secondDate }
      );
    }

    case 'VISA_APPEAL_FAILED':
    case 'CASE_CLOSED_INCOMPLETE': {
      const code = (payload.closingCode || '').trim();
      const notes = (payload.closingNotes || '').trim();
      if (!CLOSING_CODES.includes(code as ClosingCode)) {
        return {
          ok: false,
          code: 'CLOSING_CODE_REQUIRED',
          error: `A valid closing code is required (${CLOSING_CODES.join(', ')}).`,
        };
      }
      if (!notes || notes.length > 5000) {
        return {
          ok: false,
          code: 'CLOSING_NOTES_INVALID',
          error: 'Closing notes are mandatory and must not exceed 5,000 characters.',
        };
      }
      return buildSuccess(
        prevAdm as AdmissionStatus,
        'Close incomplete',
        {
          closure_status: 'CLOSED_INCOMPLETE',
          closing_code: code,
          closing_notes: notes,
          closure_note: notes,
          closed_by: payload.actorEmail,
          closed_at: nowIso,
          reopened_for_correction: false,
        },
        { closure_status: 'CLOSED_INCOMPLETE', closing_code: code, appeal_failed: payload.event === 'VISA_APPEAL_FAILED' }
      );
    }

    case 'CASE_CLOSED_COMPLETE': {
      if (prevAdm !== 'Visa obtained') {
        return {
          ok: false,
          code: 'VISA_NOT_OBTAINED',
          error: 'Close complete requires Admission Status to be Visa obtained.',
        };
      }
      if (!current.visa_received_at && !payload.visaReceivedConfirmed) {
        return {
          ok: false,
          code: 'VISA_RECEIPT_REQUIRED',
          error: 'Actual visa receipt by the student must be confirmed before closing the case as Close complete.',
        };
      }
      const code = (payload.closingCode || '').trim();
      const notes = (payload.closingNotes || '').trim();
      if (!CLOSING_CODES.includes(code as ClosingCode)) {
        return {
          ok: false,
          code: 'CLOSING_CODE_REQUIRED',
          error: `A valid closing code is required (${CLOSING_CODES.join(', ')}).`,
        };
      }
      if (!notes || notes.length > 5000) {
        return {
          ok: false,
          code: 'CLOSING_NOTES_INVALID',
          error: 'Closing notes are mandatory and must not exceed 5,000 characters.',
        };
      }
      return buildSuccess(
        'Visa obtained',
        'Close complete',
        {
          closure_status: 'CLOSED_COMPLETE',
          visa_received_at: current.visa_received_at || nowIso,
          closing_code: code,
          closing_notes: notes,
          closure_note: notes,
          closed_by: payload.actorEmail,
          closed_at: nowIso,
          reopened_for_correction: false,
        },
        { closure_status: 'CLOSED_COMPLETE', closing_code: code }
      );
    }

    case 'APPLICATION_REJECTED': {
      const closingCode = payload.closingCode || 'Closed by advisor';
      return buildSuccess(
        'Application rejected',
        'Close incomplete',
        {
          closure_status: 'CLOSED_INCOMPLETE',
          closing_code: closingCode,
          closing_notes: (payload.closingNotes || payload.note || 'Application rejected').slice(0, 5000),
          closed_by: payload.actorEmail,
          closed_at: nowIso,
          reopened_for_correction: false,
        },
        { closure_status: 'CLOSED_INCOMPLETE', closing_code: closingCode }
      );
    }

    case 'DROPPED_CANCELLED': {
      const closingCode = payload.closingCode || 'Closed without follow-up';
      return buildSuccess(
        'Dropped / cancelled',
        'Close incomplete',
        {
          closure_status: 'CLOSED_INCOMPLETE',
          closing_code: closingCode,
          closing_notes: (payload.closingNotes || payload.note || 'Dropped / cancelled').slice(0, 5000),
          closed_by: payload.actorEmail,
          closed_at: nowIso,
          reopened_for_correction: false,
        },
        { closure_status: 'CLOSED_INCOMPLETE', closing_code: closingCode }
      );
    }

    case 'CASE_CLOSED_ADMINISTRATIVE': {
      if (!payload.isAdmin) {
        return {
          ok: false,
          code: 'FORBIDDEN',
          error: 'Forbidden: Only authorised Admin users may execute an administrative closure.',
        };
      }
      const adminCode = (payload.closingCode || '').trim();
      if (!(ADMIN_CLOSING_CODES as readonly string[]).includes(adminCode)) {
        return {
          ok: false,
          code: 'ADMIN_CLOSING_CODE_REQUIRED',
          error: `A controlled administrative closing code is required (${ADMIN_CLOSING_CODES.join(', ')}).`,
        };
      }
      const adminNotes = (payload.closingNotes || payload.note || '').trim();
      if (adminNotes.length < 10) {
        return {
          ok: false,
          code: 'CLOSING_NOTES_REQUIRED',
          error: 'Explanatory administrative closure notes (minimum 10 characters) are required.',
        };
      }
      return buildSuccess(
        prevAdm as AdmissionStatus,
        'Close incomplete',
        {
          closure_status: 'CLOSED_ADMINISTRATIVE',
          closing_code: adminCode,
          closing_notes: adminNotes.slice(0, 5000),
          closure_note: adminNotes.slice(0, 5000),
          closed_by: payload.actorEmail,
          closed_at: nowIso,
          reopened_for_correction: false,
        },
        {
          closure_status: 'CLOSED_ADMINISTRATIVE',
          closing_code: adminCode,
          administrative_closure: true,
        }
      );
    }

    case 'CASE_REOPENED': {
      if (!payload.isAdmin) {
        return {
          ok: false,
          code: 'FORBIDDEN',
          error: 'Forbidden: Only authorised Admin users may reopen a closed student record.',
        };
      }
      if (!closed) {
        return {
          ok: false,
          code: 'RECORD_NOT_CLOSED',
          error: 'Only closed records (Close complete or Close incomplete) may be reopened.',
        };
      }
      const reason = (payload.reopenReason || '').trim();
      if (reason.length < 10) {
        return {
          ok: false,
          code: 'REOPEN_REASON_REQUIRED',
          error: 'A documented reopening reason (minimum 10 characters) is required.',
        };
      }
      // D1 partial reopen: admission_status unchanged, record opened for correction only.
      // Q5: current closing notes/code are cleared; the original closure is preserved in history
      // (the original closure event row plus this event's metadata).
      return buildSuccess(
        prevAdm as AdmissionStatus,
        'In progress',
        {
          closure_status: null,
          closing_code: null,
          closing_notes: null,
          closure_note: null,
          reopened_by: payload.actorEmail,
          reopened_at: nowIso,
          reopen_reason: reason,
          reopened_for_correction: true,
        },
        {
          previous_closed_at: current.closed_at || null,
          previous_closed_by: (current as any).closed_by || null,
          previous_closure_status: current.closure_status || null,
          previous_closing_code: current.closing_code || null,
          previous_closing_notes: current.closing_notes || null,
          previous_procedure_status: prevProc,
          reopen_reason: reason,
        }
      );
    }

    default:
      return {
        ok: false,
        code: 'UNKNOWN_EVENT',
        error: `Unsupported lifecycle event: ${payload.event}`,
      };
  }
}

/**
 * Safely maps legacy candidate statuses without guessing or destroying history.
 * Unambiguous historical evidence maps to the corresponding lifecycle status;
 * empty or uncertain legacy statuses return NULL and needs_manual_review = true
 * so existing records NEVER receive invented Qualified / New statuses.
 */
export function mapLegacyCandidateStatuses(legacy: {
  statut?: string | null;
  closure_status?: string | null;
}): {
  admission_status: AdmissionStatus | null;
  procedure_status: ProcedureStatus | null;
  needs_manual_review: boolean;
} {
  const s = (legacy.statut || '').trim().toLowerCase();
  let admission: AdmissionStatus | null = null;
  let needsReview = false;

  if (!s) {
    needsReview = true;
  } else if (s.includes('visa obtenu') || s.includes('visa obtained')) admission = 'Visa obtained';
  else if (s.includes('visa refus') || s.includes('visa reject')) admission = 'Visa rejected';
  else if (s.includes('recours') || s.includes('appeal')) admission = 'Visa appeal';
  else if (s.includes('rdv') || s.includes('appointment')) admission = 'Visa appointment scheduled';
  else if (s.includes('logement valid') || s.includes('accommodation valid')) admission = 'Accommodation validated';
  else if (s.includes('logement') || s.includes('accommodation')) admission = 'Accommodation applied';
  else if (s.includes('avi parent') || s.includes('from parent')) admission = 'AVI from parent';
  else if (s.includes('avi accept') || s.includes('avi valid')) admission = 'AVI Accepted';
  else if (s.includes('avi')) admission = 'AVI Applied';
  else if (s.includes('api')) admission = 'API obtained';
  else if (s.includes('campus france')) admission = 'Campus France file submitted';
  else if (s.includes('admis') || s.includes('school admitted')) admission = 'School admitted';
  else if (s.includes('webinaire') || s.includes('prépa') || s.includes('prepa')) admission = 'Webinaire in progress';
  else if (s.includes('rejet') || s.includes('rejected')) admission = 'Application rejected';
  else if (s.includes('abandon') || s.includes('drop') || s.includes('annul')) admission = 'Dropped / cancelled';
  else if (s.includes('qualif')) admission = 'Qualified';
  else needsReview = true;

  let procedure: ProcedureStatus | null = null;
  if (legacy.closure_status === 'CLOSED_COMPLETE') procedure = 'Close complete';
  else if (legacy.closure_status === 'CLOSED_INCOMPLETE') procedure = 'Close incomplete';
  else if (admission === 'Qualified') procedure = 'New';
  else if (admission !== null) procedure = 'In progress';
  else needsReview = true;

  return { admission_status: admission, procedure_status: procedure, needs_manual_review: needsReview };
}
