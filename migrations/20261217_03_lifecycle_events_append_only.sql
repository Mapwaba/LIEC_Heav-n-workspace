-- ============================================================================
-- LIEC Heav'n — Student Record Lifecycle Remediation (Q10)
-- Step 3 of 3: append-only protection for student_lifecycle_events.
--
-- UPDATE and DELETE are rejected. Corrections are recorded as NEW rows with
-- event_type = 'EVENT_CORRECTION' and supersedes_event_id referencing the
-- original row (see recordCorrectionEvent in src/lib/lifecycleTransaction.ts).
--
-- Rollback consideration: the trigger can be removed by a privileged operator
-- (DROP TRIGGER trg_sle_append_only ON public.student_lifecycle_events) only
-- under a separately approved change; no data depends on it.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.sle_reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'student_lifecycle_events is append-only (% blocked on id %). Record an EVENT_CORRECTION instead.',
    TG_OP, OLD.id
    USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS trg_sle_append_only ON public.student_lifecycle_events;

CREATE TRIGGER trg_sle_append_only
  BEFORE UPDATE OR DELETE ON public.student_lifecycle_events
  FOR EACH ROW EXECUTE FUNCTION public.sle_reject_mutation();

COMMIT;
