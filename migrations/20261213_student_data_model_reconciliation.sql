-- ============================================================================
-- LIEC Heav'n — Student Data Model Reconciliation (Additive & Dependency-Aware)
-- Phase B/D Expand-and-Contract Migration
-- Preserves all existing records, documents, financial data, and audit history.
-- ============================================================================

BEGIN;

-- 1. Ensure lifecycle_status exists without backfilling legacy NULLs to ACTIVE
ALTER TABLE public.prospects
  ADD COLUMN IF NOT EXISTS lifecycle_status VARCHAR(32);

-- 2. Dependency-aware fail-closed generated column is_active:
--    ACTIVE -> TRUE; INACTIVE, NULL, or any unexpected value -> FALSE.
--    Replaces an existing fail-open generated expression safely if present.
DO $$
DECLARE
  v_expr TEXT;
BEGIN
  SELECT pg_get_expr(d.adbin, d.adrelid)
    INTO v_expr
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE n.nspname = 'public'
    AND c.relname = 'prospects'
    AND a.attname = 'is_active'
    AND NOT a.attisdropped;

  IF v_expr IS NULL THEN
    ALTER TABLE public.prospects
      ADD COLUMN IF NOT EXISTS is_active BOOLEAN
      GENERATED ALWAYS AS (UPPER(TRIM(COALESCE(lifecycle_status, ''))) = 'ACTIVE') STORED;
  ELSIF v_expr NOT ILIKE '%UPPER%TRIM%ACTIVE%' THEN
    DROP INDEX IF EXISTS public.idx_prospects_lifecycle_active;
    ALTER TABLE public.prospects DROP COLUMN is_active;
    ALTER TABLE public.prospects
      ADD COLUMN is_active BOOLEAN
      GENERATED ALWAYS AS (UPPER(TRIM(COALESCE(lifecycle_status, ''))) = 'ACTIVE') STORED;
  END IF;
END $$;

-- 3. Optional FK to candidats.id (public applications do NOT require a prospect)
ALTER TABLE public.prospects
  ADD COLUMN IF NOT EXISTS converted_candidate_id INTEGER REFERENCES public.candidats(id) ON DELETE SET NULL;

-- 4. Track entry route on candidats without inventing defaults
ALTER TABLE public.candidats
  ADD COLUMN IF NOT EXISTS entry_route VARCHAR(32);

-- 5. Supporting indexes
CREATE INDEX IF NOT EXISTS idx_prospects_lifecycle_active
  ON public.prospects (lifecycle_status, is_active);

CREATE INDEX IF NOT EXISTS idx_prospects_converted_candidate_id
  ON public.prospects (converted_candidate_id);

CREATE INDEX IF NOT EXISTS idx_candidats_qualification_state
  ON public.candidats (qualification_status, qualified_at);

COMMIT;

-- Verification Query (Read-Only):
-- SELECT a.attname, pg_get_expr(d.adbin, d.adrelid) AS generated_expr
-- FROM pg_attribute a
-- JOIN pg_class c ON c.oid = a.attrelid
-- JOIN pg_namespace n ON n.oid = c.relnamespace
-- LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
-- WHERE n.nspname = 'public' AND c.relname = 'prospects' AND a.attname = 'is_active';
