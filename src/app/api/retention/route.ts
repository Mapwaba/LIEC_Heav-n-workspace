import { NextRequest, NextResponse } from 'next/server';
import { getDb, withTransaction } from '@/lib/db';
import { authenticateServerRequest, canManageDocumentRetention } from '@/lib/rbac';
import { deleteDocument } from '@/lib/storage';
import { recordLifecycleEvent } from '@/lib/lifecycleTransaction';
import { isLifecycleAdmin } from '@/lib/lifecycleDeps';
import {
  evaluateRetentionEligibility,
  evaluatePurgeGuard,
  collectDeletionItems,
} from '@/lib/retentionPolicy';
import {
  applyLegalReviewDecision,
  startDeletionOperation,
  processDeletionOperation,
  RetentionDeps,
  RetentionActor,
} from '@/lib/retentionDeletion';

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-email, x-user-lang',
  };
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders(),
  });
}

const RETENTION_DEPS: RetentionDeps = {
  withTransaction,
  recordLifecycleEvent,
  evaluatePurgeGuard,
  collectDeletionItems,
  deleteObject: async (key: string) => {
    const r = await deleteDocument(key);
    return { success: r.success, error: r.error };
  },
};

function actorOf(user: any): RetentionActor {
  return { email: user.email, label: `${user.name} (${user.business_profile})`, isAdmin: isLifecycleAdmin(user) };
}

/**
 * 11-month retention status for display (authoritative policy in src/lib/retentionPolicy.ts).
 */
export function computeRetentionStatus(cand: {
  ref: string;
  full_name?: string;
  email?: string;
  qualified_at?: string | null;
  qualification_status?: string | null;
  admission_status?: string | null;
  visa_received_at?: string | null;
  documents_purged?: boolean | null;
  legal_review_status?: string | null;
}) {
  const legalHold = cand.legal_review_status === 'LEGAL_HOLD';
  const deletionApproved = cand.legal_review_status === 'APPROVED_FOR_DELETION';
  if (cand.documents_purged) {
    return { status: 'PURGED' as const, statusLabel: 'Purged (Compliant)', deadline: null, daysRemaining: null, isExpired: false, eligibleEarlyPurge: false, requiresReview: false, legalHold, deletionApproved };
  }
  const el = evaluateRetentionEligibility(cand);
  if (!cand.qualified_at) {
    return {
      status: 'REQUIRES_REVIEW' as const,
      statusLabel: 'Requires Review (Missing Qualification Date)',
      deadline: null,
      daysRemaining: null,
      isExpired: false,
      eligibleEarlyPurge: el.earlyEligible,
      requiresReview: true,
      legalHold,
      deletionApproved,
    };
  }
  let status: 'LEGAL_HOLD' | 'ELIGIBLE_EARLY_PURGE' | 'DUE_FOR_PURGE' | 'ACTIVE';
  let statusLabel: string;
  if (legalHold) {
    status = 'LEGAL_HOLD';
    statusLabel = 'Legal Hold (Deletion Blocked)';
  } else if (el.standardEligible) {
    status = 'DUE_FOR_PURGE';
    statusLabel = 'Deadline Reached (Due for Deletion)';
  } else if (el.earlyEligible) {
    status = 'ELIGIBLE_EARLY_PURGE';
    statusLabel = 'Visa Received (Eligible for Early Purge)';
  } else {
    status = 'ACTIVE';
    statusLabel = `${el.daysRemaining} days remaining`;
  }
  return {
    status,
    statusLabel,
    qualifiedAt: cand.qualified_at,
    deadline: el.deadline,
    daysRemaining: el.daysRemaining,
    isExpired: el.standardEligible,
    eligibleEarlyPurge: el.earlyEligible,
    requiresReview: false,
    legalHold,
    deletionApproved,
  };
}

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    const { user } = auth;
    if (!canManageDocumentRetention(user)) {
      return NextResponse.json(
        { error: 'Forbidden: Access denied to student document retention management.' },
        { status: 403, headers: corsHeaders() }
      );
    }

    const { searchParams } = new URL(req.url);

    // Operational visibility into unfinished deletion operations
    if (searchParams.get('view') === 'deletion_operations') {
      const ops = await db.query(
        `SELECT o.*, (SELECT COUNT(*)::int FROM document_deletion_items i WHERE i.operation_id = o.id AND i.status <> 'DELETED') AS outstanding_items
         FROM document_deletion_operations o
         WHERE o.status <> 'COMPLETED'
         ORDER BY o.updated_at DESC LIMIT 100`
      );
      return NextResponse.json({ ok: true, operations: ops.rows }, { headers: corsHeaders() });
    }

    const filter = (searchParams.get('filter') || 'all').toLowerCase(); // all | due | eligible | purged | review | hold

    const res = await db.query(`
      SELECT c.ref, c.full_name, c.email, c.program, c.application_year, c.qualified_at, c.qualification_status,
             c.admission_status, c.visa_received_at, c.visa_status, c.visa_decision_date, c.documents_purged,
             c.legal_review_status, c.legal_hold_by, c.legal_hold_at, c.legal_hold_reason,
             c.deletion_approved_by, c.deletion_approved_at, c.pieces_json
      FROM candidats c
      ORDER BY c.id DESC
    `);
    const candidates = res.rows.map((row: any) => {
      const retention = computeRetentionStatus(row);
      let pieceCount = 0;
      try {
        const pieces = JSON.parse(row.pieces_json || '[]');
        pieceCount = Array.isArray(pieces) ? pieces.length : 0;
      } catch {
        pieceCount = 0;
      }
      return {
        ref: row.ref,
        full_name: row.full_name,
        email: row.email,
        program: row.program,
        application_year: row.application_year || '2027–2028',
        qualified_at: row.qualified_at,
        qualification_status: row.qualification_status || (row.qualified_at ? 'QUALIFIED' : 'REQUIRES_REVIEW'),
        admission_status: row.admission_status,
        visa_received_at: row.visa_received_at,
        visa_status: row.visa_status || 'Not Applied',
        visa_decision_date: row.visa_decision_date,
        documents_purged: !!row.documents_purged,
        legal_review_status: row.legal_review_status || 'REQUIRES_REVIEW',
        legal_hold_by: row.legal_hold_by,
        legal_hold_at: row.legal_hold_at,
        legal_hold_reason: row.legal_hold_reason,
        deletion_approved_by: row.deletion_approved_by,
        deletion_approved_at: row.deletion_approved_at,
        piece_count: pieceCount,
        retention,
      };
    });

    const filtered = candidates.filter((c: any) => {
      if (filter === 'due') return c.retention.status === 'DUE_FOR_PURGE';
      if (filter === 'eligible') return c.retention.eligibleEarlyPurge && !c.documents_purged;
      if (filter === 'purged') return c.documents_purged;
      if (filter === 'review') return c.retention.requiresReview;
      if (filter === 'hold') return c.retention.legalHold;
      return true;
    });

    const counts = {
      total: candidates.length,
      active: candidates.filter((c: any) => c.retention.status === 'ACTIVE').length,
      due: candidates.filter((c: any) => c.retention.status === 'DUE_FOR_PURGE').length,
      eligibleEarly: candidates.filter((c: any) => c.retention.eligibleEarlyPurge && !c.documents_purged).length,
      purged: candidates.filter((c: any) => c.documents_purged).length,
      requiresReview: candidates.filter((c: any) => c.retention.requiresReview).length,
      legalHold: candidates.filter((c: any) => c.retention.legalHold).length,
    };

    const logsRes = await db.query(`SELECT * FROM document_retention_logs ORDER BY purged_at DESC LIMIT 20`);

    return NextResponse.json({ ok: true, counts, candidates: filtered, recentLogs: logsRes.rows }, { headers: corsHeaders() });
  } catch (error: any) {
    console.error('Error fetching retention status:', error);
    return NextResponse.json({ error: error?.message }, { status: 500, headers: corsHeaders() });
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    const { user } = auth;
    if (!canManageDocumentRetention(user)) {
      return NextResponse.json(
        { error: 'Forbidden: You do not have permission to manage document retention.' },
        { status: 403, headers: corsHeaders() }
      );
    }
    const actor = actorOf(user);

    const body = await req.json();
    const action = String(body.action || 'early_purge_visa').toLowerCase();
    const reason = String(body.reason_notes || body.notes || body.reason || '').trim();
    const rawRef = String(body.student_ref || body.ref || '').trim();

    // Admin-only Legal Hold and deletion approval (Q4a / Q4b)
    if (action === 'set_legal_hold' || action === 'release_legal_hold' || action === 'approve_deletion') {
      if (!rawRef) return NextResponse.json({ error: 'Student reference (student_ref) is required.' }, { status: 400, headers: corsHeaders() });
      const ref = await resolveRef(db, rawRef);
      if (!ref) return NextResponse.json({ error: `Student ${rawRef} not found.` }, { status: 404, headers: corsHeaders() });
      const decision = action === 'set_legal_hold' ? 'SET_LEGAL_HOLD' : action === 'release_legal_hold' ? 'RELEASE_LEGAL_HOLD' : 'APPROVE_DELETION';
      const r = await applyLegalReviewDecision(db, { ref, decision, reason, actor }, RETENTION_DEPS);
      return NextResponse.json(r.body, { status: r.status, headers: corsHeaders() });
    }

    // Retry / reconcile an unfinished deletion operation
    if (action === 'retry_deletion_operation') {
      const opId = Number(body.operation_id);
      if (!Number.isInteger(opId) || opId <= 0) {
        return NextResponse.json({ error: 'operation_id is required.' }, { status: 400, headers: corsHeaders() });
      }
      const r = await processDeletionOperation(db, { operationId: opId, actor }, RETENTION_DEPS);
      return NextResponse.json(r.body, { status: r.status, headers: corsHeaders() });
    }

    // Batch: only approved, non-held, eligible records (Legal Hold excluded in SQL and re-checked under lock)
    if (action === 'batch_deadline_purge') {
      const candidatesRes = await db.query(
        `SELECT ref, qualified_at, admission_status, visa_received_at, documents_purged, legal_review_status
         FROM candidats
         WHERE documents_purged = FALSE
           AND legal_review_status = 'APPROVED_FOR_DELETION'
           AND qualified_at IS NOT NULL`
      );
      const results: Array<{ ref: string; status: number; outcome: any }> = [];
      for (const cand of candidatesRes.rows) {
        const g = evaluatePurgeGuard(cand);
        if (!g.allowed || !g.eligibility.standardEligible) continue;
        const started = await startDeletionOperation(db, { ref: cand.ref, actor, requestedTrigger: 'deadline_purge' }, RETENTION_DEPS);
        if (started.status !== 201) {
          results.push({ ref: cand.ref, status: started.status, outcome: started.body });
          continue;
        }
        const processed = await processDeletionOperation(db, { operationId: started.body.operation_id, actor }, RETENTION_DEPS);
        results.push({ ref: cand.ref, status: processed.status, outcome: processed.body });
      }
      return NextResponse.json(
        {
          ok: true,
          action: 'batch_deadline_purge',
          purgedRefs: results.filter((r) => r.status === 200).map((r) => r.ref),
          failedRefs: results.filter((r) => r.status !== 200).map((r) => r.ref),
          results,
        },
        { headers: corsHeaders() }
      );
    }

    if (action !== 'early_purge_visa' && action !== 'deadline_purge') {
      return NextResponse.json({ error: `Unsupported retention action: ${action}` }, { status: 400, headers: corsHeaders() });
    }
    if (!rawRef) return NextResponse.json({ error: 'Student reference (student_ref) is required.' }, { status: 400, headers: corsHeaders() });
    const ref = await resolveRef(db, rawRef);
    if (!ref) return NextResponse.json({ error: `Student ${rawRef} not found.` }, { status: 404, headers: corsHeaders() });

    const started = await startDeletionOperation(db, { ref, actor, requestedTrigger: action }, RETENTION_DEPS);
    if (started.status !== 201) {
      return NextResponse.json(started.body, { status: started.status, headers: corsHeaders() });
    }
    const processed = await processDeletionOperation(db, { operationId: started.body.operation_id, actor }, RETENTION_DEPS);
    return NextResponse.json(
      { ...processed.body, success: processed.status === 200, student_ref: ref, trigger_reason: started.body.trigger_reason },
      { status: processed.status, headers: corsHeaders() }
    );
  } catch (error: any) {
    console.error('Error during document retention operation:', error);
    return NextResponse.json({ error: error?.message }, { status: 500, headers: corsHeaders() });
  }
}

async function resolveRef(db: any, rawRef: string): Promise<string | null> {
  const r = await db.query(
    `SELECT ref FROM candidats WHERE ref = $1 OR ref = $2 OR LOWER(ref) = LOWER($1) LIMIT 1`,
    [rawRef, `#${rawRef.replace(/^#/, '')}`]
  );
  return r.rows[0]?.ref || null;
}
