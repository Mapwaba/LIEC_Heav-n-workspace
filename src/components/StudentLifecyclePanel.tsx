'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  ADMIN_CLOSING_CODES,
  CLOSING_CODES,
  LifecycleEventType,
} from '../lib/studentLifecycle';

export type LifecyclePanelRole = 'admin' | 'secretary' | 'avi';

export interface LifecyclePanelEventOption {
  value: LifecycleEventType;
  label: string;
  group: string;
  adminOnly?: boolean;
  isClosure?: boolean;
}

/**
 * Controlled set of operational lifecycle events exposed in the Student Record UI.
 * System/workflow-only events (PROSPECT_CREATED, QUALIFIED, RETENTION_LEGAL_REVIEWED,
 * RECORD_PURGED, EVENT_CORRECTION, STUDENT_RECORD_DELETED) are intentionally excluded.
 */
export const LIFECYCLE_PANEL_EVENTS: readonly LifecyclePanelEventOption[] = [
  { value: 'WEBINAIRE_STARTED', label: 'Start Webinaire in progress (requires DB-verified 1st instalment)', group: 'Academic & Prépa' },
  { value: 'SCHOOL_ADMITTED', label: 'Record School admitted (Procedure → On hold)', group: 'Academic & Prépa' },
  { value: 'SCHOOL_FEES_CONFIRMED', label: 'Confirm School Fees Deposit (Procedure → In progress)', group: 'Academic & Prépa' },
  { value: 'CAMPUS_FRANCE_SUBMITTED', label: 'Record Campus France file submitted', group: 'Campus France' },
  { value: 'API_OBTAINED', label: 'Record API obtained', group: 'Campus France' },
  { value: 'AVI_APPLIED', label: 'Record AVI Applied (Partner route)', group: 'AVI Funding' },
  { value: 'AVI_PARTNER_ACCEPTED', label: 'Record AVI Accepted (Partner confirmed)', group: 'AVI Funding' },
  { value: 'AVI_PARENT_VALIDATED', label: 'Validate AVI from parent (Admin only)', group: 'AVI Funding', adminOnly: true },
  { value: 'ACCOMMODATION_APPLIED', label: 'Record Accommodation applied', group: 'Accommodation' },
  { value: 'ACCOMMODATION_VALIDATED', label: 'Record Accommodation validated', group: 'Accommodation' },
  { value: 'VISA_APPOINTMENT_SCHEDULED', label: 'Schedule Visa appointment (Date required)', group: 'Visa & Consular' },
  { value: 'VISA_OBTAINED', label: 'Record Visa obtained (does not auto-close)', group: 'Visa & Consular' },
  { value: 'VISA_RECEIVED_CONFIRMED', label: 'Confirm Actual Visa Receipt by Student', group: 'Visa & Consular' },
  { value: 'VISA_REJECTED', label: 'Record Visa rejected', group: 'Visa & Consular' },
  { value: 'VISA_APPEAL_INITIATED', label: 'Initiate Visa appeal', group: 'Visa & Consular' },
  { value: 'VISA_APPEAL_SUCCEEDED', label: 'Record Successful Appeal (2nd appointment date)', group: 'Visa & Consular' },
  { value: 'VISA_APPEAL_FAILED', label: 'Record Failed Appeal → Close incomplete', group: 'Closure', isClosure: true },
  { value: 'CASE_CLOSED_COMPLETE', label: 'Close complete (Post visa receipt)', group: 'Closure', isClosure: true },
  { value: 'CASE_CLOSED_INCOMPLETE', label: 'Close incomplete (Advisor closure)', group: 'Closure', isClosure: true },
  { value: 'CASE_CLOSED_ADMINISTRATIVE', label: 'Administrative closure (Admin only)', group: 'Closure', adminOnly: true, isClosure: true },
  { value: 'APPLICATION_REJECTED', label: 'Record Application rejected (Close incomplete)', group: 'Closure', isClosure: true },
  { value: 'DROPPED_CANCELLED', label: 'Record Dropped / cancelled (Close incomplete)', group: 'Closure', isClosure: true },
];

/**
 * Pure role- and state-aware filter for lifecycle transition options.
 * - Finance Officer ('avi') receives no lifecycle actions.
 * - Closed records allow only Admin to trigger CASE_REOPENED.
 * - Partially reopened records (reopenedForCorrection = true) allow only closure events,
 *   preventing unrelated workflow progression.
 * - Non-Admin Secretary users never see adminOnly events (e.g. AVI_PARENT_VALIDATED).
 */
export function getAllowedLifecyclePanelEvents(params: {
  role: LifecyclePanelRole;
  isAdmin: boolean;
  isClosed: boolean;
  reopenedForCorrection: boolean;
}): LifecyclePanelEventOption[] {
  if (params.role === 'avi') return [];
  if (params.isClosed) {
    return params.isAdmin
      ? [{ value: 'CASE_REOPENED', label: 'Reopen Case for Correction (Admin only)', group: 'Reopening', adminOnly: true }]
      : [];
  }
  return LIFECYCLE_PANEL_EVENTS.filter((opt) => {
    if (opt.adminOnly && !params.isAdmin) return false;
    if (params.reopenedForCorrection && !opt.isClosure) return false;
    return true;
  });
}

interface StudentLifecyclePanelProps {
  candidateRef: string;
  role: LifecyclePanelRole;
  isAdmin: boolean;
  isClosed: boolean;
  reopenedForCorrection: boolean;
  isEn?: boolean;
  onLifecycleUpdated?: () => void;
}

export default function StudentLifecyclePanel({
  candidateRef,
  role,
  isAdmin,
  isClosed,
  reopenedForCorrection,
  isEn = true,
  onLifecycleUpdated,
}: StudentLifecyclePanelProps) {
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allowedOptions = useMemo(
    () => getAllowedLifecyclePanelEvents({ role, isAdmin, isClosed, reopenedForCorrection }),
    [role, isAdmin, isClosed, reopenedForCorrection]
  );

  const [selectedEvent, setSelectedEvent] = useState<LifecycleEventType>(
    allowedOptions[0]?.value || 'SCHOOL_ADMITTED'
  );
  const [note, setNote] = useState('');
  const [partnerConfirmed, setPartnerConfirmed] = useState(false);
  const [adminApproved, setAdminApproved] = useState(false);
  const [parentCapacityVerified, setParentCapacityVerified] = useState(false);
  const [consularAppointmentDate, setConsularAppointmentDate] = useState('');
  const [visaReceivedConfirmed, setVisaReceivedConfirmed] = useState(false);
  const [closingCode, setClosingCode] = useState<string>(CLOSING_CODES[0]);
  const [closingNotes, setClosingNotes] = useState('');
  const [reopenReason, setReopenReason] = useState('');

  useEffect(() => {
    if (allowedOptions.length > 0 && !allowedOptions.some((o) => o.value === selectedEvent)) {
      setSelectedEvent(allowedOptions[0].value);
    }
  }, [allowedOptions, selectedEvent]);

  // Finance Officer or Secretary on a closed record: no lifecycle transition control exposed.
  if (allowedOptions.length === 0) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const eventToSend: LifecycleEventType = isClosed ? 'CASE_REOPENED' : selectedEvent;
      const safeRef = candidateRef.replace(/[^A-Za-z0-9_.-]/g, '');
      const idempotencyKey = `lc-${safeRef}-${eventToSend}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const res = await fetch('/api/candidats/lifecycle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          ref: candidateRef,
          event: eventToSend,
          note,
          partnerConfirmed,
          adminApproved,
          parentCapacityVerified,
          consularAppointmentDate,
          visaReceivedConfirmed,
          closingCode:
            eventToSend === 'CASE_CLOSED_ADMINISTRATIVE' && !(ADMIN_CLOSING_CODES as readonly string[]).includes(closingCode)
              ? ADMIN_CLOSING_CODES[0]
              : closingCode,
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
      onLifecycleUpdated?.();
    } catch (err: any) {
      setError(err?.message || 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-1" data-testid="student-lifecycle-actions">
      <div className="text-[11px] text-slate-600">
        {reopenedForCorrection && !isClosed && (
          <span
            className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
            data-testid="reopened-correction-notice"
          >
            {isEn
              ? 'Partially reopened for correction — only closure transitions are permitted.'
              : 'Réouvert pour correction — seules les transitions de clôture sont autorisées.'}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => {
          setError(null);
          setShowModal(true);
        }}
        data-testid="lifecycle-action-button"
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0f3d4c] hover:bg-slate-50 transition cursor-pointer"
      >
        {isClosed
          ? (isEn ? 'Reopen Case (Admin)' : 'Réouvrir le dossier (Admin)')
          : (isEn ? 'Record Lifecycle Event' : 'Enregistrer un événement')}
      </button>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-3"
            data-testid="lifecycle-action-modal"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-sm font-semibold text-[#092342]">
                {isClosed
                  ? (isEn ? 'Authorised Case Reopening' : 'Réouverture autorisée du dossier')
                  : (isEn ? 'Record Validated Lifecycle Event' : 'Enregistrer un événement de cycle de vie')}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                {isEn ? 'Close' : 'Fermer'}
              </button>
            </div>

            {isClosed ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-600">
                  {isEn
                    ? 'Partial reopening sets Procedure Status to In progress for correction only (minimum 10 characters). Unrelated workflow progression remains blocked until re-closed.'
                    : 'La réouverture partielle place la procédure En cours pour correction uniquement (10 caractères minimum).'}
                </p>
                <textarea
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  required
                  minLength={10}
                  rows={3}
                  placeholder={isEn ? 'Documented reason for reopening (min 10 chars)...' : 'Motif documenté de réouverture (10 car. min)...'}
                  className="w-full rounded-lg border border-slate-300 p-2 text-xs"
                />
              </div>
            ) : (
              <div className="space-y-3">
                {reopenedForCorrection && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    {isEn
                      ? 'This record is partially reopened for correction. Only closure events are available.'
                      : 'Ce dossier est partiellement réouvert pour correction. Seuls les événements de clôture sont disponibles.'}
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {isEn ? 'Lifecycle Event' : 'Événement de cycle de vie'}
                  </label>
                  <select
                    value={selectedEvent}
                    onChange={(e) => setSelectedEvent(e.target.value as LifecycleEventType)}
                    data-testid="lifecycle-event-select"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    {allowedOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        [{opt.group}] {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedEvent === 'WEBINAIRE_STARTED' && (
                  <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2">
                    {isEn
                      ? 'Prerequisite verified server-side from database: first_instalment_paid must be true.'
                      : 'Prérequis vérifié côté serveur en base de données : le premier versement doit être validé.'}
                  </p>
                )}

                {selectedEvent === 'AVI_PARTNER_ACCEPTED' && (
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={partnerConfirmed}
                      onChange={(e) => setPartnerConfirmed(e.target.checked)}
                    />
                    Partner confirmation received
                  </label>
                )}

                {selectedEvent === 'AVI_PARENT_VALIDATED' && (
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={parentCapacityVerified}
                      onChange={(e) => setParentCapacityVerified(e.target.checked)}
                    />
                    Parent financial capacity verified (Admin)
                  </label>
                )}

                {selectedEvent === 'ACCOMMODATION_VALIDATED' && (
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={partnerConfirmed}
                        onChange={(e) => setPartnerConfirmed(e.target.checked)}
                      />
                      Partner confirmed accommodation
                    </label>
                    {isAdmin && (
                      <label className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={adminApproved}
                          onChange={(e) => setAdminApproved(e.target.checked)}
                        />
                        Admin approved private/alternate accommodation
                      </label>
                    )}
                  </div>
                )}

                {(selectedEvent === 'VISA_APPOINTMENT_SCHEDULED' || selectedEvent === 'VISA_APPEAL_SUCCEEDED') && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      {selectedEvent === 'VISA_APPEAL_SUCCEEDED' ? '2nd Consular Appointment Date' : 'Consular Appointment Date'}
                    </label>
                    <input
                      type="date"
                      value={consularAppointmentDate}
                      onChange={(e) => setConsularAppointmentDate(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                )}

                {selectedEvent === 'CASE_CLOSED_COMPLETE' && (
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={visaReceivedConfirmed}
                      onChange={(e) => setVisaReceivedConfirmed(e.target.checked)}
                    />
                    Confirm student has received the visa
                  </label>
                )}

                {(selectedEvent === 'CASE_CLOSED_COMPLETE' ||
                  selectedEvent === 'CASE_CLOSED_INCOMPLETE' ||
                  selectedEvent === 'CASE_CLOSED_ADMINISTRATIVE' ||
                  selectedEvent === 'APPLICATION_REJECTED' ||
                  selectedEvent === 'DROPPED_CANCELLED' ||
                  selectedEvent === 'VISA_APPEAL_FAILED') && (
                  <div className="space-y-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {selectedEvent === 'CASE_CLOSED_ADMINISTRATIVE' ? 'Administrative Closing Code' : 'Closing Code'}
                      </label>
                      <select
                        value={
                          selectedEvent === 'CASE_CLOSED_ADMINISTRATIVE'
                            ? ((ADMIN_CLOSING_CODES as readonly string[]).includes(closingCode) ? closingCode : ADMIN_CLOSING_CODES[0])
                            : closingCode
                        }
                        onChange={(e) => setClosingCode(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        {(selectedEvent === 'CASE_CLOSED_ADMINISTRATIVE' ? ADMIN_CLOSING_CODES : CLOSING_CODES).map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {selectedEvent === 'CASE_CLOSED_ADMINISTRATIVE' ? 'Administrative Closure Notes (min 10 chars)' : 'Closing Notes (mandatory)'}
                      </label>
                      <textarea
                        value={closingNotes}
                        onChange={(e) => setClosingNotes(e.target.value)}
                        required
                        minLength={selectedEvent === 'CASE_CLOSED_ADMINISTRATIVE' ? 10 : undefined}
                        rows={2}
                        placeholder={selectedEvent === 'CASE_CLOSED_ADMINISTRATIVE' ? 'Documented administrative closure reason (min 10 chars)...' : 'Mandatory closure notes...'}
                        className="w-full rounded-lg border border-slate-300 p-2 text-xs"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Audit Note (optional)</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional note for lifecycle history..."
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Annuler'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#0f3d4c] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#092342] disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (isEn ? 'Saving…' : 'Enregistrement…') : (isEn ? 'Confirm Transition' : 'Confirmer')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
