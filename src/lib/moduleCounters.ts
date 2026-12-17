export interface ModuleCounters {
  demandes: number;
  prospects: number;
  candidats: number;
  accommodation: number;
  contenus: number; // Public Portal Intake
}

const NEW_APPLICATION_STATUSES = new Set(['new', 'nouvelle', 'nouveau']);
const ARCHIVED_STATUSES = new Set(['archived', 'archivé', 'archive']);
const BLOCKING_DEACTIVATION_REASONS = new Set(['dropped programme', 'not pursuing']);
const ACTIONABLE_ACCOMMODATION_STATUSES = new Set([
  'draft',
  'sent',
  'pending partner response',
  'failed',
]);

function norm(val: unknown): string {
  return String(val ?? '').trim().toLowerCase();
}

function isClosedCandidate(c: any): boolean {
  return (
    c?.procedure_status === 'Close complete' ||
    c?.procedure_status === 'Close incomplete' ||
    c?.closure_status === 'CLOSED_COMPLETE' ||
    c?.closure_status === 'CLOSED_INCOMPLETE' ||
    c?.closure_status === 'CLOSED_ADMINISTRATIVE'
  );
}

function isInactiveProspect(p: any): boolean {
  if (!p) return false;
  return (
    norm(p.lifecycle_status) === 'inactive' ||
    p.is_active === false ||
    BLOCKING_DEACTIVATION_REASONS.has(norm(p.deactivation_reason))
  );
}

export function isActionableDemande(d: any): boolean {
  if (!d) return false;
  if (d.is_archived === true) return false;
  const s = norm(d.status);
  if (ARCHIVED_STATUSES.has(s)) return false;
  return NEW_APPLICATION_STATUSES.has(s);
}

export function isActionablePublicIntake(d: any): boolean {
  if (!d) return false;
  if (norm(d.intake_source) !== 'public_website_prepa') return false;
  return isActionableDemande(d);
}

export function isActionableProspect(p: any): boolean {
  if (!p) return false;
  if (isInactiveProspect(p)) return false;
  if (p.converted_candidate_ref || p.converted_candidate_id) return false;
  const stage = norm(p.stage);
  return stage === 'nouveau' || stage === 'new';
}

export function isActionableCandidat(c: any): boolean {
  if (!c) return false;
  if (isClosedCandidate(c)) return false;
  const proc = norm(c.procedure_status);
  const qual = norm(c.qualification_status);
  return proc === 'new' || (norm(c.entry_route) === 'public_application_portal' && qual === 'pending_qualification');
}

export function isActionableAccommodation(a: any): boolean {
  if (!a) return false;
  const s = norm(a.status);
  return ACTIONABLE_ACCOMMODATION_STATUSES.has(s);
}

/**
 * Computes authoritative, non-negative actionable notification counters
 * from RBAC-filtered workspace datasets.
 */
export function computeModuleCounters(datasets: {
  demandes?: any[];
  prospects?: any[];
  candidats?: any[];
  accommodationRequests?: any[];
}): ModuleCounters {
  const demandes = Array.isArray(datasets.demandes) ? datasets.demandes : [];
  const prospects = Array.isArray(datasets.prospects) ? datasets.prospects : [];
  const candidats = Array.isArray(datasets.candidats) ? datasets.candidats : [];
  const accommodationRequests = Array.isArray(datasets.accommodationRequests)
    ? datasets.accommodationRequests
    : [];

  return {
    demandes: Math.max(0, demandes.filter(isActionableDemande).length),
    prospects: Math.max(0, prospects.filter(isActionableProspect).length),
    candidats: Math.max(0, candidats.filter(isActionableCandidat).length),
    accommodation: Math.max(0, accommodationRequests.filter(isActionableAccommodation).length),
    contenus: Math.max(0, demandes.filter(isActionablePublicIntake).length),
  };
}
