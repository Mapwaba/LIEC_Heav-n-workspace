'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Globe, RefreshCw, ArrowRight, Clock, User, Phone, Mail, GraduationCap, ShieldCheck, Languages } from 'lucide-react';
import { getApplicationStatusLabel } from '@/lib/statusLabels';

interface PublicIntakeItem {
  id: number;
  ref: string;
  full_name: string;
  email: string;
  phone: string;
  country_name?: string;
  country_flag?: string;
  city?: string;
  program: string;
  budget_range?: string;
  status: string;
  assigned_to?: string | null;
  parent_full_name?: string | null;
  parent_phone?: string | null;
  intake_source?: string;
  intake_submitted_at?: string | null;
  created_at?: string | null;
  current_activity?: string | null;
  intake_original_language?: string | null;
  intake_english_translations_json?: Record<string, string> | null;
  intake_translation_status?: 'completed' | 'not_needed' | 'pending' | 'failed' | null;
  intake_translated_at?: string | null;
  intake_translation_error?: string | null;
}

interface PublicPortalIntakeScreenProps {
  onOpenDemande: (ref: string) => void;
  onNavigate: (tab: string) => void;
  lang: 'en' | 'fr';
}

export default function PublicPortalIntakeScreen({
  onOpenDemande,
  onNavigate,
  lang,
}: PublicPortalIntakeScreenProps) {
  const isEn = lang === 'en';
  const [submissions, setSubmissions] = useState<PublicIntakeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedOriginalRefs, setExpandedOriginalRefs] = useState<Record<string, boolean>>({});

  const toggleOriginal = (ref: string) => {
    setExpandedOriginalRefs((prev) => ({ ...prev, [ref]: !prev[ref] }));
  };

  const loadSubmissions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/public-intake', {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || (isEn ? 'Unable to load public portal submissions.' : 'Impossible de charger les candidatures en ligne.'));
        setSubmissions([]);
      } else {
        setSubmissions(Array.isArray(data.submissions) ? data.submissions : []);
      }
    } catch {
      setError(isEn ? 'Network error while fetching online submissions.' : 'Erreur réseau lors du chargement.');
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    loadSubmissions();
  }, [loadSubmissions]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0c685a] mb-1">
            <Globe className="w-3.5 h-3.5" />
            <span>{isEn ? 'Channel A • Public Website Integration' : 'Canal A • Intégration Site Public'}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#092342]">
            {isEn ? 'Public Portal Intake' : 'Réception Portail Public'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {isEn
              ? 'Online France Prépa applications submitted via www.liecconsulting.com. Office / manual advisor registrations continue directly in Received Applications.'
              : 'Candidatures France Prépa soumises en ligne via www.liecconsulting.com. Les inscriptions manuelles au bureau continuent directement dans Demandes reçues.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadSubmissions}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#e6eef6] bg-white hover:bg-slate-50 text-xs font-bold text-[#092342] transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Refresh' : 'Actualiser'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('demandes')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#092342] hover:bg-[#12365a] text-white text-xs font-extrabold transition cursor-pointer"
          >
            <span>{isEn ? 'All Received Applications' : 'Toutes les Demandes'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Policy notice */}
      <div className="rounded-2xl border border-[#ccece2] bg-[#eefaf6] px-4 py-3 flex items-start gap-3 text-xs text-[#092342]">
        <ShieldCheck className="w-4 h-4 text-[#0c685a] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          {isEn
            ? 'No automatic applicant email is sent upon online form submission. Applicants are notified only once authorised staff review and qualify/validate their application in Received Applications.'
            : 'Aucun e-mail automatique n’est envoyé au candidat lors de la soumission en ligne. Le candidat est notifié uniquement après révision et qualification/validation par un conseiller autorisé.'}
        </p>
      </div>

      {/* Error */}
      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {/* List */}
      <div className="rounded-2xl border border-[#e6eef6] bg-white shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#eef3f8] flex items-center justify-between">
          <span className="text-xs font-extrabold text-[#092342]">
            {isEn ? `Online Submissions (${submissions.length})` : `Candidatures en ligne (${submissions.length})`}
          </span>
          <span className="text-[11px] font-semibold text-slate-400">
            source: public_website_prepa
          </span>
        </div>

        {loading ? (
          <div className="p-10 text-center text-xs text-slate-400">
            {isEn ? 'Loading online submissions...' : 'Chargement des candidatures en ligne...'}
          </div>
        ) : submissions.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm font-bold text-[#092342]">
              {isEn ? 'No online website submissions yet' : 'Aucune candidature en ligne reçue pour le moment'}
            </p>
            <p className="text-xs text-slate-500">
              {isEn
                ? 'Applications submitted from www.liecconsulting.com/demarrer-mon-projet will appear here automatically.'
                : 'Les candidatures soumises depuis www.liecconsulting.com/demarrer-mon-projet apparaîtront ici automatiquement.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#eef3f8]">
            {submissions.map((item) => {
              const submittedDate = item.intake_submitted_at || item.created_at;
              return (
                <div
                  key={item.ref}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#f8fbff] transition"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#092342] text-white text-[11px] font-mono font-bold">
                        {item.ref}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-extrabold uppercase tracking-wider">
                        {isEn ? 'Public Website' : 'Site Public'}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                        {getApplicationStatusLabel(item.status, lang)}
                      </span>
                      {item.intake_translation_status === 'pending' && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                          {isEn ? 'Translation pending' : 'Traduction en attente'}
                        </span>
                      )}
                      {item.intake_translation_status === 'failed' && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">
                          {isEn ? 'Translation unavailable' : 'Traduction indisponible'}
                        </span>
                      )}
                      {submittedDate && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <Clock className="w-3 h-3" />
                          {new Date(submittedDate).toLocaleString(isEn ? 'en-GB' : 'fr-FR')}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-extrabold text-[#092342]">
                        <User className="w-3.5 h-3.5 text-[#0c685a]" />
                        {item.full_name}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Mail className="w-3.5 h-3.5 text-slate-400" />
                        {item.email}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        {item.phone}
                      </span>
                      <span>
                        {item.country_flag || '🌍'} {item.country_name || 'RDC'}
                        {item.city ? ` (${item.city})` : ''}
                      </span>
                    </div>

                    <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                      <GraduationCap className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                      <span className="truncate">
                        {isEn && item.intake_english_translations_json?.program
                          ? item.intake_english_translations_json.program
                          : item.program}
                      </span>
                    </div>

                    {(item.intake_english_translations_json?.current_activity ||
                      item.intake_english_translations_json?.budget_range ||
                      item.intake_english_translations_json?.program) && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => toggleOriginal(item.ref)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0c685a] hover:underline cursor-pointer"
                        >
                          <Languages className="w-3 h-3" />
                          <span>
                            {expandedOriginalRefs[item.ref]
                              ? isEn
                                ? 'Hide original submission'
                                : 'Masquer la version anglaise'
                              : isEn
                                ? `View original (${(item.intake_original_language || 'FR').toUpperCase()})`
                                : 'Voir la traduction anglaise (EN)'}
                          </span>
                        </button>
                        {expandedOriginalRefs[item.ref] && (
                          <div className="mt-1.5 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600 space-y-0.5">
                            <p className="font-bold text-slate-700">
                              {isEn
                                ? `Original applicant text (${(item.intake_original_language || 'FR').toUpperCase()}):`
                                : 'English normalised version (EN):'}
                            </p>
                            <p>
                              <span className="font-semibold">{isEn ? 'Programme:' : 'Programme (EN):'}</span>{' '}
                              {isEn ? item.program : item.intake_english_translations_json?.program || item.program}
                            </p>
                            {(item.current_activity || item.intake_english_translations_json?.current_activity) && (
                              <p>
                                <span className="font-semibold">{isEn ? 'Activity:' : 'Activité (EN):'}</span>{' '}
                                {isEn
                                  ? item.current_activity
                                  : item.intake_english_translations_json?.current_activity || item.current_activity}
                              </p>
                            )}
                            {(item.budget_range || item.intake_english_translations_json?.budget_range) && (
                              <p>
                                <span className="font-semibold">{isEn ? 'Budget:' : 'Budget (EN):'}</span>{' '}
                                {isEn
                                  ? item.budget_range
                                  : item.intake_english_translations_json?.budget_range || item.budget_range}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenDemande(item.ref)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0c685a] hover:bg-[#095348] text-white text-xs font-extrabold transition cursor-pointer"
                    >
                      <span>{isEn ? 'Review & Process' : 'Examiner & Traiter'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
