import { NextRequest, NextResponse } from 'next/server';
import { isExcludedFromActiveCandidates } from '@/lib/prospectPromotionGuard';
import { computeModuleCounters } from '@/lib/moduleCounters';
import { getDb } from '@/lib/db';
import {
  authenticateServerRequest,
  evaluateModuleAccess,
  applyFieldLevelAcl,
} from '@/lib/rbac';

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);

    if (!auth.success) {
      return auth.response;
    }

    const { user } = auth;
    const profile = user.business_profile;

    // Concurrently fetch all raw dataset
    const [
      demandesRes,
      notesRes,
      prospectsRes,
      candidatsRes,
      tasksRes,
      aviRes,
      prepaRes,
      invoicesRes,
      auditRes,
      usersRes,
      rolesRes,
      parentLinksRes,
      accRes,
      prepaPaymentsRes,
      prepaReceiptsRes,
      sessionTimeoutsRes,
    ] = await Promise.all([
      db.query('SELECT * FROM demandes ORDER BY id DESC'),
      db.query('SELECT * FROM demande_notes ORDER BY id ASC'),
      db.query('SELECT * FROM prospects ORDER BY id ASC'),
      db.query('SELECT * FROM candidats ORDER BY id DESC'),
      db.query('SELECT * FROM priority_tasks ORDER BY id ASC'),
      db.query('SELECT * FROM avi_requests ORDER BY id DESC'),
      db.query('SELECT * FROM prepa_cohorts ORDER BY id ASC'),
      db.query('SELECT * FROM invoices ORDER BY id DESC'),
      db.query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 50'),
      db.query(`SELECT u.id, u.name, u.email, u.business_profile, u.role, u.title, u.initials,
              u.active, u.suspended_at, u.suspended_by, u.created_at,
              COALESCE(ARRAY_AGG(ur.role_id) FILTER (WHERE ur.role_id IS NOT NULL), ARRAY[]::VARCHAR[]) as technical_roles
       FROM users u
       LEFT JOIN user_roles ur ON u.id = ur.user_id
       GROUP BY u.id, u.name, u.email, u.business_profile, u.role, u.title, u.initials, u.active, u.suspended_at, u.suspended_by, u.created_at
       ORDER BY u.id ASC`),
      db.query('SELECT * FROM roles ORDER BY id ASC'),
      db.query('SELECT * FROM parent_student_links ORDER BY parent_name ASC, student_name ASC'),
      db.query('SELECT * FROM accommodation_requests ORDER BY id DESC'),
      db.query('SELECT * FROM prepa_payments ORDER BY id DESC'),
      db.query('SELECT * FROM prepa_receipts ORDER BY id DESC'),
      db.query('SELECT * FROM role_session_timeouts ORDER BY id ASC').catch(() => ({ rows: [] })),
    ]);

    // Parse JSON fields on candidats
    const parsedCandidats = candidatsRes.rows.map((row: any) => ({
      ...row,
      jalons: JSON.parse(row.jalons_json || '[]'),
      voeux: JSON.parse(row.voeux_json || '[]'),
      notes: JSON.parse(row.notes_json || '[]'),
      pieces: JSON.parse(row.pieces_json || '[]'),
      history: JSON.parse(row.history_json || '[]'),
    }));

    // Parse JSON fields on accommodation requests
    const parsedAccommodation = accRes.rows.map((row: any) => ({
      ...row,
      history: JSON.parse(row.history_json || '[]'),
    }));

    // Apply Access Matrix according to PDF Section 3
    let filteredDemandes = demandesRes.rows;
    let filteredProspects = prospectsRes.rows;
    // Exclude invalid unqualified promotions (inactive prospects deactivated before qualification)
    // while preserving legitimately qualified candidates (including those later Dropped / cancelled).
    const prospectByRef = new Map<string, any>();
    const prospectByEmail = new Map<string, any>();
    for (const p of prospectsRes.rows || []) {
      if (p.converted_candidate_ref) prospectByRef.set(String(p.converted_candidate_ref).toLowerCase(), p);
      if (p.email) prospectByEmail.set(String(p.email).toLowerCase(), p);
    }
    let filteredCandidats = parsedCandidats.filter((c: any) => {
      const linked =
        prospectByRef.get(String(c.ref || '').toLowerCase()) ||
        prospectByEmail.get(String(c.email || '').toLowerCase()) ||
        null;
      return !isExcludedFromActiveCandidates(c, linked);
    });
    let filteredAviRequests = aviRes.rows;
    let filteredInvoices = invoicesRes.rows;
    let filteredAuditLogs = auditRes.rows;
    let filteredUsers = usersRes.rows;
    let filteredRoles = rolesRes.rows;
    let filteredTasks = tasksRes.rows;
    let filteredPrepaCohorts = prepaRes.rows;
    let filteredParentLinks = parentLinksRes.rows;
    let filteredAccommodation = parsedAccommodation;
    let filteredPrepaPayments = prepaPaymentsRes.rows;
    let filteredPrepaReceipts = prepaReceiptsRes.rows;

    if (profile === 'Secretary') {
      // Secretary: Denied by default from General Finance & Audit
      filteredInvoices = [];
      filteredPrepaPayments = [];
      filteredPrepaReceipts = [];
      filteredAuditLogs = [];
      filteredUsers = [];
      filteredRoles = [];

      // Field-level ACL on Student Records
      filteredCandidats = parsedCandidats.map((c) =>
        applyFieldLevelAcl(user, 'candidats', c)
      );

      // Redact protected AVI financial snapshots, commissions & settlement amounts for Secretary intake scope
      filteredAviRequests = aviRes.rows.map((r: any) => {
        const {
          financial_snapshot_json: _fs,
          liec_retained_eur: _lr,
          total_interest_eur: _ti,
          amount_eur: _ae,
          amount_usd: _au,
          amount_xaf: _ax,
          ...safeAdminFields
        } = r;
        return safeAdminFields;
      });
    } else if (profile === 'Finance Officer') {
      // Finance Officer: Denied from internal secretary intake prospects, prepa content, user management & audit
      filteredProspects = [];
      filteredPrepaCohorts = [];
      filteredAuditLogs = [];
      filteredUsers = [];
      filteredRoles = [];

      // Tasks filtered to financial & AVI follow-ups
      filteredTasks = tasksRes.rows.filter(
        (t: any) =>
          t.category?.toLowerCase().includes('avi') ||
          t.category?.toLowerCase().includes('finance') ||
          t.title?.toLowerCase().includes('avi') ||
          t.title?.toLowerCase().includes('caution') ||
          t.title?.toLowerCase().includes('garant')
      );
    }

    const moduleCounters = computeModuleCounters({
      demandes: filteredDemandes,
      prospects: filteredProspects,
      candidats: filteredCandidats,
      accommodationRequests: filteredAccommodation,
    });

    return NextResponse.json({
      engine: db.engine,
      currentUser: user,
      rbacProfile: profile,
      technicalRoles: user.technical_roles,
      moduleCounters,
      demandes: filteredDemandes,
      demandeNotes: notesRes.rows,
      prospects: filteredProspects,
      candidats: filteredCandidats,
      priorityTasks: filteredTasks,
      aviRequests: filteredAviRequests,
      prepaCohorts: filteredPrepaCohorts,
      invoices: filteredInvoices,
      auditLogs: filteredAuditLogs,
      users: filteredUsers,
      roles: filteredRoles,
      parentStudentLinks: filteredParentLinks,
      accommodationRequests: filteredAccommodation,
      prepaPayments: filteredPrepaPayments,
      prepaReceipts: filteredPrepaReceipts,
      sessionTimeouts: sessionTimeoutsRes?.rows || [],
    });
  } catch (error: any) {
    console.error('Error in workspace RBAC query:', error);
    return NextResponse.json(
      { error: 'Erreur lors du chargement des données PostgreSQL', details: error?.message },
      { status: 500 }
    );
  }
}
