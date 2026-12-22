-- ============================================================================
-- LIEC Heav'n — Second and Final Instalment Automatic Reminders
-- Additive migration: creates durable reminder schedule & delivery log table.
--
-- Schedule rules (from first-instalment validation timestamp):
--   - Final instalment due date : +30 calendar days
--   - FIRST_REMINDER_DAY_25     : +25 calendar days (5 days before due date)
--   - SECOND_REMINDER_DAY_45    : +45 calendar days (15 days after due date)
--
-- Duplicate protection:
--   UNIQUE (student_ref, reminder_type) prevents duplicate schedules when
--   first-instalment validation is retried or replayed.
--
-- NOT applied to Production/cloud DB. Requires separate owner authorisation.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.second_instalment_reminders (
  id SERIAL PRIMARY KEY,
  student_ref VARCHAR(64) NOT NULL,
  student_name VARCHAR(160) NOT NULL,
  reminder_type VARCHAR(32) NOT NULL,
    -- FIRST_REMINDER_DAY_25 | SECOND_REMINDER_DAY_45 | ADVISOR_ESCALATION_DAY_55
  first_instalment_validated_at TIMESTAMPTZ NOT NULL,
  final_instalment_due_at TIMESTAMPTZ NOT NULL,
  scheduled_for TIMESTAMPTZ NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'SCHEDULED',
    -- SCHEDULED | SENDING | SENT | SUPPRESSED_PAID | SUPPRESSED_OVERDUE_SUPERSEDED | REQUIRES_ADMIN_REVIEW | FAILED_RETRYABLE | FAILED_PERMANENT
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  recovery_count INTEGER NOT NULL DEFAULT 0,
  idempotency_key VARCHAR(128) NOT NULL,
  claimed_at TIMESTAMPTZ,
  lease_expires_at TIMESTAMPTZ,
  claimed_by VARCHAR(128),
  recipients_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_attempt_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  suppressed_at TIMESTAMPTZ,
  provider_message_id VARCHAR(255),
  last_error TEXT,
  source_payment_ref VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sir_student_reminder_type UNIQUE (student_ref, reminder_type)
);

CREATE INDEX IF NOT EXISTS idx_sir_due_dispatch
  ON public.second_instalment_reminders (status, scheduled_for, lease_expires_at)
  WHERE status IN ('SCHEDULED', 'FAILED_RETRYABLE', 'SENDING');

CREATE INDEX IF NOT EXISTS idx_sir_student_ref
  ON public.second_instalment_reminders (student_ref);

COMMIT;
