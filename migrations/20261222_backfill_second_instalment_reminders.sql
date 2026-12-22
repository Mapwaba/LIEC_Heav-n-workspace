-- ============================================================================
-- LIEC Heav'n — Second and Final Instalment Reminders: Existing Cohort Backfill
-- Additive & idempotent backfill for already-registered students whose 1st
-- instalment is authoritatively validated and 2nd instalment is still unpaid.
--
-- Precondition: 20261221_second_instalment_reminders.sql must be applied first.
--
-- Safeguards:
--   1. Uses authoritative prepa_payments.validated_at (never created_at/payment_date).
--      Students with validated_at IS NULL are excluded for manual review.
--   2. Excludes students whose 2nd instalment is already Validated/Settled.
--   3. ON CONFLICT (student_ref, reminder_type) DO NOTHING prevents duplicates.
--   4. If BOTH Day-25 and Day-45 reminders are already overdue, Day-25 is recorded
--      as SUPPRESSED_OVERDUE_SUPERSEDED so two overdue emails are never sent at once.
--   5. Zero modifications to prepa_payments or candidats records.
--
-- NOT applied to Production/cloud DB. Requires separate owner authorisation.
-- ============================================================================

BEGIN;

WITH eligible_students AS (
  SELECT
    c.ref AS student_ref,
    c.full_name AS student_name,
    MIN(p1.validated_at) AS first_validated_at,
    (ARRAY_AGG(p1.payment_ref ORDER BY p1.validated_at ASC, p1.id ASC))[1] AS source_payment_ref
  FROM public.candidats c
  JOIN public.prepa_payments p1
    ON p1.instalment_number = 1
   AND (p1.status IN ('Validated', 'Settled') OR p1.is_settled_totally = TRUE)
   AND p1.validated_at IS NOT NULL
   AND (
     p1.candidate_ref = c.ref
     OR LOWER(TRIM(p1.candidate_name)) = LOWER(TRIM(c.full_name))
   )
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.prepa_payments p2
    WHERE p2.instalment_number = 2
      AND (p2.status IN ('Validated', 'Settled') OR p2.is_settled_totally = TRUE)
      AND (
        p2.candidate_ref = c.ref
        OR LOWER(TRIM(p2.candidate_name)) = LOWER(TRIM(c.full_name))
      )
  )
  GROUP BY c.ref, c.full_name
),
reminder_rows AS (
  SELECT
    student_ref,
    student_name,
    'FIRST_REMINDER_DAY_25'::VARCHAR(32) AS reminder_type,
    first_validated_at,
    first_validated_at + INTERVAL '30 days' AS final_due_at,
    first_validated_at + INTERVAL '25 days' AS scheduled_for,
    CASE
      WHEN first_validated_at + INTERVAL '45 days' <= NOW() THEN 'SUPPRESSED_OVERDUE_SUPERSEDED'
      ELSE 'SCHEDULED'
    END AS initial_status,
    'sir:' || TRIM(student_ref) || ':FIRST_REMINDER_DAY_25' AS idempotency_key,
    source_payment_ref
  FROM eligible_students
  UNION ALL
  SELECT
    student_ref,
    student_name,
    'SECOND_REMINDER_DAY_45'::VARCHAR(32) AS reminder_type,
    first_validated_at,
    first_validated_at + INTERVAL '30 days' AS final_due_at,
    first_validated_at + INTERVAL '45 days' AS scheduled_for,
    'SCHEDULED' AS initial_status,
    'sir:' || TRIM(student_ref) || ':SECOND_REMINDER_DAY_45' AS idempotency_key,
    source_payment_ref
  FROM eligible_students
  UNION ALL
  SELECT
    student_ref,
    student_name,
    'ADVISOR_ESCALATION_DAY_55'::VARCHAR(32) AS reminder_type,
    first_validated_at,
    first_validated_at + INTERVAL '30 days' AS final_due_at,
    first_validated_at + INTERVAL '55 days' AS scheduled_for,
    'SCHEDULED' AS initial_status,
    'sir:' || TRIM(student_ref) || ':ADVISOR_ESCALATION_DAY_55' AS idempotency_key,
    source_payment_ref
  FROM eligible_students
)
INSERT INTO public.second_instalment_reminders (
  student_ref,
  student_name,
  reminder_type,
  first_instalment_validated_at,
  final_instalment_due_at,
  scheduled_for,
  status,
  idempotency_key,
  source_payment_ref
)
SELECT
  student_ref,
  student_name,
  reminder_type,
  first_validated_at,
  final_due_at,
  scheduled_for,
  initial_status,
  idempotency_key,
  source_payment_ref
FROM reminder_rows
ON CONFLICT (student_ref, reminder_type) DO NOTHING;

COMMIT;

-- Read-only review query: students with validated 1st instalment but missing validated_at (excluded above)
-- SELECT c.ref, p1.payment_ref, p1.status, p1.validated_at, p1.payment_date
-- FROM public.candidats c
-- JOIN public.prepa_payments p1
--   ON p1.instalment_number = 1
--  AND (p1.status IN ('Validated', 'Settled') OR p1.is_settled_totally = TRUE)
--  AND p1.validated_at IS NULL
--  AND (p1.candidate_ref = c.ref OR LOWER(TRIM(p1.candidate_name)) = LOWER(TRIM(c.full_name)));
