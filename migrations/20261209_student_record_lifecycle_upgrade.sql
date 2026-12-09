-- ============================================================================
-- LIEC Heav'n — Student Record Lifecycle Upgrade (Additive & Idempotent)
-- Target: public.candidats & public.student_lifecycle_events
-- Preserves all existing historical columns (history_json, jalons_json,
-- pieces_json, qualified_at 11-month document retention, closure_status).
-- ============================================================================

BEGIN;

-- 1. Two independent status dimensions (NULLABLE — no invented defaults for legacy records)
--    New candidates receive Qualified / New strictly via the authorised qualification workflow.
--    Existing historical records remain NULL (flagged for manual review) unless explicitly mapped.
ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS admission_status VARCHAR(64);

ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS procedure_status VARCHAR(32);

-- 2. Consular appointment tracking (initial + second post-appeal preserved separately)
ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS initial_consular_appointment_date VARCHAR(32);

ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS second_consular_appointment_date VARCHAR(32);

-- 3. Actual visa receipt confirmation (separate from Visa obtained decision)
ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS visa_received_at TIMESTAMPTZ;

-- 4. Structured closure fields (5 closing codes + mandatory <=5000-char closing notes)
ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS closing_code VARCHAR(64);

ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS closing_notes TEXT;

-- 5. Retention & DRC legal safeguard fields (coexists with 11-month document retention)
ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS retention_start_at TIMESTAMPTZ;

ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS archive_due_at TIMESTAMPTZ;

ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS deletion_due_at TIMESTAMPTZ;

ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS retention_status VARCHAR(32) DEFAULT 'ACTIVE';

ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS legal_review_status VARCHAR(32) DEFAULT 'REQUIRES_REVIEW';

-- 6. Immutable Student Lifecycle Events Audit Table
CREATE TABLE IF NOT EXISTS public.student_lifecycle_events (
  id SERIAL PRIMARY KEY,
  candidate_ref VARCHAR(64) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  previous_admission_status VARCHAR(64),
  new_admission_status VARCHAR(64),
  previous_procedure_status VARCHAR(32),
  new_procedure_status VARCHAR(32),
  actor_email VARCHAR(160) NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  note TEXT,
  metadata_json JSONB DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_student_lifecycle_events_ref
  ON public.student_lifecycle_events (candidate_ref, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_candidats_admission_procedure
  ON public.candidats (admission_status, procedure_status);

CREATE INDEX IF NOT EXISTS idx_candidats_retention_status
  ON public.candidats (retention_status, legal_review_status);

COMMIT;
