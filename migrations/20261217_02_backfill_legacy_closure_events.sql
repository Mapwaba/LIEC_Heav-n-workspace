-- ============================================================================
-- LIEC Heav'n — Student Record Lifecycle Remediation (L5 backfill)
-- Step 2 of 3: provenance-tagged backfill of legacy closure/reopen history.
--
-- Source: audit_logs rows written by the legacy PATCH /api/candidats actions
--   STUDENT_RECORD_CLOSED   details = 'Closed as <CLOSED_COMPLETE|CLOSED_INCOMPLETE>. Note: <text>'
--   STUDENT_RECORD_REOPENED details = 'Reopened by Admin. Reason: <text>'
-- Only rows whose details match these exact patterns are imported.
-- Actor = audit_logs.actor, timestamp = audit_logs.created_at (both recorded at the time).
-- Admission/procedure statuses were NOT recorded by the legacy path, so they stay NULL
-- (never fabricated). Every imported row carries source='legacy_backfill' and the
-- originating audit_logs.id in provenance_json and idempotency_key (re-run safe).
--
-- MUST run BEFORE 20261217_03 (append-only trigger), because it also assigns
-- episode_no to pre-existing rows.
-- ============================================================================

BEGIN;

-- 1. Import reliably parseable legacy closures
INSERT INTO public.student_lifecycle_events (
  candidate_ref, event_type, actor_email, occurred_at, note, metadata_json,
  source, idempotency_key, provenance_json
)
SELECT
  a.entity_ref,
  CASE WHEN substring(a.details FROM '^Closed as (CLOSED_COMPLETE|CLOSED_INCOMPLETE)\.') = 'CLOSED_COMPLETE'
       THEN 'CASE_CLOSED_COMPLETE' ELSE 'CASE_CLOSED_INCOMPLETE' END,
  a.actor,
  a.created_at,
  substring(a.details FROM 'Note: (.*)$'),
  jsonb_build_object('closure_status', substring(a.details FROM '^Closed as (CLOSED_COMPLETE|CLOSED_INCOMPLETE)\.')),
  'legacy_backfill',
  'legacy-audit-' || a.id,
  jsonb_build_object('origin', 'audit_logs', 'audit_log_id', a.id, 'audit_action', a.action)
FROM public.audit_logs a
WHERE a.action = 'STUDENT_RECORD_CLOSED'
  AND a.entity_ref IS NOT NULL
  AND a.created_at IS NOT NULL
  AND a.details ~ '^Closed as (CLOSED_COMPLETE|CLOSED_INCOMPLETE)\. Note: '
ON CONFLICT (candidate_ref, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING;

-- 2. Import reliably parseable legacy reopenings
INSERT INTO public.student_lifecycle_events (
  candidate_ref, event_type, actor_email, occurred_at, note, metadata_json,
  source, idempotency_key, provenance_json
)
SELECT
  a.entity_ref,
  'CASE_REOPENED',
  a.actor,
  a.created_at,
  substring(a.details FROM 'Reason: (.*)$'),
  '{}'::jsonb,
  'legacy_backfill',
  'legacy-audit-' || a.id,
  jsonb_build_object('origin', 'audit_logs', 'audit_log_id', a.id, 'audit_action', a.action)
FROM public.audit_logs a
WHERE a.action = 'STUDENT_RECORD_REOPENED'
  AND a.entity_ref IS NOT NULL
  AND a.created_at IS NOT NULL
  AND a.details ~ '^Reopened by Admin\. Reason: '
ON CONFLICT (candidate_ref, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING;

-- 3. Assign closure episode numbers across the combined chronological timeline.
--    Closure events start a new episode; a reopening belongs to the episode it reopens.
--    A reopening with no earlier recorded closure keeps episode_no NULL (uncertain).
WITH ordered AS (
  SELECT
    id,
    event_type,
    SUM(CASE WHEN event_type IN ('CASE_CLOSED_COMPLETE','CASE_CLOSED_INCOMPLETE','APPLICATION_REJECTED',
                                 'DROPPED_CANCELLED','VISA_APPEAL_FAILED')
             THEN 1 ELSE 0 END)
      OVER (PARTITION BY candidate_ref ORDER BY occurred_at, id ROWS UNBOUNDED PRECEDING) AS closures_so_far
  FROM public.student_lifecycle_events
)
UPDATE public.student_lifecycle_events e
SET episode_no = CASE WHEN o.closures_so_far = 0 THEN NULL ELSE o.closures_so_far END
FROM ordered o
WHERE e.id = o.id
  AND e.episode_no IS NULL
  AND o.event_type IN ('CASE_CLOSED_COMPLETE','CASE_CLOSED_INCOMPLETE','APPLICATION_REJECTED',
                       'DROPPED_CANCELLED','VISA_APPEAL_FAILED','CASE_REOPENED');

COMMIT;

-- 4. READ-ONLY REPORT (run separately): legacy audit rows that could NOT be imported
--    reliably and were left unaltered.
-- SELECT id, action, entity_ref, actor, created_at, details
-- FROM public.audit_logs
-- WHERE (action = 'STUDENT_RECORD_CLOSED'
--        AND (details IS NULL OR details !~ '^Closed as (CLOSED_COMPLETE|CLOSED_INCOMPLETE)\. Note: '))
--    OR (action = 'STUDENT_RECORD_REOPENED'
--        AND (details IS NULL OR details !~ '^Reopened by Admin\. Reason: '))
--    OR (action IN ('STUDENT_RECORD_CLOSED','STUDENT_RECORD_REOPENED') AND (entity_ref IS NULL OR created_at IS NULL));
