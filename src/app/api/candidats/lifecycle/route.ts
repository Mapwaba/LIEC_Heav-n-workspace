import { NextRequest, NextResponse } from 'next/server';
import { getDb, withTransaction } from '../../../../lib/db';
import { authenticateServerRequest, evaluateModuleAccess } from '../../../../lib/rbac';
import {
  isRecordClosed,
  LifecycleEventType,
} from '../../../../lib/studentLifecycle';
import { executeLifecycleTransaction, recordCorrectionEvent } from '../../../../lib/lifecycleTransaction';
import { LIFECYCLE_DEPS, isLifecycleAdmin, isUniqueViolation } from '../../../../lib/lifecycleDeps';

async function ensureLifecycleSchema(db: any) {
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS admission_status VARCHAR(64)`).catch(() => {});
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS procedure_status VARCHAR(32)`).catch(() => {});
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS initial_consular_appointment_date VARCHAR(32)`).catch(() => {});
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS second_consular_appointment_date VARCHAR(32)`).catch(() => {});
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS visa_received_at TIMESTAMPTZ`).catch(() => {});
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS closing_code VARCHAR(64)`).catch(() => {});
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS closing_notes TEXT`).catch(() => {});
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS retention_start_at TIMESTAMPTZ`).catch(() => {});
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS archive_due_at TIMESTAMPTZ`).catch(() => {});
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS deletion_due_at TIMESTAMPTZ`).catch(() => {});
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS retention_status VARCHAR(32) DEFAULT 'ACTIVE'`).catch(() => {});
  await db.query(`ALTER TABLE public.candidats ADD COLUMN IF NOT EXISTS legal_review_status VARCHAR(32) DEFAULT 'REQUIRES_REVIEW'`).catch(() => {});
  await db.query(`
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
    )
  `).catch(() => {});
}

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    const access = evaluateModuleAccess(auth.user, 'candidats');
    if (!access.allowed) {
      return NextResponse.json({ error: access.reason || 'Forbidden' }, { status: 403 });
    }

    const ref = new URL(req.url).searchParams.get('ref');
    if (!ref) {
      return NextResponse.json({ error: 'Candidate ref is required' }, { status: 400 });
    }

    await ensureLifecycleSchema(db);

    const candRes = await db.query('SELECT * FROM public.candidats WHERE ref = $1', [ref]);
    if (candRes.rows.length === 0) {
      return NextResponse.json({ error: `Candidate ${ref} not found` }, { status: 404 });
    }

    const eventsRes = await db.query(
      `SELECT * FROM public.student_lifecycle_events WHERE candidate_ref = $1 ORDER BY occurred_at DESC, id DESC`,
      [ref]
    );

    const cand = candRes.rows[0];
    const needsManualReview = !cand.admission_status || !cand.procedure_status;
    return NextResponse.json({
      ok: true,
      ref,
      is_closed: isRecordClosed(cand),
      needs_manual_review: needsManualReview,
      lifecycle: {
        admission_status: cand.admission_status ?? null,
        procedure_status: cand.procedure_status ?? null,
        initial_consular_appointment_date: cand.initial_consular_appointment_date || null,
        second_consular_appointment_date: cand.second_consular_appointment_date || null,
        visa_received_at: cand.visa_received_at || null,
        closing_code: cand.closing_code || null,
        closing_notes: cand.closing_notes || cand.closure_note || null,
        closed_at: cand.closed_at || null,
        closed_by: cand.closed_by || null,
        reopened_at: cand.reopened_at || null,
        reopened_by: cand.reopened_by || null,
        reopen_reason: cand.reopen_reason || null,
        reopened_for_correction: Boolean(cand.reopened_for_correction),
        legal_review_status: cand.legal_review_status || 'REQUIRES_REVIEW',
      },
      events: eventsRes.rows,
    });
  } catch (err: any) {
    console.error('GET /api/candidats/lifecycle error:', err);
    return NextResponse.json({ error: err?.message || 'Internal error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    const access = evaluateModuleAccess(auth.user, 'candidats');
    if (!access.allowed || access.scope === 'relevant_avi_only') {
      return NextResponse.json(
        { error: 'Forbidden: Your role cannot execute student lifecycle transitions.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const ref = (body.ref || '').trim();
    const isAdmin = isLifecycleAdmin(auth.user);

    // Q10: auditable correction of a historical lifecycle event (never an UPDATE/DELETE)
    if (body.action === 'correct_event') {
      if (!ref) return NextResponse.json({ error: 'ref is required' }, { status: 400 });
      const corr = await withTransaction(db, (tx) =>
        recordCorrectionEvent(tx, {
          ref,
          originalEventId: Number(body.originalEventId),
          actorEmail: auth.user.email,
          isAdmin,
          reason: String(body.reason || ''),
          correction: body.correction || {},
        })
      );
      return NextResponse.json(corr.body, { status: corr.status });
    }

    const event = (body.event || '').trim() as LifecycleEventType;
    if (!ref || !event) {
      return NextResponse.json({ error: 'ref and event are required' }, { status: 400 });
    }

    await ensureLifecycleSchema(db);

    const result = await withTransaction(db, (tx) =>
      executeLifecycleTransaction(
        tx,
        {
          ref,
          event,
          actorEmail: auth.user.email,
          actorRole: auth.user.business_profile,
          isAdmin,
          body,
          idempotencyKey: req.headers.get('idempotency-key'),
        },
        LIFECYCLE_DEPS
      )
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (err: any) {
    if (isUniqueViolation(err)) {
      return NextResponse.json(
        { ok: false, code: 'IDEMPOTENCY_KEY_CONFLICT', error: 'A concurrent request with the same Idempotency-Key was already processed.' },
        { status: 409 }
      );
    }
    console.error('POST /api/candidats/lifecycle error:', err);
    return NextResponse.json({ error: err?.message || 'Internal error' }, { status: 500 });
  }
}
