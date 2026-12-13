-- ============================================================================
-- LIEC Heav'n — Read-Only Orphan/Contradiction Audit & Proposed Reconciliation
-- DO NOT EXECUTE WRITE STATEMENTS IN PRODUCTION WITHOUT EXPLICIT OWNER APPROVAL
-- ============================================================================

-- A. READ-ONLY AUDIT: Candidates marked QUALIFIED without qualified_at or missing mandatory gates
SELECT id, ref, full_name, email, qualification_status, qualified_at,
       registration_completed, first_instalment_paid, admission_status, procedure_status
FROM public.candidats
WHERE qualification_status = 'QUALIFIED'
  AND (
    qualified_at IS NULL
    OR COALESCE(registration_completed, FALSE) = FALSE
    OR COALESCE(first_instalment_paid, FALSE) = FALSE
  );

-- B. READ-ONLY AUDIT: Orphaned prospect conversion references
SELECT p.id AS prospect_id, p.full_name, p.lifecycle_status, p.converted_candidate_ref
FROM public.prospects p
WHERE p.converted_candidate_ref IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.candidats c WHERE LOWER(c.ref) = LOWER(p.converted_candidate_ref)
  );

-- C. PROPOSED REVERSIBLE, IDEMPOTENT RECONCILIATION FOR SARAH KIMVWETE (Candidate ID 21, #CAN-2025-050)
--    Uses CTE so audit_logs entry is inserted ONLY when exactly 1 candidate row is updated
--    (repeat execution updates 0 rows and inserts 0 duplicate audit entries).
--    Preserves candidate record, DEM-2025-096, documents, notes, and audit history.
/*
BEGIN;

WITH updated AS (
  UPDATE public.candidats
  SET qualification_status = 'PENDING_QUALIFICATION',
      updated_at = NOW()
  WHERE id = 21
    AND ref = '#CAN-2025-050'
    AND qualification_status = 'QUALIFIED'
    AND qualified_at IS NULL
    AND COALESCE(registration_completed, FALSE) = FALSE
    AND COALESCE(first_instalment_paid, FALSE) = FALSE
  RETURNING id, ref
)
INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details)
SELECT
  'bmapwabantoro@liecconsulting.com',
  'RECONCILE_UNQUALIFIED_CANDIDATE',
  updated.ref,
  'Succès',
  'Reconciled contradictory QUALIFIED status (qualified_at NULL, registration/payment false) -> PENDING_QUALIFICATION; record & history preserved.'
FROM updated;

COMMIT;
*/
