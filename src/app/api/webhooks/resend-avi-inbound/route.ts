import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import {
  ensureAviDualDecisionSchema,
  verifySvixSignature,
  normalizeSenderEmail,
  resolveAuthorisedPartnerBySender,
  evaluateEmailAuthHeaders,
  extractAviRef,
  parseStructuredPartnerDecision,
  evaluateDecisionConflict,
} from '@/lib/aviInboundService';

export async function POST(req: NextRequest) {
  try {
    const webhookSecret = process.env.RESEND_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      return NextResponse.json({ error: 'Inbound webhook secret not configured.' }, { status: 503 });
    }

    const rawBody = await req.text();
    const svixId = req.headers.get('svix-id');
    const svixTimestamp = req.headers.get('svix-timestamp');
    const svixSignature = req.headers.get('svix-signature');

    const sigCheck = verifySvixSignature({
      rawBody,
      svixId,
      svixTimestamp,
      svixSignature,
      secret: webhookSecret,
    });
    if (!sigCheck.valid) {
      return NextResponse.json({ error: sigCheck.reason || 'Invalid signature' }, { status: 401 });
    }

    let event: Record<string, any>;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    if (event.type !== 'email.received') {
      return NextResponse.json({ ok: true, ignored: true, type: event.type });
    }

    const emailMeta = event.data || {};
    const emailId = String(emailMeta.email_id || emailMeta.id || '').trim() || null;
    const senderEmail = normalizeSenderEmail(emailMeta.from);
    const subject = String(emailMeta.subject || '').slice(0, 500);
    const toList = Array.isArray(emailMeta.to) ? emailMeta.to.join(' ') : String(emailMeta.to || '');

    // Retrieve full message body via Resend Receiving API (webhook payload contains metadata only)
    let textBody = String(emailMeta.text || '');
    let attachmentsMeta: any[] = Array.isArray(emailMeta.attachments) ? emailMeta.attachments : [];
    const resendApiKey = process.env.RESEND_API_KEY?.trim();
    if (emailId && resendApiKey && !textBody) {
      try {
        const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
          headers: { Authorization: `Bearer ${resendApiKey}` },
        });
        if (res.ok) {
          const fullMsg = await res.json().catch(() => ({}));
          if (typeof fullMsg?.text === 'string') textBody = fullMsg.text;
          if (Array.isArray(fullMsg?.attachments)) {
            attachmentsMeta = fullMsg.attachments.map((a: any) => ({
              filename: a?.filename,
              content_type: a?.content_type,
              size: a?.size,
            }));
          }
        }
      } catch {
        // Non-fatal: will route to manual_review if body unavailable
      }
    }

    const db = await getDb();
    await ensureAviDualDecisionSchema(db);

    const matchedPartner = resolveAuthorisedPartnerBySender(senderEmail);
    const authEval = evaluateEmailAuthHeaders({
      spf: emailMeta.spf || emailMeta.headers?.['received-spf'],
      dkim: emailMeta.dkim,
      dmarc: emailMeta.dmarc,
    });
    const aviRef = extractAviRef([toList, subject, textBody.slice(0, 500)]);
    const parsedDecision = parseStructuredPartnerDecision(textBody);

    let processingStatus = 'manual_review';
    let reviewNotes = '';

    if (!matchedPartner) {
      processingStatus = 'rejected_unauthorised_sender';
      reviewNotes = `Sender ${senderEmail} is not on the authorised partner allowlist.`;
    } else if (!authEval.authenticated) {
      processingStatus = 'manual_review';
      reviewNotes = `Allowlisted sender failed/lacked SPF/DKIM/DMARC verification (${authEval.verdict}).`;
    } else if (!aviRef) {
      processingStatus = 'manual_review';
      reviewNotes = 'No valid AVI reference found in recipient, subject, or body.';
    } else if (!parsedDecision) {
      processingStatus = 'manual_review';
      reviewNotes = 'Ambiguous or missing structured decision marker; routed to manual review.';
    } else {
      // Verify dossier exists and partner matches (prevent cross-partner decisions)
      const dosRes = await db.query<{ partner_id: string | null; admin_decision: string | null }>(
        `SELECT partner_id, admin_decision FROM avi_requests WHERE ref = $1`,
        [aviRef]
      );
      const dossier = dosRes.rows?.[0];
      if (!dossier) {
        processingStatus = 'manual_review';
        reviewNotes = `AVI dossier ${aviRef} not found.`;
      } else if (dossier.partner_id && dossier.partner_id.toLowerCase() !== matchedPartner) {
        processingStatus = 'manual_review';
        reviewNotes = `Cross-partner mismatch: sender belongs to ${matchedPartner}, dossier belongs to ${dossier.partner_id}.`;
      } else {
        processingStatus = 'applied';
      }
    }

    // Atomic duplicate/replay protection on svix_id & email_id
    const insertRes = await db.query<{ id: number }>(
      `INSERT INTO avi_partner_responses (
         svix_id, email_id, avi_ref, matched_partner_id, sender_email, auth_verdict,
         subject, raw_text_body, attachments_meta_json, parsed_decision, processing_status,
         review_notes, processed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, NOW())
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        svixId,
        emailId,
        aviRef,
        matchedPartner,
        senderEmail,
        authEval.verdict,
        subject,
        textBody.slice(0, 32000),
        JSON.stringify(attachmentsMeta),
        parsedDecision,
        processingStatus,
        reviewNotes || null,
      ]
    );

    if (!insertRes.rows || insertRes.rows.length === 0) {
      return NextResponse.json({ ok: true, duplicate: true, svix_id: svixId });
    }

    if (processingStatus === 'applied' && aviRef && parsedDecision) {
      const dosRes = await db.query<{ admin_decision: string | null }>(
        `SELECT admin_decision FROM avi_requests WHERE ref = $1`,
        [aviRef]
      );
      const conflict = evaluateDecisionConflict(parsedDecision, dosRes.rows?.[0]?.admin_decision);
      const nextOperationalStatus =
        parsedDecision === 'APPROVED'
          ? 'Partner Approved'
          : parsedDecision === 'REJECTED'
          ? 'Partner Rejected'
          : 'Additional Info Required';
      await db.query(
        `UPDATE avi_requests
         SET partner_decision = $1, partner_decision_at = NOW(), partner_decision_sender = $2,
             decision_conflict = $3, status = $4
         WHERE ref = $5`,
        [parsedDecision, senderEmail, conflict, nextOperationalStatus, aviRef]
      );
    }

    // Dedicated in-platform notification table for authorised staff (in addition to audit_logs)
    await db
      .query(
        `CREATE TABLE IF NOT EXISTS avi_in_platform_notifications (
          id SERIAL PRIMARY KEY,
          avi_ref VARCHAR(64),
          partner_id VARCHAR(32),
          notification_type VARCHAR(48) NOT NULL,
          title VARCHAR(200) NOT NULL,
          message TEXT NOT NULL,
          target_roles VARCHAR(120) DEFAULT 'Admin,Finance Officer,Secretary',
          is_read BOOLEAN DEFAULT FALSE,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )`
      )
      .catch(() => {});

    await db
      .query(
        `INSERT INTO avi_in_platform_notifications (avi_ref, partner_id, notification_type, title, message)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          aviRef || 'UNMATCHED',
          matchedPartner || 'unknown',
          processingStatus === 'applied' ? 'AVI_PARTNER_DECISION' : 'AVI_MANUAL_REVIEW_REQUIRED',
          processingStatus === 'applied'
            ? `AVI Partner Decision (${parsedDecision}) — ${aviRef}`
            : `AVI Inbound Requires Manual Review — ${aviRef || 'Unmatched'}`,
          processingStatus === 'applied'
            ? `Verified partner (${matchedPartner}) submitted ${parsedDecision} for ${aviRef}.`
            : reviewNotes,
        ]
      )
      .catch(() => {});

    // In-platform staff notification via audit_logs
    await db
      .query(
        `INSERT INTO audit_logs (actor, action, entity_ref, outcome, details)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          senderEmail,
          processingStatus === 'applied' ? 'AVI_PARTNER_DECISION_RECORDED' : 'AVI_INBOUND_MANUAL_REVIEW',
          aviRef || 'UNMATCHED',
          processingStatus === 'applied' ? 'SUCCESS' : 'PENDING_REVIEW',
          processingStatus === 'applied'
            ? `Verified partner (${matchedPartner}) recorded ${parsedDecision} for ${aviRef}.`
            : reviewNotes,
        ]
      )
      .catch(() => {});

    return NextResponse.json({
      ok: true,
      processing_status: processingStatus,
      avi_ref: aviRef,
      parsed_decision: parsedDecision,
    });
  } catch (err: any) {
    console.error('[AVI INBOUND WEBHOOK] Error:', err?.message || err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
