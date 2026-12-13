-- ============================================================================
-- LIEC Heav'n — Student Data Model Reconciliation (Additive & Idempotent)
-- Phase B/D Expand-and-Contract Migration
-- Preserves all existing records, documents, financial data, and audit history.
-- ============================================================================

BEGIN;

-- 1. Prospects: Reconcile is_active as a fail-closed generated column derived from lifecycle_status
--    ACTIVE -> is_active = TRUE; INACTIVE, NULL, or any unexpected value -> is_active = FALSE.
--    Does NOT automatically convert legacy NULL rows to ACTIVE.
ALTER TABLE public.prospects
  ADD COLUMN IF NOT EXISTS lifecycle_status VARCHAR(32);

ALTER TABLE public.prospects
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN
  GENERATED ALWAYS AS (UPPER(TRIM(COALESCE(lifecycle_status, ''))) = 'ACTIVE') STORED;

-- 2. Prospects: Optional FK to candidats.id (public applications do NOT require a prospect)
ALTER TABLE public.prospects
  ADD COLUMN IF NOT EXISTS converted_candidate_id INTEGER REFERENCES public.candidats(id) ON DELETE SET NULL;

-- 3. Candidats: Track entry route (prospect_crm vs public_application_portal) without inventing defaults
ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS entry_route VARCHAR(32);

-- 4. Indexes for referential integrity and active-list filtering
CREATE INDEX IF NOT EXISTS idx_prospects_lifecycle_active
  ON public.prospects (lifecycle_status, is_active);

CREATE INDEX IF NOT EXISTS idx_prospects_converted_candidate_id
  ON public.prospects (converted_candidate_id);

CREATE INDEX IF NOT EXISTS idx_candidats_qualification_state
  ON public.candidats (qualification_status, qualified_at);

COMMIT;
