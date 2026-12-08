import type { DBClient } from './db';

let publicIntakeSchemaEnsured = false;

/**
 * Additive, idempotent schema additions on `demandes` for Channel A (Online Registration).
 * Channel B (Manual Registration) remains completely untouched.
 */
export async function ensurePublicIntakeSchema(db: DBClient): Promise<void> {
  if (publicIntakeSchemaEnsured) return;

  await db
    .query(`ALTER TABLE demandes ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128)`)
    .catch(() => {});
  await db
    .query(`ALTER TABLE demandes ADD COLUMN IF NOT EXISTS intake_source VARCHAR(100) DEFAULT 'internal_manual'`)
    .catch(() => {});
  await db
    .query(`ALTER TABLE demandes ADD COLUMN IF NOT EXISTS intake_submitted_at TIMESTAMPTZ`)
    .catch(() => {});
  await db
    .query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_demandes_idempotency_key ON demandes (idempotency_key) WHERE idempotency_key IS NOT NULL`)
    .catch(() => {});
  await db
    .query(`CREATE INDEX IF NOT EXISTS idx_demandes_intake_source ON demandes (intake_source)`)
    .catch(() => {});

  // Additive Workstream A bilingual & English-normalisation columns (original columns untouched)
  await db
    .query(`ALTER TABLE demandes ADD COLUMN IF NOT EXISTS intake_original_language VARCHAR(16)`)
    .catch(() => {});
  await db
    .query(`ALTER TABLE demandes ADD COLUMN IF NOT EXISTS intake_english_translations_json JSONB`)
    .catch(() => {});
  await db
    .query(`ALTER TABLE demandes ADD COLUMN IF NOT EXISTS intake_translation_status VARCHAR(32)`)
    .catch(() => {});
  await db
    .query(`ALTER TABLE demandes ADD COLUMN IF NOT EXISTS intake_translation_source_hash VARCHAR(64)`)
    .catch(() => {});
  await db
    .query(`ALTER TABLE demandes ADD COLUMN IF NOT EXISTS intake_translated_at TIMESTAMPTZ`)
    .catch(() => {});
  await db
    .query(`ALTER TABLE demandes ADD COLUMN IF NOT EXISTS intake_translation_error TEXT`)
    .catch(() => {});

  publicIntakeSchemaEnsured = true;
}
