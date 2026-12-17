/**
 * LIEC Heav'n — authoritative document retention policy (Owner decisions D3, Q3, Q4, Q7).
 * Pure functions only (no I/O, no imports) so they can be unit-tested in isolation.
 *
 * - Standard purge eligibility: 11 calendar months after qualified_at (UTC), clamped to the
 *   last day of the target month when the source day does not exist (Q7).
 * - No qualified_at -> no standard eligibility.
 * - Early purge eligibility: admission_status = 'Visa obtained' AND visa_received_at IS NOT NULL (Q3).
 * - Deletion requires explicit approval: legal_review_status = 'APPROVED_FOR_DELETION' (Q4b).
 *   REQUIRES_REVIEW is never approval. LEGAL_HOLD always blocks, whatever happened before (Q4a).
 */

export const RETENTION_MONTHS = 11;

export function addCalendarMonthsClampedUtc(base: Date, months: number): Date {
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth();
  const d = base.getUTCDate();
  const targetMonthIndex = m + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      Math.min(d, lastDay),
      base.getUTCHours(),
      base.getUTCMinutes(),
      base.getUTCSeconds(),
      base.getUTCMilliseconds()
    )
  );
}

export function computeRetentionDeadline(qualifiedAt: string | Date | null | undefined): Date | null {
  if (!qualifiedAt) return null;
  const q = qualifiedAt instanceof Date ? qualifiedAt : new Date(qualifiedAt);
  if (Number.isNaN(q.getTime())) return null;
  return addCalendarMonthsClampedUtc(q, RETENTION_MONTHS);
}

export interface RetentionRecord {
  ref?: string;
  qualified_at?: string | Date | null;
  admission_status?: string | null;
  visa_received_at?: string | Date | null;
  documents_purged?: boolean | null;
  legal_review_status?: string | null;
}

export interface RetentionEligibility {
  deadline: string | null;
  standardEligible: boolean;
  earlyEligible: boolean;
  eligible: boolean;
  triggerReason: '11_MONTH_DEADLINE_EXPIRED' | 'VISA_OBTAINED_CONFIRMED' | null;
  daysRemaining: number | null;
}

export function evaluateRetentionEligibility(rec: RetentionRecord, now: Date = new Date()): RetentionEligibility {
  const deadlineDate = computeRetentionDeadline(rec.qualified_at ?? null);
  const standardEligible = Boolean(deadlineDate && now.getTime() >= deadlineDate.getTime());
  const earlyEligible = rec.admission_status === 'Visa obtained' && Boolean(rec.visa_received_at);
  const daysRemaining = deadlineDate ? Math.ceil((deadlineDate.getTime() - now.getTime()) / 86_400_000) : null;
  return {
    deadline: deadlineDate ? deadlineDate.toISOString() : null,
    standardEligible,
    earlyEligible,
    eligible: standardEligible || earlyEligible,
    triggerReason: standardEligible ? '11_MONTH_DEADLINE_EXPIRED' : earlyEligible ? 'VISA_OBTAINED_CONFIRMED' : null,
    daysRemaining,
  };
}

export type PurgeGuardCode =
  | 'ALREADY_PURGED'
  | 'LEGAL_HOLD_ACTIVE'
  | 'DELETION_APPROVAL_REQUIRED'
  | 'NOT_ELIGIBLE';

export interface PurgeGuardResult {
  allowed: boolean;
  code?: PurgeGuardCode;
  httpStatus?: number;
  error?: string;
  eligibility: RetentionEligibility;
}

/** Order matters: legal hold is checked before approval so a hold always wins. */
export function evaluatePurgeGuard(rec: RetentionRecord, now: Date = new Date()): PurgeGuardResult {
  const eligibility = evaluateRetentionEligibility(rec, now);
  if (rec.documents_purged) {
    return { allowed: false, code: 'ALREADY_PURGED', httpStatus: 409, error: 'Documents have already been purged.', eligibility };
  }
  if (rec.legal_review_status === 'LEGAL_HOLD') {
    return {
      allowed: false,
      code: 'LEGAL_HOLD_ACTIVE',
      httpStatus: 423,
      error: 'A Legal Hold is active. Documents cannot be deleted until an Admin releases the hold.',
      eligibility,
    };
  }
  if (rec.legal_review_status !== 'APPROVED_FOR_DELETION') {
    return {
      allowed: false,
      code: 'DELETION_APPROVAL_REQUIRED',
      httpStatus: 409,
      error: 'Explicit Admin deletion approval is required before documents can be deleted.',
      eligibility,
    };
  }
  if (!eligibility.eligible) {
    return {
      allowed: false,
      code: 'NOT_ELIGIBLE',
      httpStatus: 409,
      error: eligibility.deadline
        ? `Retention period has not elapsed (deadline ${eligibility.deadline}) and early-purge conditions are not met.`
        : 'No qualification date is recorded and early-purge conditions are not met.',
      eligibility,
    };
  }
  return { allowed: true, eligibility };
}

export interface DeletionItemSpec {
  source: 'candidats.pieces_json' | 'accommodation_attachments';
  sourceRowId: number | null;
  storageKey: string;
  itemName: string;
}

/** Collects every S3 object that must be deleted for a candidate (deduplicated by key). */
export function collectDeletionItems(
  piecesJson: string | null | undefined,
  accommodationRows: Array<{ id: number; attachments_json?: string | null }>
): DeletionItemSpec[] {
  const items: DeletionItemSpec[] = [];
  const seen = new Set<string>();
  const push = (spec: DeletionItemSpec) => {
    if (!spec.storageKey || seen.has(spec.storageKey)) return;
    seen.add(spec.storageKey);
    items.push(spec);
  };
  let pieces: any[] = [];
  try {
    pieces = JSON.parse(piecesJson || '[]');
  } catch {
    pieces = [];
  }
  for (const p of Array.isArray(pieces) ? pieces : []) {
    if (p && p.s3_key) push({ source: 'candidats.pieces_json', sourceRowId: null, storageKey: String(p.s3_key), itemName: p.name || 'Academic / Identity Piece' });
  }
  for (const row of accommodationRows) {
    let atts: any[] = [];
    try {
      atts = JSON.parse(row.attachments_json || '[]');
    } catch {
      atts = [];
    }
    for (const a of Array.isArray(atts) ? atts : []) {
      if (a && a.s3_key) push({ source: 'accommodation_attachments', sourceRowId: row.id, storageKey: String(a.s3_key), itemName: a.name || 'Sensitive Attachment' });
    }
  }
  return items;
}
