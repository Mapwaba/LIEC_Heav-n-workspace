import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { authenticateServerRequest } from '@/lib/rbac';
import { sendEmail } from '@/lib/emailService';
import { generateParentContractPdf } from '@/lib/parentContractPdf';
import {
  approveContractForDispatch,
  dispatchParentContract,
  generateParentContract,
  markContractPreviewed,
  recordReturnedSignedContract,
  resendParentContract,
  verifyReturnedSignedContract,
  type ContractEmailAdapter,
  type ContractStorageAdapter,
} from '@/lib/parentContractWorkflow';

export const dynamic = 'force-dynamic';

function isFinanceOnlyUser(user: any): boolean {
  const scope = (user?.student_scope || '').toLowerCase();
  const profile = (user?.business_profile || user?.role || '').toLowerCase();
  return scope === 'relevant_avi_only' || profile.includes('finance');
}

function buildDefaultEmailAdapter(): ContractEmailAdapter {
  return {
    async sendContractEmail(params) {
      const res = await sendEmail({
        to: params.to,
        subject: params.subject,
        html: params.html,
        text: params.text,
        idempotencyKey: params.idempotencyKey,
        attachments: [
          {
            filename: params.filename,
            content: Buffer.from(params.pdfBytes),
          },
        ],
      });
      return {
        ok: Boolean(res.success),
        messageId: res.messageId,
        error: res.error,
      };
    },
  };
}

function buildOnDemandPdfStorageAdapter(db: any): ContractStorageAdapter {
  const memoryStore = new Map<string, Uint8Array>();
  return {
    async storePdf(key, pdfBytes) {
      memoryStore.set(key, pdfBytes);
      return key;
    },
    async readPdf(key) {
      const cached = memoryStore.get(key);
      if (cached) return cached;
      const refMatch = key.match(/(CTR-[A-Z0-9-]+)/);
      if (!refMatch) throw new Error(`Unable to resolve contract PDF for key ${key}`);
      const res = await db.query(
        `SELECT contract_ref, student_full_name, parent_full_name, parent_relation, issue_date
         FROM parent_contracts WHERE contract_ref = $1`,
        [refMatch[1]]
      );
      if (!res.rows.length) throw new Error(`Contract ${refMatch[1]} not found.`);
      const row = res.rows[0];
      return generateParentContractPdf({
        contractRef: row.contract_ref,
        studentFullName: row.student_full_name,
        parentFullName: row.parent_full_name || 'Parent / Tuteur légal',
        parentRelation: row.parent_relation || 'Parent / Tuteur légal',
        issueDate: row.issue_date,
      });
    },
  };
}

export async function GET(req: NextRequest) {
  const db = await getDb();
  const auth = await authenticateServerRequest(req, db);
  if (!auth.success || !auth.user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (isFinanceOnlyUser(auth.user)) {
    return NextResponse.json(
      { error: 'Forbidden: Finance Officer accounts cannot access parent contracts.' },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(req.url);
  const studentRef = searchParams.get('student_ref');
  const contractRef = searchParams.get('contract_ref');
  const download = searchParams.get('download') === '1';

  if (contractRef && download) {
    const res = await db.query(`SELECT * FROM parent_contracts WHERE contract_ref = $1`, [contractRef]);
    if (!res.rows.length) {
      return NextResponse.json({ error: 'Contract not found.' }, { status: 404 });
    }
    const row = res.rows[0];
    const pdfBytes = await generateParentContractPdf({
      contractRef: row.contract_ref,
      studentFullName: row.student_full_name,
      parentFullName: row.parent_full_name || 'Parent / Tuteur légal',
      parentRelation: row.parent_relation || 'Parent / Tuteur légal',
      issueDate: row.issue_date,
    });
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${row.contract_ref}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const rows = studentRef
    ? (
        await db.query(
          `SELECT * FROM parent_contracts WHERE student_ref = $1 ORDER BY created_at DESC`,
          [studentRef]
        )
      ).rows
    : (await db.query(`SELECT * FROM parent_contracts ORDER BY created_at DESC LIMIT 100`)).rows;

  return NextResponse.json({ ok: true, contracts: rows });
}

export async function POST(req: NextRequest) {
  const db = await getDb();
  const auth = await authenticateServerRequest(req, db);
  if (!auth.success || !auth.user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (isFinanceOnlyUser(auth.user)) {
    return NextResponse.json(
      { error: 'Forbidden: Finance Officer accounts cannot manage parent contracts.' },
      { status: 403 }
    );
  }

  const actorEmail = auth.user.email || auth.user.name || 'staff@liecconsulting.com';
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || '').trim();

  try {
    const deps = {
      storage: buildOnDemandPdfStorageAdapter(db),
      email: buildDefaultEmailAdapter(),
    };

    if (action === 'generate') {
      const studentRef = String(body.student_ref || '').trim();
      const eligibilityCycleKey = String(body.eligibility_cycle_key || 'default').trim();
      if (!studentRef) {
        return NextResponse.json({ error: 'student_ref is required.' }, { status: 400 });
      }
      const result = await generateParentContract(
        db,
        {
          studentRef,
          prospectId: body.prospect_id ? Number(body.prospect_id) : null,
          eligibilityCycleKey,
          actorEmail,
        },
        deps
      );
      return NextResponse.json({ ok: true, created: result.created, contract: result.contract });
    }

    if (action === 'preview') {
      const contractRef = String(body.contract_ref || '').trim();
      if (!contractRef) return NextResponse.json({ error: 'contract_ref is required.' }, { status: 400 });
      const contract = await markContractPreviewed(db, contractRef, actorEmail);
      return NextResponse.json({ ok: true, contract });
    }

    if (action === 'approve_for_dispatch') {
      const contractRef = String(body.contract_ref || '').trim();
      if (!contractRef) return NextResponse.json({ error: 'contract_ref is required.' }, { status: 400 });
      const contract = await approveContractForDispatch(db, contractRef, actorEmail, deps);
      return NextResponse.json({ ok: true, contract });
    }

    if (action === 'dispatch') {
      const contractRef = String(body.contract_ref || '').trim();
      if (!contractRef) return NextResponse.json({ error: 'contract_ref is required.' }, { status: 400 });
      const contract = await dispatchParentContract(db, contractRef, actorEmail, deps);
      return NextResponse.json({ ok: true, contract });
    }

    if (action === 'resend') {
      const contractRef = String(body.contract_ref || '').trim();
      if (!contractRef) return NextResponse.json({ error: 'contract_ref is required.' }, { status: 400 });
      const contract = await resendParentContract(db, contractRef, actorEmail, deps);
      return NextResponse.json({ ok: true, contract });
    }

    if (action === 'record_returned') {
      const contractRef = String(body.contract_ref || '').trim();
      const signedPdfBase64 = String(body.signed_pdf_base64 || '').trim();
      if (!contractRef || !signedPdfBase64) {
        return NextResponse.json(
          { error: 'contract_ref and signed_pdf_base64 are required.' },
          { status: 400 }
        );
      }
      const pdfBytes = new Uint8Array(Buffer.from(signedPdfBase64, 'base64'));
      const contract = await recordReturnedSignedContract(db, contractRef, actorEmail, pdfBytes, deps);
      return NextResponse.json({ ok: true, contract });
    }

    if (action === 'verify') {
      const contractRef = String(body.contract_ref || '').trim();
      const decision = body.decision === 'REJECTED' ? 'REJECTED' : 'VERIFIED';
      const notes = String(body.notes || '').trim();
      if (!contractRef) return NextResponse.json({ error: 'contract_ref is required.' }, { status: 400 });
      const contract = await verifyReturnedSignedContract(db, contractRef, actorEmail, decision, notes);
      return NextResponse.json({ ok: true, contract });
    }

    return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Contract workflow error.' }, { status: 400 });
  }
}
