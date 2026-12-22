'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileText,
  RefreshCw,
  Send,
  ShieldCheck,
  Upload,
  XCircle,
  AlertTriangle,
} from 'lucide-react';

interface ParentContractRecord {
  id: number;
  contract_ref: string;
  student_ref: string;
  status: string;
  student_full_name: string;
  parent_full_name: string | null;
  parent_relation: string | null;
  recipient_email: string | null;
  recipient_source: string | null;
  issue_date: string;
  approved_by: string | null;
  approved_at: string | null;
  dispatched_by: string | null;
  dispatched_at: string | null;
  resend_count: number;
  returned_at: string | null;
  verified_by: string | null;
  verified_at: string | null;
  last_error: string | null;
  created_at: string;
}

interface ParentContractPanelProps {
  candidateRef: string;
  role?: string;
  isEn?: boolean;
  onUpdated?: () => Promise<void> | void;
}

const STATUS_STYLES: Record<string, string> = {
  GENERATED: 'bg-sky-50 text-sky-800 border-sky-200',
  PREVIEWED: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  APPROVED_FOR_DISPATCH: 'bg-amber-50 text-amber-800 border-amber-200',
  SENT: 'bg-teal-50 text-teal-800 border-teal-200',
  DELIVERY_FAILED: 'bg-rose-50 text-rose-800 border-rose-200',
  RETURNED: 'bg-purple-50 text-purple-800 border-purple-200',
  VERIFIED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  REJECTED: 'bg-rose-50 text-rose-800 border-rose-200',
  REQUIRES_ADMIN_REVIEW: 'bg-amber-50 text-amber-900 border-amber-300',
};

export default function ParentContractPanel({
  candidateRef,
  role = '',
  isEn = true,
  onUpdated,
}: ParentContractPanelProps) {
  const [contracts, setContracts] = useState<ParentContractRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isFinance = role.toLowerCase().includes('finance');

  const fetchContracts = useCallback(async () => {
    if (!candidateRef || isFinance) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/candidats/contracts?student_ref=${encodeURIComponent(candidateRef)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to load parent contracts.');
      setContracts(Array.isArray(data.contracts) ? data.contracts : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load parent contracts.');
    } finally {
      setLoading(false);
    }
  }, [candidateRef, isFinance]);

  useEffect(() => {
    fetchContracts();
  }, [fetchContracts]);

  if (isFinance) return null;

  const latest = contracts[0] || null;

  const runAction = async (
    action: string,
    payload: Record<string, unknown>,
    successMsg: string
  ) => {
    setBusyAction(action);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/candidats/contracts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Action ${action} failed.`);
      setNotice(successMsg);
      await fetchContracts();
      await onUpdated?.();
    } catch (err: any) {
      setError(err?.message || `Action ${action} failed.`);
    } finally {
      setBusyAction(null);
    }
  };

  const handlePreview = async (contractRef: string) => {
    window.open(
      `/api/candidats/contracts?contract_ref=${encodeURIComponent(contractRef)}&download=1`,
      '_blank',
      'noopener,noreferrer'
    );
    await runAction(
      'preview',
      { contract_ref: contractRef },
      isEn ? 'Contract previewed. You can now approve it for dispatch.' : 'Contrat prévisualisé. Vous pouvez maintenant approuver son envoi.'
    );
  };

  const handleDispatch = async (contract: ParentContractRecord) => {
    const confirmed = window.confirm(
      isEn
        ? `Send the approved parent contract (${contract.contract_ref}) by email to ${contract.recipient_email}?`
        : `Envoyer le contrat parent approuvé (${contract.contract_ref}) par e-mail à ${contract.recipient_email} ?`
    );
    if (!confirmed) return;
    await runAction(
      'dispatch',
      { contract_ref: contract.contract_ref },
      isEn ? `Contract dispatched to ${contract.recipient_email}.` : `Contrat envoyé à ${contract.recipient_email}.`
    );
  };

  const handleUploadSigned = async (contractRef: string, file: File | null) => {
    if (!file) return;
    setBusyAction('record_returned');
    setError(null);
    setNotice(null);
    try {
      const buf = await file.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      const base64 = btoa(binary);
      await runAction(
        'record_returned',
        { contract_ref: contractRef, signed_pdf_base64: base64 },
        isEn ? 'Signed contract uploaded. Ready for verification.' : 'Contrat signé importé. Prêt pour vérification.'
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to upload signed contract.');
      setBusyAction(null);
    }
  };

  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
        <div className="flex items-center gap-2 text-xs font-bold text-[#092342] uppercase tracking-wider">
          <FileText className="w-4 h-4 text-[#0c685a]" />
          <span>{isEn ? 'Parent Engagement Contract' : "Contrat d'Engagement Parent"}</span>
        </div>
        <button
          type="button"
          onClick={fetchContracts}
          disabled={loading || !!busyAction}
          className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{isEn ? 'Refresh' : 'Actualiser'}</span>
        </button>
      </div>

      {error && (
        <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="text-xs text-slate-500 py-2">
          {isEn ? 'Loading contract status...' : 'Chargement du contrat...'}
        </div>
      ) : !latest ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>
            {isEn
              ? 'No parent engagement contract generated yet for this student.'
              : "Aucun contrat d'engagement parent généré pour cet étudiant."}
          </span>
          <button
            type="button"
            disabled={!!busyAction}
            onClick={() =>
              runAction(
                'generate',
                { student_ref: candidateRef, eligibility_cycle_key: `manual-${candidateRef}` },
                isEn ? 'Draft parent contract generated. Preview required before dispatch.' : 'Brouillon de contrat généré. Prévisualisation requise avant envoi.'
              )
            }
            className="px-3 py-1.5 rounded-lg bg-[#0c685a] hover:bg-[#095247] text-white font-bold text-xs transition cursor-pointer disabled:opacity-50"
          >
            {busyAction === 'generate'
              ? isEn ? 'Generating...' : 'Génération...'
              : isEn ? 'Generate Parent Contract' : 'Générer le Contrat Parent'}
          </button>
        </div>
      ) : (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="font-mono font-bold text-[#092342]">{latest.contract_ref}</div>
              <div className="text-[11px] text-slate-500">
                {isEn ? 'Signatory (Parent/Tutor):' : 'Signataire (Parent/Tuteur) :'}{' '}
                <strong className="text-slate-700">{latest.parent_full_name || '—'}</strong>
                {latest.recipient_email ? ` • ${latest.recipient_email} (${latest.recipient_source})` : ''}
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                STATUS_STYLES[latest.status] || 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              {latest.status}
            </span>
          </div>

          {latest.last_error && (
            <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              {latest.last_error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {latest.status !== 'REQUIRES_ADMIN_REVIEW' && (
              <button
                type="button"
                disabled={!!busyAction}
                onClick={() => handlePreview(latest.contract_ref)}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{isEn ? 'Preview PDF' : 'Prévisualiser PDF'}</span>
              </button>
            )}

            {latest.status === 'PREVIEWED' && (
              <button
                type="button"
                disabled={!!busyAction}
                onClick={() =>
                  runAction(
                    'approve_for_dispatch',
                    { contract_ref: latest.contract_ref },
                    isEn ? 'Contract approved and frozen (SHA-256) for dispatch.' : 'Contrat approuvé et scellé (SHA-256) pour envoi.'
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isEn ? 'Approve for Dispatch' : "Approuver l'Envoi"}</span>
              </button>
            )}

            {latest.status === 'APPROVED_FOR_DISPATCH' && (
              <button
                type="button"
                disabled={!!busyAction}
                onClick={() => handleDispatch(latest)}
                className="px-3 py-1.5 rounded-lg bg-[#0c685a] hover:bg-[#095247] text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isEn ? 'Send to Parent' : 'Envoyer au Parent'}</span>
              </button>
            )}

            {(latest.status === 'SENT' || latest.status === 'DELIVERY_FAILED') && (
              <button
                type="button"
                disabled={!!busyAction}
                onClick={() =>
                  runAction(
                    'resend',
                    { contract_ref: latest.contract_ref },
                    isEn ? `Contract resent to ${latest.recipient_email}.` : `Contrat renvoyé à ${latest.recipient_email}.`
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isEn ? `Resend (${latest.resend_count || 0})` : `Renvoyer (${latest.resend_count || 0})`}</span>
              </button>
            )}

            {(latest.status === 'SENT' || latest.status === 'REJECTED') && (
              <label className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-semibold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{isEn ? 'Upload Signed PDF' : 'Importer PDF Signé'}</span>
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(e) => handleUploadSigned(latest.contract_ref, e.target.files?.[0] || null)}
                />
              </label>
            )}

            {latest.status === 'RETURNED' && (
              <>
                <button
                  type="button"
                  disabled={!!busyAction}
                  onClick={() =>
                    runAction(
                      'verify',
                      { contract_ref: latest.contract_ref, decision: 'VERIFIED' },
                      isEn ? 'Signed contract verified.' : 'Contrat signé vérifié.'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Verify Signed' : 'Valider Signé'}</span>
                </button>
                <button
                  type="button"
                  disabled={!!busyAction}
                  onClick={() =>
                    runAction(
                      'verify',
                      { contract_ref: latest.contract_ref, decision: 'REJECTED', notes: 'Signature or pages incomplete' },
                      isEn ? 'Signed contract rejected.' : 'Contrat signé rejeté.'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Reject' : 'Rejeter'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
