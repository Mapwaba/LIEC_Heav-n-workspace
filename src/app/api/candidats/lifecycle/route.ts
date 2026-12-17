import { NextRequest, NextResponse } from 'next/server';
import { getDb, withTransaction } from '../../../../lib/db';
import { authenticateServerRequest, evaluateModuleAccess } from '../../../../lib/rbac';
import {
  validateLifecycleTransition,
  isRecordClosed,
  LifecycleEventType,
} from '../../../../lib/studentLifecycle';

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
        retention_start_at: cand.retention_start_at || null,
        archive_due_at: cand.archive_due_at || null,
        deletion_due_at: cand.deletion_due_at || null,
        retention_status: cand.retention_status || 'ACTIVE',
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
    const event = (body.event || '').trim() as LifecycleEventType;
    if (!ref || !event) {
      return NextResponse.json({ error: 'ref and event are required' }, { status: 400 });
    }

    await ensureLifecycleSchema(db);

    const isAdmin =
      auth.user.business_profile === 'Admin' ||
      (auth.user.technical_roles || []).includes('admin') ||
      (auth.user.technical_roles || []).includes('lh_security_admin');

    const result = await withTransaction(db, async (tx) => {
      const candRes = await tx.query('SELECT * FROM public.candidats WHERE ref = $1 FOR UPDATE', [ref]);
      if (candRes.rows.length === 0) {
        return { status: 404, body: { error: `Candidate ${ref} not found` } };
      }

      const cand = candRes.rows[0];
      const validation = validateLifecycleTransition(cand, {
        event,
        actorEmail: auth.user.email,
        actorRole: auth.user.business_profile,
        isAdmin,
        note: body.note,
        eligibilityConfirmed: Boolean(body.eligibilityConfirmed),
        registrationCompleted: Boolean(body.registrationCompleted),
        firstInstalmentVerified: Boolean(body.firstInstalmentVerified),
        partnerConfirmed: Boolean(body.partnerConfirmed),
        adminApproved: Boolean(body.adminApproved),
        parentCapacityVerified: Boolean(body.parentCapacityVerified),
        consularAppointmentDate: body.consularAppointmentDate,
        visaReceivedConfirmed: Boolean(body.visaReceivedConfirmed),
        closingCode: body.closingCode,
        closingNotes: body.closingNotes,
        reopenReason: body.reopenReason,
      });

      if (!validation.ok || !validation.updates || !validation.eventRecord) {
        const status = validation.code === 'FORBIDDEN' ? 403 : validation.code === 'RECORD_CLOSED' ? 409 : 400;
        return {
          status,
          body: { error: validation.error || 'Lifecycle transition rejected', code: validation.code },
        };
      }

      const u = validation.updates;
      const ev = validation.eventRecord;

      const history = JSON.parse(cand.history_json || '[]');
      history.unshift({
        timestamp: ev.occurred_at.replace('T', ' ').substring(0, 19),
        action: `Lifecycle: ${ev.event_type} (${ev.new_admission_status} / ${ev.new_procedure_status})`,
        actor: ev.actor,
        note: ev.note,
      });

      const updateRes = await tx.query(
        `UPDATE public.candidats
         SET admission_status = $1,
             procedure_status = $2,
             initial_consular_appointment_date = COALESCE($3, initial_consular_appointment_date),
             second_consular_appointment_date = COALESCE($4, second_consular_appointment_date),
             visa_received_at = COALESCE($5, visa_received_at),
             closure_status = CASE WHEN $17 = 'CASE_REOPENED' THEN NULL ELSE COALESCE($6, closure_status) END,
             closing_code = COALESCE($7, closing_code),
             closing_notes = COALESCE($8, closing_notes),
             closure_note = COALESCE($8, closure_note),
             closed_by = COALESCE($9, closed_by),
             closed_at = COALESCE($10, closed_at),
             reopened_by = COALESCE($11, reopened_by),
             reopened_at = COALESCE($12, reopened_at),
             reopen_reason = COALESCE($13, reopen_reason),
             retention_start_at = COALESCE($14, retention_start_at),
             archive_due_at = CASE WHEN $17 = 'CASE_REOPENED' THEN NULL ELSE COALESCE($15, archive_due_at) END,
             deletion_due_at = CASE WHEN $17 = 'CASE_REOPENED' THEN NULL ELSE COALESCE($16, deletion_due_at) END,
             retention_status = COALESCE($18, retention_status),
             legal_review_status = COALESCE($19, legal_review_status),
             history_json = $20
         WHERE ref = $21
           AND (
             $17 <> 'CASE_REOPENED'
             OR procedure_status IN ('Close complete', 'Close incomplete')
             OR closure_status IN ('CLOSED_COMPLETE', 'CLOSED_INCOMPLETE')
           )`,
        [
          u.admission_status,
          u.procedure_status,
          u.initial_consular_appointment_date ?? null,
          u.second_consular_appointment_date ?? null,
          u.visa_received_at ?? null,
          u.closure_status ?? null,
          u.closing_code ?? null,
          u.closing_notes ?? null,
          u.closed_by ?? null,
          u.closed_at ?? null,
          u.reopened_by ?? null,
          u.reopened_at ?? null,
          u.reopen_reason ?? null,
          u.retention_start_at ?? null,
          u.archive_due_at ?? null,
          u.deletion_due_at ?? null,
          event,
          u.retention_status ?? null,
          u.legal_review_status ?? null,
          JSON.stringify(history),
          ref,
        ]
      );

      if ((updateRes.rowCount ?? 0) !== 1) {
        if (event === 'CASE_REOPENED') {
          return {
            status: 409,
            body: {
              ok: false,
              code: 'RECORD_NOT_CLOSED',
              error: `Candidate ${ref} is already open or was modified concurrently.`,
            },
          };
        }
        throw new Error(`LIFECYCLE_UPDATE_ROWCOUNT_MISMATCH: Expected 1 row updated for ${ref}, got ${updateRes.rowCount ?? 0}.`);
      }

      await tx.query(
        `INSERT INTO public.student_lifecycle_events (
          candidate_ref, event_type,
          previous_admission_status, new_admission_status,
          previous_procedure_status, new_procedure_status,
          actor_email, occurred_at, note, metadata_json
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          ref,
          ev.event_type,
          ev.previous_admission_status,
          ev.new_admission_status,
          ev.previous_procedure_status,
          ev.new_procedure_status,
          ev.actor,
          ev.occurred_at,
          ev.note,
          JSON.stringify(ev.metadata || {}),
        ]
      );

      // Mandatory transactional audit log (no .catch() — failure aborts & rolls back transaction)
      await tx.query(
        `INSERT INTO public.audit_logs (actor, action, entity_ref, outcome, details)
         VALUES ($1, $2, $3, 'Succès', $4)`,
        [
          ev.actor,
          `STUDENT_LIFECYCLE_${ev.event_type}`,
          ref,
          JSON.stringify({
            previous_admission_status: ev.previous_admission_status,
            new_admission_status: ev.new_admission_status,
            previous_procedure_status: ev.previous_procedure_status,
            new_procedure_status: ev.new_procedure_status,
            note: ev.note,
          }),
        ]
      );

      const persistedClosureStatus = event === 'CASE_REOPENED' ? null : (u.closure_status ?? null);
      return {
        status: 200,
        body: {
          ok: true,
          ref,
          admission_status: u.admission_status,
          procedure_status: u.procedure_status,
          closure_status: persistedClosureStatus,
          is_closed: isRecordClosed({
            procedure_status: u.procedure_status,
            closure_status: persistedClosureStatus,
          }),
          event: ev,
        },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (err: any) {
    console.error('POST /api/candidats/lifecycle error:', err);
    return NextResponse.json({ error: err?.message || 'Internal error' }, { status: 500 });
  }
}
