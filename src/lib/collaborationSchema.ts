import type { DBClient } from './db';

let collaborationSchemaEnsured = false;

/**
 * Safe, idempotent, reversible schema additions for:
 * 1. User profile photos (avatar_key, avatar_updated_at on users)
 * 2. Student record-level live presence (student_record_presence)
 * 3. Event-driven student record update notifications (student_record_events)
 *
 * Rollback SQL:
 *   DROP TABLE IF EXISTS student_record_events;
 *   DROP TABLE IF EXISTS student_record_presence;
 *   ALTER TABLE users DROP COLUMN IF EXISTS avatar_key;
 *   ALTER TABLE users DROP COLUMN IF EXISTS avatar_updated_at;
 */
export async function ensureCollaborationSchema(db: DBClient): Promise<void> {
  if (collaborationSchemaEnsured) return;

  // 1. User profile photo reference columns (never Base64 in PostgreSQL)
  await db
    .query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_key VARCHAR(512)`)
    .catch(() => {});
  await db
    .query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_updated_at TIMESTAMPTZ`)
    .catch(() => {});
  await db
    .query(`ALTER TABLE candidats ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1`)
    .catch(() => {});
  await db
    .query(`ALTER TABLE candidats ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`)
    .catch(() => {});

  // 2. Dedicated student record-level presence (separate from global user_presence)
  await db.query(`
    CREATE TABLE IF NOT EXISTS student_record_presence (
      id SERIAL PRIMARY KEY,
      record_ref VARCHAR(100) NOT NULL,
      user_id VARCHAR(100) NOT NULL,
      session_id VARCHAR(120) NOT NULL,
      tab_id VARCHAR(120) NOT NULL,
      last_heartbeat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '45 seconds'),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT uq_student_record_presence UNIQUE (record_ref, user_id, session_id, tab_id)
    );
  `);
  await db
    .query(`CREATE INDEX IF NOT EXISTS idx_srp_record_expires ON student_record_presence (record_ref, expires_at);`)
    .catch(() => {});
  await db
    .query(`CREATE INDEX IF NOT EXISTS idx_srp_expires ON student_record_presence (expires_at);`)
    .catch(() => {});

  // 3. Lightweight metadata-only student record update events (no PII, no full payload)
  await db.query(`
    CREATE TABLE IF NOT EXISTS student_record_events (
      id SERIAL PRIMARY KEY,
      record_ref VARCHAR(100) NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      updated_by_user_id VARCHAR(100) NOT NULL,
      changed_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await db
    .query(`CREATE INDEX IF NOT EXISTS idx_sre_record_id ON student_record_events (record_ref, id);`)
    .catch(() => {});

  collaborationSchemaEnsured = true;
}

export interface RecordUpdatedEventPayload {
  recordRef: string;
  version: number;
  updatedByUserId: string;
  changedFields: string[];
}

/**
 * Emits a lightweight student-record-updated event AFTER a successful database commit.
 * Never broadcasts PII or full record payloads.
 */
export async function emitStudentRecordUpdatedEvent(
  db: DBClient,
  payload: RecordUpdatedEventPayload
): Promise<void> {
  try {
    await ensureCollaborationSchema(db);
    const { recordRef, version, updatedByUserId, changedFields } = payload;
    const res = await db.query(
      `INSERT INTO student_record_events (record_ref, version, updated_by_user_id, changed_fields, created_at)
       VALUES ($1, $2, $3, $4::jsonb, NOW())
       RETURNING id, created_at`,
      [recordRef, version, updatedByUserId, JSON.stringify(changedFields)]
    );

    const row = res.rows[0];
    if (db.engine === 'pg' && row) {
      const notifyPayload = JSON.stringify({
        id: row.id,
        record_ref: recordRef,
        version,
        updated_by_user_id: updatedByUserId,
        changed_fields: changedFields,
        updated_at: row.created_at,
      });
      await db.query(`SELECT pg_notify('student_record_events', $1)`, [notifyPayload]).catch(() => {});
    }

    // Keep table compact (retain last 24h of lightweight event metadata)
    await db
      .query(`DELETE FROM student_record_events WHERE created_at < NOW() - INTERVAL '24 hours'`)
      .catch(() => {});
  } catch (err) {
    console.warn('[COLLABORATION] Failed to emit student_record_updated event:', err);
  }
}
