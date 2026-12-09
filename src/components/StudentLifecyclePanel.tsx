'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  CLOSING_CODES,
  LifecycleEventType,
} from '../lib/studentLifecycle';

interface StudentLifecyclePanelProps {
  candidateRef: string;
  isAdmin: boolean;
  onLifecycleUpdated?: () => void;
}

const EVENT_OPTIONS: { value: LifecycleEventType; label: string; group: string }[] = [
  { value: 'WEBINAIRE_STARTED', label: 'Start Webinaire in progress (1st instalment verified)', group: 'Academic & Prépa' },
  { value: 'SCHOOL_ADMITTED', label: 'Record School admitted (sets Procedure → On hold)', group: 'Academic & Prépa' },
  { value: 'SCHOOL_FEES_CONFIRMED', label: 'Confirm School Fees Deposit (Procedure → In progress)', group: 'Academic & Prépa' },
  { value: 'CAMPUS_FRANCE_SUBMITTED', label: 'Record Campus France file submitted', group: 'Campus France' },
  { value: 'API_OBTAINED', label: 'Record API obtained', group: 'Campus France' },
  { value: 'AVI_APPLIED', label: 'Record AVI Applied (Partner route)', group: 'AVI Funding' },
  { value: 'AVI_PARTNER_ACCEPTED', label: 'Record AVI Accepted (Partner confirmed)', group: 'AVI Funding' },
  { value: 'AVI_PARENT_VALIDATED', label: 'Validate AVI from parent (Admin only)', group: 'AVI Funding' },
  { value: 'ACCOMMODATION_APPLIED', label: 'Record Accommodation applied', group: 'Accommodation' },
  { value: 'ACCOMMODATION_VALIDATED', label: 'Record Accommodation validated (Partner/Admin)', group: 'Accommodation' },
  { value: 'VISA_APPOINTMENT_SCHEDULED', label: 'Schedule Visa appointment (Date required)', group: 'Visa & Consular' },
  { value: 'VISA_OBTAINED', label: 'Record Visa obtained (does not auto-close)', group: 'Visa & Consular' },
  { value: 'VISA_RECEIVED_CONFIRMED', label: 'Confirm Actual Visa Receipt by Student', group: 'Visa & Consular' },
  { value: 'VISA_REJECTED', label: 'Record Visa rejected', group: 'Visa & Consular' },
  { value: 'VISA_APPEAL_INITIATED', label: 'Initiate Visa appeal', group: 'Visa & Consular' },
  { value: 'VISA_APPEAL_SUCCEEDED', label: 'Record Successful Appeal (2nd appointment date)', group: 'Visa & Consular' },
  { value: 'VISA_APPEAL_FAILED', label: 'Record Failed Appeal → Close incomplete', group: 'Closure' },
  { value: 'CASE_CLOSED_COMPLETE', label: 'Close complete (Post visa receipt)', group: 'Closure' },
  { value: 'CASE_CLOSED_INCOMPLETE', label: 'Close incomplete (Advisor closure)', group: 'Closure' },
  { value: 'APPLICATION_REJECTED', label: 'Record Application rejected (2m retention)', group: 'Closure' },
  { value: 'DROPPED_CANCELLED', label: 'Record Dropped / cancelled (2m retention)', group: 'Closure' },
];

export default function StudentLifecyclePanel({
  candidateRef,
  isAdmin,
  onLifecycleUpdated,
}: StudentLifecyclePanelProps) {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [selectedEvent, setSelectedEvent] = useState<LifecycleEventType>('SCHOOL_ADMITTED');
  const [note, setNote] = useState('');
  const [firstInstalmentVerified, setFirstInstalmentVerified] = useState(false);
  const [partnerConfirmed, setPartnerConfirmed] = useState(false);
  const [adminApproved, setAdminApproved] = useState(false);
  const [parentCapacityVerified, setParentCapacityVerified] = useState(false);
  const [consularAppointmentDate, setConsularAppointmentDate] = useState('');
  const [visaReceivedConfirmed, setVisaReceivedConfirmed] = useState(false);
  const [closingCode, setClosingCode] = useState<string>(CLOSING_CODES[0]);
  const [closingNotes, setClosingNotes] = useState('');
  const [reopenReason, setReopenReason] = useState('');

  const fetchLifecycle = useCallback(async () => {
    if (!candidateRef) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/candidats/lifecycle?ref=${encodeURIComponent(candidateRef)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load lifecycle state');
      setData(json);
    } catch (e: any) {
      setError(e?.message || 'Unable to load lifecycle');
    } finally {
      setLoading(false);
    }
  }, [candidateRef]);

  useEffect(() => {
    fetchLifecycle();
  }, [fetchLifecycle]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const eventToSend: LifecycleEventType = data?.is_closed ? 'CASE_REOPENED' : selectedEvent;
      const res = await fetch('/api/candidats/lifecycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref: candidateRef,
          event: eventToSend,
          note,
          firstInstalmentVerified,
          partnerConfirmed,
          adminApproved,
          parentCapacityVerified,
          consularAppointmentDate,
          visaReceivedConfirmed,
          closingCode,
          closingNotes,
          reopenReason,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Lifecycle transition rejected');
        return;
      }
      setShowModal(false);
      setNote('');
      setClosingNotes('');
      setReopenReason('');
      await fetchLifecycle();
      onLifecycleUpdated?.();
    } catch (err: any) {
      setError(err?.message || 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const lc = data?.lifecycle;
  const isClosed = Boolean(data?.is_closed);

  return (
    <div
      className="rounded-2xl border border-[#ccece2] bg-white p-4 shadow-xs space-y-3"
      data-testid="student-lifecycle-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            Student Lifecycle
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${
              lc?.admission_status
                ? 'border-[#ccece2] bg-[#eefaf6] text-[#092342]'
                : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
            data-testid="admission-status-badge"
          >
            <span className="text-[10px] font-bold uppercase opacity-75">Admission:</span>
            {lc?.admission_status || 'Unclassified (Manual Review)'}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${
              isClosed
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : !lc?.procedure_status || lc?.procedure_status === 'On hold'
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
            data-testid="procedure-status-badge"
          >
            <span className="text-[10px] font-bold uppercase opacity-75">Procedure:</span>
            {lc?.procedure_status || 'Unclassified (Manual Review)'}
          </span>
          {lc?.retention_status && (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-bold text-slate-700"
              data-testid="retention-status-badge"
            >
              Retention: {lc.retention_status} ({lc.legal_review_status || 'REQUIRES_REVIEW'})
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowModal(true)}
          data-testid="lifecycle-action-button"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#0f3d4c] hover:bg-slate-50 transition cursor-pointer"
        >
          {isClosed ? 'Reopen Case (Admin)' : 'Record Lifecycle Event'}
        </button>
      </div>

      {isClosed && (
        <div
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900"
          data-testid="closed-record-banner"
        >
          <strong>Record Closed ({lc?.procedure_status}):</strong> All profile fields and ordinary edits are locked
          (read-only). Only <strong>Section D — Comments &amp; Communications</strong> remains editable.
          {lc?.closing_code && <span className="ml-2 font-semibold">Code: {lc.closing_code}</span>}
        </div>
      )}

      {(lc?.initial_consular_appointment_date || lc?.second_consular_appointment_date || lc?.visa_received_at || lc?.deletion_due_at) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px] text-slate-700 bg-slate-50 rounded-xl p-2.5 border border-slate-200">
          <div>
            <span className="font-bold text-slate-500">Initial Consular Appt:</span>{' '}
            {lc?.initial_consular_appointment_date || '—'}
          </div>
          <div>
            <span className="font-bold text-slate-500">2nd Appt (Post-Appeal):</span>{' '}
            {lc?.second_consular_appointment_date || '—'}
          </div>
          <div>
            <span className="font-bold text-slate-500">Visa Received:</span>{' '}
            {lc?.visa_received_at ? String(lc.visa_received_at).slice(0, 10) : 'Not confirmed'}
          </div>
          <div>
            <span className="font-bold text-slate-500">Deletion Eligible (DRC):</span>{' '}
            {lc?.deletion_due_at ? String(lc.deletion_due_at).slice(0, 10) : 'Active'}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {loading && <div className="text-[11px] text-slate-400">Loading lifecycle history…</div>}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-sm font-extrabold text-[#092342]">
                {isClosed ? 'Authorised Case Reopening' : 'Record Validated Lifecycle Event'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            {isClosed ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-600">
                  Reopening a Close incomplete case requires Admin permission and a documented reason (minimum 10 characters).
                </p>
                <textarea
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  required
                  minLength={10}
                  rows={3}
                  placeholder="Documented reopening reason (min. 10 characters)..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Lifecycle Event</label>
                  <select
                    value={selectedEvent}
                    onChange={(e) => setSelectedEvent(e.target.value as LifecycleEventType)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  >
                    {EVENT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        [{opt.group}] {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedEvent === 'WEBINAIRE_STARTED' && (
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={firstInstalmentVerified}
                      onChange={(e) => setFirstInstalmentVerified(e.target.checked)}
                    />
                    First instalment payment verified against authorised financial records
                  </label>
                )}

                {(selectedEvent === 'AVI_PARTNER_ACCEPTED' || selectedEvent === 'ACCOMMODATION_VALIDATED') && (
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={partnerConfirmed}
                      onChange={(e) => setPartnerConfirmed(e.target.checked)}
                    />
                    Explicit partner confirmation received
                  </label>
                )}

                {selectedEvent === 'ACCOMMODATION_VALIDATED' && isAdmin && (
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={adminApproved}
                      onChange={(e) => setAdminApproved(e.target.checked)}
                    />
                    Authorised Admin approval
                  </label>
                )}

                {selectedEvent === 'AVI_PARENT_VALIDATED' && (
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={parentCapacityVerified}
                      onChange={(e) => setParentCapacityVerified(e.target.checked)}
                    />
                    Admin verified parent independent financial capacity for full AVI
                  </label>
                )}

                {(selectedEvent === 'VISA_APPOINTMENT_SCHEDULED' || selectedEvent === 'VISA_APPEAL_SUCCEEDED') && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Consular Appointment Date (Section C — Mandatory)
                    </label>
                    <input
                      type="date"
                      value={consularAppointmentDate}
                      onChange={(e) => setConsularAppointmentDate(e.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                )}

                {selectedEvent === 'CASE_CLOSED_COMPLETE' && (
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={visaReceivedConfirmed}
                      onChange={(e) => setVisaReceivedConfirmed(e.target.checked)}
                    />
                    Confirm student has actually received the visa
                  </label>
                )}

                {(selectedEvent === 'CASE_CLOSED_COMPLETE' ||
                  selectedEvent === 'CASE_CLOSED_INCOMPLETE' ||
                  selectedEvent === 'VISA_APPEAL_FAILED' ||
                  selectedEvent === 'APPLICATION_REJECTED' ||
                  selectedEvent === 'DROPPED_CANCELLED') && (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Closing Code (Mandatory)</label>
                      <select
                        value={closingCode}
                        onChange={(e) => setClosingCode(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                      >
                        {CLOSING_CODES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Closing Notes (Mandatory, max 5,000 chars)
                      </label>
                      <textarea
                        value={closingNotes}
                        onChange={(e) => setClosingNotes(e.target.value)}
                        required
                        maxLength={5000}
                        rows={3}
                        placeholder="Enter closing notes..."
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Supporting Note</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional audit note..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#0c685a] hover:bg-[#095347] px-4 py-1.5 text-xs font-extrabold text-white cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Saving…' : 'Confirm Transition'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
