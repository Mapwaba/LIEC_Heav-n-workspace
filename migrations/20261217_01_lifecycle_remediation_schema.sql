-- ============================================================================
-- LIEC Heav'n — Student Record Lifecycle Remediation (L1) — ADDITIVE ONLY
-- Step 1 of 3: schema additions (columns, tables, indexes). No data is changed.
--
-- Run order: 20261217_01 -> 20261217_02 (backfill) -> 20261217_03 (append-only).
-- NOT approved for Production. Requires separate owner approval + Neon snapshot.
--
-- Rollback considerations: every addition is nullable or has a safe default and
-- is ignored by the currently deployed application (e1635b19). Application
-- rollback therefore needs no schema rollback. Columns/tables are not dropped.
-- ============================================================================

BEGIN;

-- 1. Lifecycle history: episode correlation, idempotency, provenance, corrections
ALTER TABLE public.student_lifecycle_events
  ADD COLUMN IF NOT EXISTS episode_no INTEGER,
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128),
  ADD COLUMN IF NOT EXISTS request_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS source VARCHAR(32) DEFAULT 'lifecycle',
  ADD COLUMN IF NOT EXISTS provenance_json JSONB,
  ADD COLUMN IF NOT EXISTS supersedes_event_id INTEGER REFERENCES public.student_lifecycle_events(id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sle_candidate_idempotency
  ON public.student_lifecycle_events (candidate_ref, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sle_candidate_timeline
  ON public.student_lifecycle_events (candidate_ref, occurred_at, id);

CREATE INDEX IF NOT EXISTS idx_sle_supersedes
  ON public.student_lifecycle_events (supersedes_event_id)
  WHERE supersedes_event_id IS NOT NULL;

-- 2. Candidate: partial-reopen restriction, legal hold & deletion approval provenance
ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS reopened_for_correction BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS legal_hold_by VARCHAR(160),
  ADD COLUMN IF NOT EXISTS legal_hold_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS legal_hold_reason TEXT,
  ADD COLUMN IF NOT EXISTS deletion_approved_by VARCHAR(160),
  ADD COLUMN IF NOT EXISTS deletion_approved_at TIMESTAMPTZ;

-- 3. Recoverable document deletion operations (S3-safe purge workflow)
CREATE TABLE IF NOT EXISTS public.document_deletion_operations (
  id SERIAL PRIMARY KEY,
  candidate_ref VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'IN_PROGRESS',
    -- IN_PROGRESS | PARTIAL_FAILURE | HALTED_LEGAL_HOLD | COMPLETED
  trigger_reason VARCHAR(64) NOT NULL,
  requested_by VARCHAR(160) NOT NULL,
  approval_snapshot_json JSONB,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

-- At most one unfinished deletion operation per candidate
CREATE UNIQUE INDEX IF NOT EXISTS uq_ddo_one_open_per_candidate
  ON public.document_deletion_operations (candidate_ref)
  WHERE status IN ('IN_PROGRESS', 'PARTIAL_FAILURE', 'HALTED_LEGAL_HOLD');

CREATE TABLE IF NOT EXISTS public.document_deletion_items (
  id SERIAL PRIMARY KEY,
  operation_id INTEGER NOT NULL REFERENCES public.document_deletion_operations(id),
  source VARCHAR(64) NOT NULL,            -- candidats.pieces_json | accommodation_attachments
  source_row_id INTEGER,
  storage_key TEXT NOT NULL,
  item_name TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING', -- PENDING | DELETED | FAILED
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  deleted_at TIMESTAMPTZ,
  UNIQUE (operation_id, storage_key)
);

CREATE INDEX IF NOT EXISTS idx_ddi_operation_status
  ON public.document_deletion_items (operation_id, status);

COMMIT;
