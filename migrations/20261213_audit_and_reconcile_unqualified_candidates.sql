-- ============================================================================
-- LIEC Heav'n — Read-Only Orphan/Contradiction Audit & Sarah Reconciliation SQL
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

-- B. READ-ONLY AUDIT: Orphaned string references (normalises leading '#' so #CAN-... == CAN-...)
SELECT p.id AS prospect_id, p.full_name, p.lifecycle_status, p.converted_candidate_ref
FROM public.prospects p
WHERE p.converted_candidate_ref IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.candidats c
    WHERE LTRIM(LOWER(c.ref), '#') = LTRIM(LOWER(p.converted_candidate_ref), '#')
  );

-- C. PROPOSED ATOMIC, STRICTLY GUARDED RECONCILIATION FOR SARAH KIMVWETE (Candidate ID 21, #CAN-2025-050)
--    - Exactly 1 row updated + 1 audit_logs row inserted -> COMMIT
--    - 0 rows updated -> RAISE EXCEPTION (aborts cleanly, 0 audit rows)
--    - >1 rows updated -> RAISE EXCEPTION (aborts cleanly, 0 audit rows)
--    - Audit insert failure -> full transaction ROLLBACK
--    - Preserves candidate record, DEM-2025-096, documents, notes, and history.
/*
BEGIN;

DO $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.candidats
  SET qualification_status = 'PENDING_QUALIFICATION',
      updated_at = NOW()
  WHERE id = 21
    AND ref = '#CAN-2025-050'
    AND qualification_status = 'QUALIFIED'
    AND qualified_at IS NULL
    AND COALESCE(registration_completed, FALSE) = FALSE
    AND COALESCE(first_instalment_paid, FALSE) = FALSE;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  IF v_count = 0 THEN
    RAISE EXCEPTION 'RECONCILIATION_ABORTED_ZERO_ROWS: Candidate id=21 (#CAN-2025-050) did not match expected original state or was already reconciled.';
  ELSIF v_count > 1 THEN
    RAISE EXCEPTION 'RECONCILIATION_ABORTED_MULTIPLE_ROWS: Expected 1 row, matched % rows.', v_count;
  END IF;

  INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details)
  VALUES (
    'bmapwabantoro@liecconsulting.com',
    'RECONCILE_UNQUALIFIED_CANDIDATE',
    '#CAN-2025-050',
    'Succès',
    'Reconciled contradictory QUALIFIED status (qualified_at NULL, registration/payment false) -> PENDING_QUALIFICATION; record & history preserved.'
  );
END $$;

COMMIT;
*/
