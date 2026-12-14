/**
 * LIEC Heav'n — Prospect Deactivation & Candidate Promotion Integrity Guard
 *
 * Enforces:
 * 1. Inactive prospects (is_active === false, Dropped Programme, Not Pursuing) CANNOT be promoted to Candidates & Files.
 * 2. Prospects in nouveau, premier_contact, or diagnostic CANNOT be promoted without satisfying all 3 mandatory qualification conditions.
 * 3. Reactivation restores the previous CRM stage and NEVER automatically qualifies or promotes the prospect.
 * 4. Duplicate candidate creation for the same prospect is prevented.
 * 5. Legitimately qualified candidates who later become Dropped / cancelled remain preserved under student lifecycle rules.
 */

export const BLOCKING_DEACTIVATION_REASONS = ['Dropped Programme', 'Not Pursuing'] as const;
export const PRE_QUALIFICATION_STAGES = ['nouveau', 'premier_contact', 'diagnostic'] as const;

export interface ProspectRecord {
  id?: number;
  stage?: string | null;
  pre_deactivation_stage?: string | null;
  lifecycle_status?: string | null;
  is_active?: boolean | null;
  deactivation_reason?: string | null;
  eligibility_status?: string | null;
  registration_completed?: boolean | null;
  first_instalment_paid?: boolean | null;
  qualification_completed?: boolean | null;
  converted_candidate_ref?: string | null;
  converted_candidate_id?: number | null;
}

export interface CandidateRecord {
  id?: number;
  ref?: string | null;
  entry_route?: 'prospect_crm' | 'public_application_portal' | string | null;
  qualified_at?: string | null;
  qualification_status?: string | null;
  registration_completed?: boolean | null;
  first_instalment_paid?: boolean | null;
  admission_status?: string | null;
  procedure_status?: string | null;
  closure_status?: string | null;
  promotion_integrity_status?: string | null;
}

export function isProspectInactive(prospect?: ProspectRecord | null): boolean {
  if (!prospect) return false;
  const lc = (prospect.lifecycle_status || '').trim().toUpperCase();
  const reason = (prospect.deactivation_reason || '').trim();
  return (
    lc === 'INACTIVE' ||
    prospect.is_active === false ||
    BLOCKING_DEACTIVATION_REASONS.includes(reason as any)
  );
}

/**
 * Authoritative qualification check for a candidate record (Route A & Route B):
 * A record is NOT truly qualified merely because qualification_status === 'QUALIFIED'
 * if qualified_at is NULL or mandatory gates (registration, first instalment) are false.
 */
export function isCandidateTrulyQualified(candidate: CandidateRecord): boolean {
  if (candidate.qualified_at) return true;
  return (
    candidate.qualification_status === 'QUALIFIED' &&
    Boolean(candidate.registration_completed) &&
    Boolean(candidate.first_instalment_paid)
  );
}

export interface PromotionValidationResult {
  allowed: boolean;
  code?: string;
  error?: string;
  missingConditions?: string[];
}

export function validateProspectPromotion(
  prospect: ProspectRecord,
  options: {
    eligibilityVerified?: boolean;
    registrationCompleted?: boolean;
    firstInstalmentVerified?: boolean;
    existingCandidateRef?: string | null;
  } = {}
): PromotionValidationResult {
  // 1. Deactivation / Inactive guard (lifecycle_status === 'INACTIVE', is_active === false, Dropped Programme, Not Pursuing)
  const reason = (prospect.deactivation_reason || '').trim();
  if (isProspectInactive(prospect)) {
    return {
      allowed: false,
      code: 'PROSPECT_INACTIVE_PROMOTION_BLOCKED',
      error: `Promotion blocked: Prospect is inactive (${reason || prospect.lifecycle_status || 'INACTIVE'}). Inactive prospects cannot be promoted to Candidates & Files.`,
    };
  }

  // 2. Duplicate candidate prevention
  const existingRef = options.existingCandidateRef || prospect.converted_candidate_ref;
  if (existingRef && String(existingRef).trim().length > 0) {
    return {
      allowed: false,
      code: 'DUPLICATE_CANDIDATE_BLOCKED',
      error: `Duplicate promotion blocked: Prospect is already linked to candidate record ${existingRef}.`,
    };
  }

  // 3. Three mandatory qualification conditions
  const eligibilityOk =
    options.eligibilityVerified !== undefined
      ? Boolean(options.eligibilityVerified)
      : prospect.eligibility_status === 'Eligible';
  const registrationOk =
    options.registrationCompleted !== undefined
      ? Boolean(options.registrationCompleted)
      : Boolean(prospect.registration_completed);
  const paymentOk =
    options.firstInstalmentVerified !== undefined
      ? Boolean(options.firstInstalmentVerified)
      : Boolean(prospect.first_instalment_paid);

  const missing: string[] = [];
  if (!eligibilityOk) missing.push('Condition 1: Eligibility must be confirmed.');
  if (!registrationOk) missing.push('Condition 2: Administrative registration must be completed.');
  if (!paymentOk) missing.push('Condition 3: First instalment payment must be verified in authorised financial records.');

  if (missing.length > 0) {
    return {
      allowed: false,
      code: 'QUALIFICATION_CONDITIONS_UNMET',
      error: 'Qualification and candidate promotion require all three mandatory conditions to be independently verified.',
      missingConditions: missing,
    };
  }

  return { allowed: true };
}

/**
 * Computes safe reactivation state: restores previous pre-qualification CRM stage
 * and NEVER automatically qualifies or promotes the prospect.
 */
export function computeSafeReactivationState(prospect: ProspectRecord): {
  restoredStage: string;
  is_active: true;
  qualification_completed: false;
  autoPromoted: false;
} {
  const candidateStage = (prospect.pre_deactivation_stage || prospect.stage || 'nouveau').trim();
  const restoredStage = (PRE_QUALIFICATION_STAGES as readonly string[]).includes(candidateStage)
    ? candidateStage
    : 'nouveau';
  return {
    restoredStage,
    is_active: true,
    qualification_completed: false,
    autoPromoted: false,
  };
}

/**
 * Determines whether a candidate record must be excluded from active Candidates & Files
 * operational lists and candidate KPIs.
 *
 * - Excludes invalid/unqualified promotions (flagged or linked to an unqualified inactive prospect).
 * - PRESERVES legitimately qualified candidates who later become Dropped / cancelled.
 */
export function isExcludedFromActiveCandidates(
  candidate: CandidateRecord,
  linkedProspect?: ProspectRecord | null
): boolean {
  // 1. Explicit authoritative invalid-promotion integrity flag
  if (candidate.promotion_integrity_status === 'INVALID_UNQUALIFIED_PROMOTION') {
    return true;
  }

  // 2. Preserve public applications awaiting eligibility review in the review workflow
  //    (they are still excluded from enrolled counts via isCandidateTrulyQualified === false).
  if (
    candidate.entry_route === 'public_application_portal' &&
    (candidate.qualification_status || '').trim().toUpperCase() === 'PENDING_QUALIFICATION'
  ) {
    return false;
  }

  // 3. Explicit pre-qualification / pending-qualification status (e.g. reconciled #CAN-2025-050)
  if ((candidate.qualification_status || '').trim().toUpperCase() === 'PENDING_QUALIFICATION') {
    return true;
  }

  // 3. Preserve legitimately qualified candidates (including legacy QUALIFIED records whose
  //    historical qualified_at / registration_completed / first_instalment_paid columns were
  //    unset, as well as qualified students later marked Dropped / cancelled).
  const isLegitimatelyQualified =
    isCandidateTrulyQualified(candidate) ||
    (candidate.qualification_status || '').trim().toUpperCase() === 'QUALIFIED' ||
    Boolean(linkedProspect?.qualification_completed);

  if (isLegitimatelyQualified) {
    return false;
  }

  // 4. Only apply linked-prospect inactivity when the candidate itself is NOT qualified
  if (isProspectInactive(linkedProspect)) {
    return true;
  }

  return false;
}
