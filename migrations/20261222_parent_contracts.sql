-- Additive migration: Parent Engagement Contract workflow (LIEC Heav'n)
-- Authoritative template: LIEC_Contrat_Engagement_Version_Actualisee_Model (v2026-actualisee)
-- Parent/legal tutor is the sole external signatory. Preview & explicit approval required before dispatch.

CREATE TABLE IF NOT EXISTS public.parent_contracts (
  id SERIAL PRIMARY KEY,
  contract_ref VARCHAR(64) UNIQUE NOT NULL,
  student_ref VARCHAR(64) NOT NULL,
  prospect_id INTEGER,
  eligibility_cycle_key VARCHAR(64) NOT NULL,
  template_version VARCHAR(32) NOT NULL DEFAULT 'v2026-actualisee',
  status VARCHAR(32) NOT NULL DEFAULT 'GENERATED',
  student_full_name VARCHAR(255) NOT NULL,
  parent_full_name VARCHAR(255),
  parent_relation VARCHAR(120),
  recipient_email VARCHAR(255),
  recipient_source VARCHAR(32),
  issue_date VARCHAR(32) NOT NULL,
  unsigned_storage_key TEXT,
  signed_storage_key TEXT,
  approved_pdf_sha256 VARCHAR(64),
  approved_pdf_base64 TEXT,
  approved_by VARCHAR(255),
  approved_at TIMESTAMPTZ,
  dispatched_by VARCHAR(255),
  dispatched_at TIMESTAMPTZ,
  resend_count INTEGER NOT NULL DEFAULT 0,
  returned_at TIMESTAMPTZ,
  returned_by VARCHAR(255),
  verified_by VARCHAR(255),
  verified_at TIMESTAMPTZ,
  verification_notes TEXT,
  provider_message_id VARCHAR(255),
  idempotency_key VARCHAR(128),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_parent_contracts_student_cycle_tpl
    UNIQUE (student_ref, eligibility_cycle_key, template_version)
);

CREATE INDEX IF NOT EXISTS idx_parent_contracts_student_ref
  ON public.parent_contracts (student_ref);

CREATE INDEX IF NOT EXISTS idx_parent_contracts_status
  ON public.parent_contracts (status);

CREATE INDEX IF NOT EXISTS idx_parent_contracts_prospect_id
  ON public.parent_contracts (prospect_id)
  WHERE prospect_id IS NOT NULL;
