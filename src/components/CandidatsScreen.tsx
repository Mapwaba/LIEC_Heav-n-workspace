'use client';

import React, { useState, useEffect, useRef } from 'react';
import { ESMES_BACHELOR_PROGRAMS, ESMES_MASTER_PROGRAMS } from '@/lib/partnerSchools';
import { usePersistentUrlParam } from '@/lib/urlFilterState';
import RecordPresenceAvatars, { type RecordViewerItem } from '@/components/RecordPresenceAvatars';
import StudentLifecyclePanel from '@/components/StudentLifecyclePanel';
import ParentContractPanel from '@/components/ParentContractPanel';
import { ADMISSION_STATUSES, PROCEDURE_STATUSES, isRecordClosed } from '@/lib/studentLifecycle';
import {
  Users,
  GraduationCap,
  Briefcase,
  UserPlus,
  Search,
  Building2,
  Calendar,
  CheckCircle2,
  Edit3,
  FolderDown,
  RefreshCw,
  Send,
  Plane,
  FileText,
  Clock,
  PlusCircle,
  Plus,
  Euro,
  ShieldCheck,
  Wrench,
  Flag,
  ClipboardCheck,
  Smile,
  Save,
  Trash2,
  Home,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  X,
  Check,
  MessageSquare,
  History,
  Phone,
  Mail,
  User,
  MapPin,
  Shield,
  Layers,
} from 'lucide-react';

import { Lang } from './ServicesAndOtherScreens';

// Translation helpers for localized Student Record display
const translateStatus = (status: string, isEn: boolean) => {
  if (!isEn || !status) return status;
  return status
    .replace(/En cours \(Jalon (\d+)\)/gi, 'In Progress (Milestone $1)')
    .replace(/En cours/gi, 'In Progress')
    .replace(/Jalon (\d+)/gi, 'Milestone $1')
    .replace(/Termin[ée]|Valide|Valid[ée]/gi, 'Completed')
    .replace(/Attente|En attente/gi, 'Pending')
    .replace(/[ÀA] venir/gi, 'Upcoming')
    .replace(/Qualifi[ée] CRM/gi, 'CRM Qualified');
};

const translateMilestone = (label: string, isEn: boolean) => {
  if (!isEn || !label) return label;
  return label.replace(/JALON\s*(\d+)/gi, 'MILESTONE $1');
};

const translateMilestoneTitle = (title: string, isEn: boolean) => {
  if (!isEn || !title) return title;
  const map: Record<string, string> = {
    'Orientation & Dossier': 'Orientation & Application Dossier',
    'Pièces Académiques': 'Academic Documents & Transcripts',
    'Dépôt Officiel': 'Official Submission & Consular Review',
    'Visa & Installation': 'Visa Issuance & Relocation',
  };
  return map[title] || title;
};

const translateMilestoneStatus = (status: string, isEn: boolean) => {
  if (!isEn || !status) return status;
  const s = status.toUpperCase();
  if (s === 'EN COURS') return 'IN PROGRESS';
  if (s === 'À VENIR' || s === 'A VENIR') return 'UPCOMING';
  if (s === 'ATTENTE' || s === 'EN ATTENTE') return 'PENDING';
  if (s === 'VALIDÉ' || s === 'VALIDE' || s === 'TERMINÉ') return 'COMPLETED';
  return status;
};

const translateMilestoneDesc = (desc: string, isEn: boolean) => {
  if (!isEn || !desc) return desc;
  if (desc.includes('Candidature reçue depuis le site web')) {
    return 'Application received from public portal for partner school. Initial file qualification in progress.';
  }
  if (desc.includes('Collecte et certification des relevés')) {
    return 'Collection, verification, and certification of academic transcripts and prerequisite records.';
  }
  if (desc.includes('Soumission Campus France')) {
    return 'Campus France official submission and partner school registration.';
  }
  if (desc.includes('Attestation bancaire YimmiLine AVI')) {
    return 'YIMMILINE Blocked Account (AVI) issuance and accommodation reservation in Lyon.';
  }
  return desc;
};

const translateRankBadge = (badge: string, idx: number, isEn: boolean) => {
  if (!isEn || !badge) return badge || `Choice #${idx + 1}`;
  return badge.replace(/Vœu\s*n°(\d+)/gi, 'Choice #$1').replace(/Voeu\s*n°(\d+)/gi, 'Choice #$1') || `Choice #${idx + 1}`;
};

const translateTargetStatus = (status: string, isEn: boolean) => {
  if (!isEn || !status) return status;
  const map: Record<string, string> = {
    'Dossier Reçu': 'Application Received',
    'Dossier Validé': 'Application Validated',
    'Cible Ajoutée': 'Target Added',
    'En attente': 'Pending Review',
    'Admis': 'Admitted',
    'Ready File': 'Ready File',
  };
  return map[status] || status;
};

const translatePieceName = (name: string, isEn: boolean) => {
  if (!isEn || !name) return name;
  const map: Record<string, string> = {
    'Passeport biométrique': 'Biometric Passport',
    'Relevés de notes L1/L2 ou Bac': 'Transcripts (L1/L2 or Baccalaureate)',
    'Attestation TCF B2': 'TCF B2 French Language Certificate',
    'CV & Projet': 'CV & Statement of Purpose',
    'Diplôme du Bac': 'Baccalaureate Diploma',
  };
  return map[name] || name;
};

const translatePieceMeta = (meta: string, isEn: boolean) => {
  if (!isEn || !meta) return meta;
  const clean = meta.replace(/^\(|\)$/g, '').trim();
  const map: Record<string, string> = {
    'En révision': 'Under review',
    'À vérifier': 'To verify',
    'Non requis': 'Optional / Not required',
    'Validé': 'Verified & Validated',
    'Reçu': 'Received',
  };
  const translated = map[clean] || clean;
  return `(${translated})`;
};

interface CandidatsScreenProps {
  candidats: any[];
  selectedRef: string;
  onSelectRef: (ref: string) => void;
  onCreateCandidat: (data: any) => Promise<void>;
  onAddNote: (ref: string, text: string) => Promise<void>;
  onAddVoeu: (ref: string, data: any) => Promise<void>;
  onAdvanceJalon: (ref: string, jalonNum: number) => Promise<void>;
  onTogglePiece: (ref: string, pieceIndex: number) => Promise<void>;
  onNotify: (msg: string) => void;
  lang?: Lang;
  aviRequests?: any[];
  accommodationRequests?: any[];
  currentRole?: 'admin' | 'secretary' | 'avi';
  currentUser?: any;
  onRefresh?: () => Promise<void>;
  onOpenAviCreation?: (studentRef: string) => void;
  onOpenAccommodationCreation?: (studentRef: string) => void;
  activeCollaborators?: Record<string, Array<{ name: string; role: string; is_editing: boolean }>>;
  onEditingChange?: (isEditing: boolean) => void;
}

export default function CandidatsScreen({
  candidats = [],
  selectedRef,
  onSelectRef,
  onCreateCandidat,
  onAddNote,
  onAddVoeu,
  onAdvanceJalon,
  onTogglePiece,
  onNotify,
  lang = 'en',
  aviRequests = [],
  accommodationRequests = [],
  currentRole = 'admin',
  currentUser,
  onRefresh,
  onOpenAviCreation,
  onOpenAccommodationCreation,
  activeCollaborators = {},
  onEditingChange,
}: CandidatsScreenProps) {
  const [concurrencyConflict, setConcurrencyConflict] = useState<{ message: string; latest?: any } | null>(null);
  const isEn = lang === 'en';
  const isAdmin = currentRole === 'admin';
  const isAuthorizedToEdit = currentRole === 'admin' || currentRole === 'secretary';

  const [cohortFilter, setCohortFilter] = usePersistentUrlParam('c_q', '');
  const [activeSubTab, setActiveSubTab] = useState(1); // 1 = ServiceNow Student Record Form
  const [relatedListTabRaw, setRelatedListTabRaw] = usePersistentUrlParam(
    'c_rel',
    'accommodation',
    ['avi', 'accommodation', 'schools'] as const
  );
  const relatedListTab = relatedListTabRaw as 'avi' | 'accommodation' | 'schools';
  const setRelatedListTab = (next: 'avi' | 'accommodation' | 'schools') => setRelatedListTabRaw(next);

  // Modals
  const [showNewCandidatModal, setShowNewCandidatModal] = useState(false);
  const [showNewVoeuModal, setShowNewVoeuModal] = useState(false);
  const [showDeleteConfirmModal, setShowDeleteConfirmModal] = useState(false);
  const [deleteSafeguardData, setDeleteSafeguardData] = useState<{
    hasLinkedRecords: boolean;
    linkedCount: number;
    linkedRecords: string[];
    message?: string;
  } | null>(null);

  // Form State for ServiceNow Student Record Form
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Candidate fields in form
  const [formFullName, setFormFullName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formSexe, setFormSexe] = useState('Male');
  const [formProgram, setFormProgram] = useState('');
  const [showEditModal, setShowEditModal] = useState(false);
  const [formCountry, setFormCountry] = useState('');
  const [formNationality, setFormNationality] = useState('');
  const [formAdmissionStatus, setFormAdmissionStatus] = useState('');
  const [formProcedureStatus, setFormProcedureStatus] = useState('');
  const [formParentFullName, setFormParentFullName] = useState('');
  const [formParentRelation, setFormParentRelation] = useState('Parent');
  const [formParentPhone, setFormParentPhone] = useState('');
  const [formParentEmail, setFormParentEmail] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formNewComment, setFormNewComment] = useState('');

  // Structured Visa Status & Retention States
  const [formVisaStatus, setFormVisaStatus] = useState<'Not Applied' | 'In Preparation' | 'Submitted' | 'Obtained' | 'Refused' | 'Withdrawn'>('Not Applied');
  const [formVisaSubmissionDate, setFormVisaSubmissionDate] = useState('');
  const [formVisaDecisionDate, setFormVisaDecisionDate] = useState('');
  const [formVisaOutcomeNotes, setFormVisaOutcomeNotes] = useState('');
  const [formApplicationYear, setFormApplicationYear] = useState('2027–2028');
  const [purgingDocuments, setPurgingDocuments] = useState(false);
  const [recordViewers, setRecordViewers] = useState<RecordViewerItem[]>([]);
  const tabIdRef = useRef<string>(`tab_${Math.random().toString(36).slice(2, 10)}`);
  const [showPurgeConfirmModal, setShowPurgeConfirmModal] = useState(false);

  // New Candidat Form
  const [newCandName, setNewCandName] = useState('');
  const [newCandCountry, setNewCandCountry] = useState('RDC (Kinshasa)');
  const [newCandSexe, setNewCandSexe] = useState('Male');
  const [newCandProgram, setNewCandProgram] = useState(
    'MyDigitalSchool Lyon — Web dev, digital creation, webmarketing & UX/UI design'
  );
  const [newCandParentName, setNewCandParentName] = useState('');
  const [newCandParentPhone, setNewCandParentPhone] = useState('');
  const [newCandGraduationYear, setNewCandGraduationYear] = useState('2024');
  const [newCandCurrentActivity, setNewCandCurrentActivity] = useState('');
  const [newCandFinalYearUni, setNewCandFinalYearUni] = useState('');

  // New Voeu Form
  const [voeuUniv, setVoeuUniv] = useState('ISCOM Lyon');
  const [voeuProg, setVoeuProg] = useState('Communication, advertising, marketing and events');
  const [voeuCode, setVoeuCode] = useState('ISCO');

  const safeCandidats = Array.isArray(candidats) ? candidats : [];

  const filteredCandidats = safeCandidats.filter((c) => {
    if (!c) return false;
    const q = cohortFilter.toLowerCase().trim();
    if (!q) return true;
    return (
      (c.ref || '').toLowerCase().includes(q) ||
      (c.full_name || '').toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q) ||
      (c.phone || '').toLowerCase().includes(q) ||
      (c.program || '').toLowerCase().includes(q) ||
      (c.country || '').toLowerCase().includes(q) ||
      (c.nationality || '').toLowerCase().includes(q)
    );
  });

  const selectedCandidat =
    safeCandidats.find((c) => c.ref === selectedRef) || filteredCandidats[0] || safeCandidats[0];

  // Timezone-safe YYYY-MM-DD normalization for PostgreSQL DATE / ISO timestamps (DEF-v158-01)
  const normalizeDateOnly = (val: unknown): string => {
    if (val === null || val === undefined || val === '') return '';
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
      return val.toISOString().slice(0, 10);
    }
    const str = String(val).trim();
    const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : str;
  };

  // HF-01 Universal Field-Level Snapshot & Dirty-State Protection
  const extractCandidatSnapshot = (c: any) => ({
    full_name: c.full_name ?? '',
    email: c.email ?? '',
    phone: c.phone ?? '',
    sexe: (c.sexe === 'Female' || c.sexe === 'Féminin') ? 'Female' : 'Male',
    program: c.program ?? 'MyDigitalSchool Lyon — Dév. Web & UX/UI',
    country: c.country ?? 'RDC (Kinshasa)',
    nationality: c.nationality ?? 'Congolaise (RDC)',
    admission_status: c.admission_status ?? 'Admitted — Partner School Lyon',
    procedure_status: c.procedure_status ?? c.stage_badge ?? 'Milestone 2',
    parent_full_name: c.parent_full_name ?? '',
    parent_relation: c.parent_relation ?? 'Parent',
    parent_phone: c.parent_phone ?? '',
    parent_email: c.parent_email ?? '',
    description:
      c.description ??
      `${c.full_name} is pursuing higher education admission at partner campuses in Lyon. Academic profile verified with verified diplomas.`,
    visa_status: (c.visa_status ?? 'Not Applied') as 'Not Applied' | 'In Preparation' | 'Submitted' | 'Obtained' | 'Refused' | 'Withdrawn',
    visa_submission_date: normalizeDateOnly(c.visa_submission_date),
    visa_decision_date: normalizeDateOnly(c.visa_decision_date),
    visa_outcome_notes: c.visa_outcome_notes ?? '',
    application_year: c.application_year ?? '2027–2028',
  });

  type CandidatSnapshot = ReturnType<typeof extractCandidatSnapshot>;

  const baseSnapshotRef = useRef<{
    ref: string;
    version: number | undefined;
    fields: CandidatSnapshot | null;
  }>({ ref: '', version: undefined, fields: null });

  const getLocalSnapshot = (): CandidatSnapshot => ({
    full_name: formFullName,
    email: formEmail,
    phone: formPhone,
    sexe: formSexe,
    program: formProgram,
    country: formCountry,
    nationality: formNationality,
    admission_status: formAdmissionStatus,
    procedure_status: formProcedureStatus,
    parent_full_name: formParentFullName,
    parent_relation: formParentRelation,
    parent_phone: formParentPhone,
    parent_email: formParentEmail,
    description: formDescription,
    visa_status: formVisaStatus,
    visa_submission_date: normalizeDateOnly(formVisaSubmissionDate),
    visa_decision_date: normalizeDateOnly(formVisaDecisionDate),
    visa_outcome_notes: formVisaOutcomeNotes,
    application_year: formApplicationYear,
  });

  const fieldSetters: { [K in keyof CandidatSnapshot]: (v: CandidatSnapshot[K]) => void } = {
    full_name: setFormFullName,
    email: setFormEmail,
    phone: setFormPhone,
    sexe: setFormSexe,
    program: setFormProgram,
    country: setFormCountry,
    nationality: setFormNationality,
    admission_status: setFormAdmissionStatus,
    procedure_status: setFormProcedureStatus,
    parent_full_name: setFormParentFullName,
    parent_relation: setFormParentRelation,
    parent_phone: setFormParentPhone,
    parent_email: setFormParentEmail,
    description: setFormDescription,
    visa_status: setFormVisaStatus,
    visa_submission_date: setFormVisaSubmissionDate,
    visa_decision_date: setFormVisaDecisionDate,
    visa_outcome_notes: setFormVisaOutcomeNotes,
    application_year: setFormApplicationYear,
  };

  // Universal field-level sync: clean fields always receive remote updates; dirty fields are preserved
  useEffect(() => {
    if (!selectedCandidat) return;
    const incoming = extractCandidatSnapshot(selectedCandidat);
    const prev = baseSnapshotRef.current;
    const isSameRecord = prev.ref === selectedCandidat.ref && prev.fields !== null;

    if (!isSameRecord) {
      // Full hydration on initial load or switching to a different student record
      (Object.keys(incoming) as Array<keyof CandidatSnapshot>).forEach((k) => {
        (fieldSetters[k] as (v: any) => void)(incoming[k]);
      });
      setFormNewComment('');
      baseSnapshotRef.current = {
        ref: selectedCandidat.ref,
        version: selectedCandidat.version,
        fields: incoming,
      };
      onEditingChange?.(false);
      return;
    }

    // Same record: compare every field against baseSnapshotRef (NOT against incoming!)
    const local = getLocalSnapshot();
    const base = prev.fields!;
    const conflictedFields: string[] = [];
    const updatedBase: CandidatSnapshot = { ...base };
    let anyRemoteChange = prev.version !== selectedCandidat.version;

    (Object.keys(incoming) as Array<keyof CandidatSnapshot>).forEach((k) => {
      const remoteChanged = incoming[k] !== base[k];
      const localDirty = local[k] !== base[k];
      if (remoteChanged) {
        anyRemoteChange = true;
        if (!localDirty) {
          // Field is clean locally -> apply remote update immediately
          (fieldSetters[k] as (v: any) => void)(incoming[k]);
          (updatedBase as any)[k] = incoming[k];
        } else if (incoming[k] !== local[k]) {
          // Both local and remote modified the same field -> preserve local edit & flag conflict
          conflictedFields.push(k);
        } else {
          // Both converged to identical value
          (updatedBase as any)[k] = incoming[k];
        }
      }
    });

    if (anyRemoteChange) {
      baseSnapshotRef.current = {
        ref: selectedCandidat.ref,
        // Keep pre-conflict version if same-field conflict exists so stale-version HTTP 409 protects data
        version: conflictedFields.length > 0 ? prev.version : selectedCandidat.version,
        fields: updatedBase,
      };
      if (conflictedFields.length > 0) {
        onNotify?.(
          isEn
            ? `Another advisor updated ${selectedCandidat.ref} (${conflictedFields.join(', ')}). Your unsaved edits were preserved — review before saving.`
            : `Un autre conseiller a mis à jour ${selectedCandidat.ref} (${conflictedFields.join(', ')}). Vos modifications non enregistrées ont été préservées.`
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCandidat]);

  // Record-level live presence + SSE event-driven instant synchronization (replaces 10s polling)
  useEffect(() => {
    const ref = selectedCandidat?.ref;
    if (!ref) {
      setRecordViewers([]);
      return;
    }

    let cancelled = false;
    const tabId = tabIdRef.current;
    const encodedRef = encodeURIComponent(ref);

    const sendRecordHeartbeat = async () => {
      try {
        const res = await fetch(`/api/candidats/${encodedRef}/presence`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tab_id: tabId }),
        });
        if (!cancelled && res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.ok && Array.isArray(data.viewers)) {
            setRecordViewers(data.viewers);
          }
        }
      } catch {}
    };

    const sendRecordLeave = () => {
      try {
        fetch(`/api/candidats/${encodedRef}/presence?tab_id=${encodeURIComponent(tabId)}`, {
          method: 'DELETE',
          credentials: 'include',
          keepalive: true,
        }).catch(() => {});
      } catch {}
    };

    sendRecordHeartbeat();
    const hbInterval = setInterval(sendRecordHeartbeat, 15000);

    let es: EventSource | null = null;
    try {
      es = new EventSource(`/api/candidats/${encodedRef}/stream`, { withCredentials: true });
      es.addEventListener('presence', (ev: MessageEvent) => {
        if (cancelled) return;
        try {
          const data = JSON.parse(ev.data);
          if (Array.isArray(data.viewers)) {
            setRecordViewers(data.viewers);
          }
        } catch {}
      });
      es.addEventListener('record_updated', () => {
        if (cancelled) return;
        if (onRefresh) {
          Promise.resolve(onRefresh()).catch(() => {});
        }
      });
    } catch {}

    window.addEventListener('pagehide', sendRecordLeave);
    window.addEventListener('beforeunload', sendRecordLeave);

    return () => {
      cancelled = true;
      clearInterval(hbInterval);
      window.removeEventListener('pagehide', sendRecordLeave);
      window.removeEventListener('beforeunload', sendRecordLeave);
      try {
        es?.close();
      } catch {}
      sendRecordLeave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCandidat?.ref]);

  // Track dirty / editing state to update real-time collaborator presence
  useEffect(() => {
    if (!selectedCandidat || !isAuthorizedToEdit) {
      onEditingChange?.(false);
      return;
    }
    const isDirty = Boolean(
      formFullName.trim() !== (selectedCandidat.full_name || '').trim() ||
      formEmail.trim() !== (selectedCandidat.email || '').trim() ||
      formPhone.trim() !== (selectedCandidat.phone || '').trim() ||
      formSexe !== ((selectedCandidat.sexe === 'Female' || selectedCandidat.sexe === 'Féminin') ? 'Female' : 'Male') ||
      formProgram.trim() !== (selectedCandidat.program || '').trim() ||
      formCountry.trim() !== (selectedCandidat.country || '').trim() ||
      formNationality.trim() !== (selectedCandidat.nationality || '').trim() ||
      formAdmissionStatus.trim() !== (selectedCandidat.admission_status || '').trim() ||
      formProcedureStatus.trim() !== (selectedCandidat.procedure_status || selectedCandidat.stage_badge || '').trim() ||
      formParentFullName.trim() !== (selectedCandidat.parent_full_name || '').trim() ||
      formParentRelation.trim() !== (selectedCandidat.parent_relation || 'Parent').trim() ||
      formParentPhone.trim() !== (selectedCandidat.parent_phone || '').trim() ||
      formParentEmail.trim() !== (selectedCandidat.parent_email || '').trim() ||
      formDescription.trim() !== (selectedCandidat.description || '').trim() ||
      formVisaStatus !== (selectedCandidat.visa_status || 'Not Applied') ||
      normalizeDateOnly(formVisaSubmissionDate) !== normalizeDateOnly(selectedCandidat.visa_submission_date) ||
      normalizeDateOnly(formVisaDecisionDate) !== normalizeDateOnly(selectedCandidat.visa_decision_date) ||
      formVisaOutcomeNotes.trim() !== (selectedCandidat.visa_outcome_notes || '').trim() ||
      formApplicationYear.trim() !== (selectedCandidat.application_year || '2027–2028').trim() ||
      Boolean(formNewComment && formNewComment.trim())
    );
    onEditingChange?.(isDirty);
    return () => {
      onEditingChange?.(false);
    };
  }, [
    selectedCandidat,
    isAuthorizedToEdit,
    formFullName,
    formEmail,
    formPhone,
    formSexe,
    formProgram,
    formCountry,
    formNationality,
    formAdmissionStatus,
    formProcedureStatus,
    formParentFullName,
    formParentRelation,
    formParentPhone,
    formParentEmail,
    formDescription,
    formVisaStatus,
    formVisaSubmissionDate,
    formVisaDecisionDate,
    formVisaOutcomeNotes,
    formApplicationYear,
    formNewComment,
    onEditingChange,
  ]);

  // Linked secondary requests for the current student
  const linkedAviRequests = aviRequests.filter((a) => {
    if (!selectedCandidat) return false;
    if (a.student_ref && a.student_ref === selectedCandidat.ref) return true;
    return (
      a.student_name &&
      selectedCandidat.full_name &&
      (a.student_name.toLowerCase().includes(selectedCandidat.full_name.toLowerCase()) ||
        selectedCandidat.full_name.toLowerCase().includes(a.student_name.toLowerCase()))
    );
  });

  const linkedAccommodationRequests = accommodationRequests.filter((acc) => {
    if (!selectedCandidat) return false;
    return (
      acc.student_ref === selectedCandidat.ref ||
      (acc.student_name &&
        selectedCandidat.full_name &&
        acc.student_name.toLowerCase() === selectedCandidat.full_name.toLowerCase())
    );
  });

  const linkedSchoolApplications = selectedCandidat?.voeux || [];

  // Handle Save / Update Student Record (ServiceNow Action)
  const handleSaveOrUpdateRecord = async () => {
    if (!selectedCandidat) return;

    // Validate phone number digits (max 14 digits)
    const phoneDigits = formPhone.replace(/\D/g, '');
    if (phoneDigits.length > 14) {
      onNotify(isEn ? 'Student Phone Number cannot exceed 14 digits.' : 'Le numéro de téléphone étudiant ne doit pas dépasser 14 chiffres.');
      return;
    }

    const parentPhoneDigits = formParentPhone.replace(/\D/g, '');
    if (parentPhoneDigits.length > 14) {
      onNotify(isEn ? 'Parent Phone Number cannot exceed 14 digits.' : 'Le numéro de téléphone du parent ne doit pas dépasser 14 chiffres.');
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch('/api/candidats', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-email': currentUser?.email || 'bmapwabantoro@liecconsulting.com',
        },
        body: JSON.stringify({
          ref: selectedCandidat.ref,
          full_name: formFullName.trim(),
          email: formEmail.trim(),
          phone: formPhone.trim(),
          sexe: formSexe,
          program: formProgram.trim(),
          country: formCountry.trim(),
          nationality: formNationality.trim(),
          parent_full_name: formParentFullName.trim(),
          parent_relation: formParentRelation.trim(),
          parent_phone: formParentPhone.trim(),
          parent_email: formParentEmail.trim(),
          description: formDescription.trim(),
          new_comment: formNewComment.trim(),
          visa_status: formVisaStatus,
          visa_submission_date: normalizeDateOnly(formVisaSubmissionDate) || null,
          visa_decision_date: normalizeDateOnly(formVisaDecisionDate) || null,
          visa_outcome_notes: formVisaOutcomeNotes || null,
          application_year: formApplicationYear || '2027–2028',
          version: baseSnapshotRef.current.version ?? selectedCandidat.version,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setConcurrencyConflict({
            message: data.message || 'Another user updated this record while you were editing it. Please reload to review the latest differences.',
            latest: data.latest_record,
          });
          onNotify(isEn ? 'Concurrency conflict: record was modified by another collaborator.' : 'Conflit de concurrence : le dossier a été modifié par un autre utilisateur.');
          return;
        }
        throw new Error(data.error || 'Failed to persist Student Record updates');
      }
      setConcurrencyConflict(null);

      onNotify(
        isEn
          ? `Student Record ${selectedCandidat.ref} updated successfully.`
          : `Dossier étudiant ${selectedCandidat.ref} mis à jour avec succès.`
      );
      setFormNewComment('');
      onEditingChange?.(false);
      if (onRefresh) await onRefresh();
    } catch (err: any) {
      onNotify(`Error: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  // Admin-only Legal Hold / deletion approval (server-enforced; recorded as RETENTION_LEGAL_REVIEWED)
  const handleLegalReview = async (action: 'set_legal_hold' | 'release_legal_hold' | 'approve_deletion') => {
    if (!selectedCandidat) return;
    const reason = window.prompt(isEn ? 'Enter a documented reason (minimum 10 characters):' : 'Motif documenté (minimum 10 caractères) :');
    if (!reason || reason.trim().length < 10) {
      onNotify(isEn ? 'A documented reason (minimum 10 characters) is required.' : 'Un motif documenté (minimum 10 caractères) est requis.');
      return;
    }
    const res = await fetch('/api/retention', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ student_ref: selectedCandidat.ref, action, reason: reason.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok) {
      await onRefresh?.();
      onNotify(isEn ? 'Retention decision recorded.' : 'Décision de rétention enregistrée.');
    } else {
      onNotify(data?.error || 'Retention decision failed.');
    }
  };

  // Handle Early or Deadline Sensitive Document Purge
  const handlePurgeDocuments = async () => {
    if (!selectedCandidat) return;
    setPurgingDocuments(true);
    try {
      const res = await fetch('/api/retention', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-email': currentUser?.email || 'bmapwabantoro@liecconsulting.com',
        },
        body: JSON.stringify({
          student_ref: selectedCandidat.ref,
          action:
            selectedCandidat.admission_status === 'Visa obtained' && selectedCandidat.visa_received_at
              ? 'early_purge_visa'
              : 'deadline_purge',
          notes: 'Sensitive documents deleted under LIEC retention policy following confirmed visa / retention deadline.',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to execute document retention purge.');
      }

      setShowPurgeConfirmModal(false);
      onNotify(
        isEn
          ? `Sensitive documents permanently deleted for ${selectedCandidat.full_name}. Student profile & history preserved intact.`
          : `Documents sensibles purgés avec succès pour ${selectedCandidat.full_name}. Dossier étudiant préservé.`
      );
      if (onRefresh) await onRefresh();
    } catch (err: any) {
      alert(`Document Retention Error: ${err.message}`);
    } finally {
      setPurgingDocuments(false);
    }
  };

  // Handle Delete Record with Safeguards
  const handleDeleteCheck = async () => {
    if (!selectedCandidat || !isAdmin) return;

    const totalLinked = linkedAviRequests.length + linkedAccommodationRequests.length;
    if (totalLinked > 0) {
      setDeleteSafeguardData({
        hasLinkedRecords: true,
        linkedCount: totalLinked,
        linkedRecords: [
          ...linkedAviRequests.map((a) => `AVI Request: ${a.ref} (${a.status})`),
          ...linkedAccommodationRequests.map((acc) => `Accommodation: ${acc.ref} (${acc.status})`),
        ],
        message: isEn
          ? `This Student Record has ${linkedAviRequests.length} linked AVI request(s) and ${linkedAccommodationRequests.length} accommodation reservation(s).`
          : `Ce dossier étudiant est associé à ${linkedAviRequests.length} demande(s) AVI et ${linkedAccommodationRequests.length} réservation(s) de logement.`,
      });
    } else {
      setDeleteSafeguardData(null);
    }
    setShowDeleteConfirmModal(true);
  };

  const handleConfirmDelete = async (force: boolean = false) => {
    if (!selectedCandidat) return;
    setIsDeleting(true);

    try {
      const url = `/api/candidats?ref=${encodeURIComponent(selectedCandidat.ref)}${
        force ? '&force=true' : ''
      }`;
      const res = await fetch(url, {
        method: 'DELETE',
        headers: {
          'x-user-email': currentUser?.email || 'bmapwabantoro@liecconsulting.com',
        },
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data.hasLinkedRecords) {
          setDeleteSafeguardData(data);
          setIsDeleting(false);
          return;
        }
        throw new Error(data.error || 'Could not delete Student Record');
      }

      onNotify(
        isEn
          ? `Student Record ${selectedCandidat.ref} successfully deleted.`
          : `Dossier étudiant ${selectedCandidat.ref} supprimé.`
      );
      setShowDeleteConfirmModal(false);
      if (onRefresh) await onRefresh();
    } catch (err: any) {
      onNotify(`Error deleting record: ${err.message}`);
    } finally {
      setIsDeleting(false);
    }
  };

  // Add Target Submit
  const handleAddVoeuSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCandidat || !voeuUniv.trim()) return;
    await onAddVoeu(selectedCandidat.ref, {
      code: voeuCode,
      codeBg: voeuUniv.includes('ISCOM') ? 'navy' : 'teal',
      university: voeuUniv,
      rankBadge: `Choice #${selectedCandidat.voeux.length + 1}`,
      rankTone: 'neutral',
      program: voeuProg,
      location: 'Lyon Campus',
      meta: 'LIEC Lyon Partner School',
      statusBadge: 'Ready File',
      statusTone: 'green',
      statusSub: 'Added by Advisor',
    });
    setShowNewVoeuModal(false);
  };

  const handleCreateCandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCandName.trim()) return;

    const phoneDigits = newCandParentPhone.replace(/\D/g, '');
    if (phoneDigits.length > 14) {
      onNotify(
        isEn
          ? 'Parent Phone Number must be limited to a maximum of 14 digits.'
          : 'Le numéro de téléphone du parent ne peut pas dépasser 14 chiffres.'
      );
      return;
    }

    await onCreateCandidat({
      full_name: newCandName.trim(),
      program: newCandProgram,
      sexe: newCandSexe,
      country: newCandCountry,
      cities: 'Lyon (Exclusive)',
      adviser: currentUser?.name || 'Barthelemy MAPWABA NTORO',
      parent_full_name: newCandParentName.trim(),
      parent_phone: newCandParentPhone.trim(),
      graduation_year: newCandGraduationYear,
      current_activity: newCandCurrentActivity.trim(),
      final_year_university: newCandFinalYearUni.trim(),
    });

    setNewCandName('');
    setNewCandParentName('');
    setNewCandParentPhone('');
    setNewCandGraduationYear('2024');
    setNewCandCurrentActivity('');
    setNewCandFinalYearUni('');
    setShowNewCandidatModal(false);
  };

  if (!selectedCandidat) {
    return (
      <div className="space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-wider text-[#0c685a] mb-1">
              <span className="h-2 w-2 rounded-full bg-[#0c685a]" />
              <span>{isEn ? 'LIEC HEAV’N • STUDENT RECORD MANAGEMENT' : 'LIEC HEAV’N • GESTION DES DOSSIERS ÉTUDIANTS'}</span>
            </div>
            <h1 className="text-[26px] sm:text-[30px] font-extrabold tracking-tight text-[#092342] leading-[1.15]">
              {isEn ? 'Centralised Student Record' : 'Dossier Étudiant Centralisé'}
            </h1>
            <p className="mt-1 text-xs text-slate-500 max-w-lg">
              {isEn
                ? 'Comprehensive student dossier management for tracking admissions, academic milestones, documentation, and linked service requests.'
                : 'Gestion centralisée du dossier étudiant : suivi des admissions, jalons académiques, pièces justificatives et demandes de services associées.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => setShowNewCandidatModal(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#092342] hover:bg-[#12365a] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{isEn ? '+ New Student Record' : '+ Nouveau Dossier Étudiant'}</span>
            </button>
          </div>
        </div>

        <div className="p-12 text-center text-slate-500 bg-white rounded-2xl border border-slate-200 space-y-3">
          <Users className="w-12 h-12 text-slate-300 mx-auto" />
          <h3 className="text-base font-bold text-slate-800">
            {isEn ? 'No Student Records Available' : 'Aucun dossier étudiant disponible'}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {isEn
              ? 'No applicant or student records matched your search query or exist in the workspace database.'
              : 'Aucun dossier de candidat ne correspond à votre recherche ou n’existe dans la base de données.'}
          </p>
          <button
            onClick={() => setShowNewCandidatModal(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-bold text-white shadow-sm"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>+ Create Student Record</span>
          </button>
        </div>

        {/* CREATE NEW CANDIDAT MODAL */}
        {showNewCandidatModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4 my-8 text-xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-indigo-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    {isEn ? 'Record a New Student Record' : 'Créer un Nouveau Candidat'}
                  </h3>
                </div>
                <button
                  onClick={() => setShowNewCandidatModal(false)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  ✕
                </button>
              </div>
              <form onSubmit={handleCreateCandSubmit} className="space-y-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isEn ? 'Student Full Name *' : 'Nom & Prénom de l’Étudiant *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={newCandName}
                    onChange={(e) => setNewCandName(e.target.value)}
                    placeholder="e.g. Dieudonné KABANGELE"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                  />
                </div>
                <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setShowNewCandidatModal(false)}
                    className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 font-bold shadow"
                  >
                    Create Student Record
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto w-full px-1">
      {/* Top Header */}
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-wider text-[#0c685a] mb-1">
            <span className="h-2 w-2 rounded-full bg-[#0c685a]" />
            <span>{isEn ? 'LIEC HEAV’N • STUDENT RECORD MANAGEMENT' : 'LIEC HEAV’N • GESTION DES DOSSIERS ÉTUDIANTS'}</span>
          </div>
          <h1 className="text-[26px] sm:text-[30px] font-extrabold tracking-tight text-[#092342] leading-[1.15]">
            {isEn ? 'Centralised Student Record' : 'Dossier Étudiant Centralisé'}
          </h1>
                    <p className="mt-1 text-xs text-slate-500 max-w-lg">
            {isEn
              ? 'Unified student record tracking personal information, Campus France milestones, and partner school choices.'
              : 'Dossier étudiant unifié pour le suivi des informations personnelles, des jalons Campus France et des vœux d’écoles.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setShowNewCandidatModal(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#092342] hover:bg-[#12365a] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{isEn ? '+ New Student Record' : '+ Nouveau Dossier Étudiant'}</span>
          </button>
        </div>
      </div>

      {/* Main 2-Column Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Assigned Student Records List (3 cols on LG) */}
        <div className="lg:col-span-3 rounded-2xl border border-[#e6eef6] bg-white p-3.5 shadow-card space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-extrabold text-[#092342] leading-tight">
              Assigned
              <br />
              Student Records
            </h2>
            <span className="rounded-xl bg-[#6ee7b7] px-2.5 py-1 text-[10.5px] font-extrabold text-[#064e3b] leading-tight text-center">
              {candidats.length}
              <br />
              records
            </span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={cohortFilter}
              onChange={(e) => setCohortFilter(e.target.value)}
              placeholder={isEn ? "Search ref or student..." : "Rechercher réf ou nom..."}
              className="w-full rounded-xl bg-[#f1f6fb] pl-8 pr-3 py-2 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0c685a]/20"
            />
          </div>

          <div className="space-y-2 max-h-[700px] overflow-y-auto pr-1">
            {filteredCandidats.map((cand) => {
              const active = selectedCandidat.ref === cand.ref;
              return (
                <div
                  key={cand.ref}
                  onClick={() => onSelectRef(cand.ref)}
                  className={`rounded-xl p-3 border transition-all cursor-pointer ${
                    active
                      ? 'border-[#0c685a] bg-[#f0fdf9] shadow-sm'
                      : 'border-slate-100 hover:border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 text-[11px]">
                      {cand.ref}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                      {cand.country?.split('(')[0]?.trim() || 'DRC'}
                    </span>
                  </div>
                  <div className="font-bold text-slate-900 text-xs truncate">{cand.full_name}</div>
                  <div className="text-[11px] text-slate-500 truncate">{cand.program}</div>
                  <div className="mt-2 flex items-center justify-between text-[10.5px] text-slate-400 pt-1 border-t border-slate-100">
                    <span className="font-medium text-slate-600">{translateStatus(cand.stage_badge || cand.procedure_status || "Milestone 2", isEn)}</span>
                    <span>{cand.adviser}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Main Column: ServiceNow Incident-Style Student Record Form (9 cols on LG) */}
        <div className="lg:col-span-9 rounded-2xl border border-[#e6eef6] bg-white shadow-card overflow-hidden">
          {/* Persistent Student Record Header */}
          <div className="bg-[#06172e] text-[#93c5fd] px-5 py-2 text-[11px] font-extrabold uppercase tracking-widest flex items-center justify-between border-b border-blue-900/40">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>LIEC HEAV’N • STUDENT RECORD MANAGEMENT</span>
            </div>
            <span className="font-mono text-[10px] text-slate-300">{selectedCandidat.ref}</span>
          </div>

          {/* Active Record Collaboration Banner */}
          {(() => {
            const currentCollaborators = (activeCollaborators[selectedCandidat.ref] || []).filter(
              (c) => c.name !== currentUser?.name
            );
            if (currentCollaborators.length === 0) return null;
            return (
              <div className="bg-amber-50 border-b border-amber-200 px-5 py-2 text-xs font-semibold text-amber-900 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {currentCollaborators
                      .map((c) => `${c.name} (${c.role}) is ${c.is_editing ? (isEn ? 'editing' : 'en train de modifier') : (isEn ? 'viewing' : 'en train de consulter')} this record`)
                      .join('. ')}
                  </span>
                </div>
                <span className="text-[10px] bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full font-bold">
                  {isEn ? 'Live Collaborator' : 'Collaborateur en direct'}
                </span>
              </div>
            );
          })()}

          {/* Concurrency Conflict Warning */}
          {concurrencyConflict && (
            <div className="bg-red-50 border-b border-red-200 p-4 text-xs text-red-900 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                <div>
                  <div className="font-extrabold">{isEn ? 'Concurrency Conflict Detected' : 'Conflit de modification simultanée'}</div>
                  <div>{concurrencyConflict.message}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  setConcurrencyConflict(null);
                  if (onRefresh) await onRefresh();
                }}
                className="px-3 py-1.5 bg-red-600 text-white font-bold rounded-lg hover:bg-red-700 transition"
              >
                {isEn ? 'Reload Latest Version' : 'Recharger la dernière version'}
              </button>
            </div>
          )}
          {/* ServiceNow Light-Mint Header Bar with TOP-RIGHT FORM UI ACTIONS */}
          <div className="bg-[#eefaf6] text-[#092342] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#ccece2]">
            <div className="flex items-center gap-3.5">
              <div className="h-12 w-12 rounded-xl bg-white border border-[#ccece2] text-[#0c685a] flex items-center justify-center text-lg font-extrabold shadow-xs">
                {selectedCandidat.initials || selectedCandidat.full_name?.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-xs bg-white border border-[#ccece2] px-2.5 py-0.5 rounded text-[#0c685a]">
                    {selectedCandidat.ref}
                  </span>
                  <h2 className="text-base sm:text-lg font-bold text-[#092342] tracking-tight">
                    {selectedCandidat.full_name}
                  </h2>
                  {selectedCandidat.closure_status && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[11px] border border-amber-200">
                      {selectedCandidat.closure_status === 'CLOSED_COMPLETE'
                        ? isEn ? 'Closed Complete' : 'Clôturé Complet'
                        : selectedCandidat.closure_status === 'CLOSED_ADMINISTRATIVE'
                        ? isEn ? 'Closed Administrative' : 'Clôturé Administratif'
                        : isEn ? 'Closed Incomplete' : 'Clôturé Incomplet'}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-600 flex items-center gap-2 mt-0.5">
                  <span>{selectedCandidat.program}</span>
                  <span>•</span>
                  <span>{selectedCandidat.country}</span>
                </div>
              </div>
            </div>

            {/* TOP-RIGHT FORM UI ACTIONS (ServiceNow Neutral + Semantic Save/Delete) */}
            <div className="flex flex-wrap items-center gap-2 self-start md:self-center">
              {/* Contextual: + New Accommodation Request */}
              {isAuthorizedToEdit && (
                <button
                  type="button"
                  disabled={isRecordClosed(selectedCandidat)}
                  onClick={() => {
                    if (isRecordClosed(selectedCandidat)) return;
                    if (onOpenAccommodationCreation) {
                      onOpenAccommodationCreation(selectedCandidat.ref);
                    } else {
                      onNotify(`Opening Accommodation Request form for ${selectedCandidat.full_name}...`);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-slate-50 text-[#0f3d4c] border border-slate-300 shadow-xs transition cursor-pointer disabled:opacity-45 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                  title={isRecordClosed(selectedCandidat) ? 'Read-only: Record is closed' : 'Initiate Accommodation Reservation for this student'}
                >
                  <Home className="w-3.5 h-3.5 text-[#0c685a]" />
                  <span>{isEn ? '+ New Accommodation' : '+ Nouveau Logement'}</span>
                </button>
              )}

              {/* Contextual: + New AVI Request */}
              {isAuthorizedToEdit && (
                <button
                  type="button"
                  disabled={isRecordClosed(selectedCandidat)}
                  onClick={() => {
                    if (isRecordClosed(selectedCandidat)) return;
                    if (onOpenAviCreation) {
                      onOpenAviCreation(selectedCandidat.ref);
                    } else {
                      onNotify(`Opening AVI Desk for ${selectedCandidat.full_name}...`);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-slate-50 text-[#0f3d4c] border border-slate-300 shadow-xs transition cursor-pointer disabled:opacity-45 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                  title={isRecordClosed(selectedCandidat) ? 'Read-only: Record is closed' : 'Initiate AVI blocked-account request for this student'}
                >
                  <Euro className="w-3.5 h-3.5 text-[#0c685a]" />
                  <span>+ New AVI</span>
                </button>
              )}

              {/* Purge Sensitive Documents Action */}
              {selectedCandidat.documents_purged ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white text-emerald-700 border border-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{isEn ? 'Docs Purged' : 'Documents Purgés'}</span>
                </span>
              ) : selectedCandidat.visa_status === 'Obtained' && isAuthorizedToEdit ? (
                <button
                  type="button"
                  onClick={() => setShowPurgeConfirmModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-amber-50 text-amber-800 border border-amber-300 shadow-xs transition cursor-pointer"
                  title="Initiate early sensitive document deletion following confirmed visa"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Purge Sensitive Docs' : 'Purger Docs Sensibles'}</span>
                </button>
              ) : null}

              {/* Save / Update Action (Green Emphasis Retained, Disabled/Greyed Out when Closed) */}
              {isAuthorizedToEdit && (
                <button
                  type="button"
                  onClick={handleSaveOrUpdateRecord}
                  disabled={isSaving || isRecordClosed(selectedCandidat)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition disabled:opacity-45 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed cursor-pointer"
                  title={isRecordClosed(selectedCandidat) ? 'Read-only: Record is closed' : 'Save modifications and refresh record'}
                >
                  {isSaving ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{isSaving ? 'Saving...' : 'Update / Save'}</span>
                </button>
              )}

              {/* Close Complete / Close Incomplete (ServiceNow Neutral, Positioned Beside Delete) */}
              {isAuthorizedToEdit && !isRecordClosed(selectedCandidat) && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.confirm(isEn ? 'Confirm closing this student record as Closed Complete? Linked records and history are preserved.' : 'Confirmer la clôture du dossier en Clôturé Complet ?')) return;
                      const note = window.prompt(isEn ? 'Enter mandatory closure note (min 10 chars):' : 'Note de clôture obligatoire (min 10 car.) :');
                      if (!note || note.trim().length < 10) {
                        onNotify(isEn ? 'A mandatory closure note (minimum 10 characters) is required.' : 'Une note de clôture obligatoire (minimum 10 caractères) est requise.');
                        return;
                      }
                      const res = await fetch('/api/candidats', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': (typeof crypto !== 'undefined' && 'randomUUID' in crypto) ? crypto.randomUUID() : `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` },
                        body: JSON.stringify({ ref: selectedCandidat.ref, action: 'close_student', closureStatus: 'CLOSED_COMPLETE', note: note.trim() }),
                      });
                      const data = await res.json().catch(() => ({})); if (res.ok && data?.ok) { await onRefresh?.(); onNotify(isEn ? 'Student record closed as Closed Complete.' : 'Dossier clôturé (Complet).'); } else { onNotify(data?.error || 'Closure failed.'); }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-slate-50 text-[#0f3d4c] border border-slate-300 shadow-xs transition cursor-pointer"
                  >
                    <span>{isEn ? 'Close Complete' : 'Clôturer Complet'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.confirm(isEn ? 'Confirm closing this student record as Closed Incomplete? Linked records and history are preserved.' : 'Confirmer la clôture du dossier en Clôturé Incomplet ?')) return;
                      const note = window.prompt(isEn ? 'Enter mandatory closure note (min 10 chars):' : 'Note de clôture obligatoire (min 10 car.) :');
                      if (!note || note.trim().length < 10) {
                        onNotify(isEn ? 'A mandatory closure note (minimum 10 characters) is required.' : 'Une note de clôture obligatoire (minimum 10 caractères) est requise.');
                        return;
                      }
                      const res = await fetch('/api/candidats', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': (typeof crypto !== 'undefined' && 'randomUUID' in crypto) ? crypto.randomUUID() : `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` },
                        body: JSON.stringify({ ref: selectedCandidat.ref, action: 'close_student', closureStatus: 'CLOSED_INCOMPLETE', note: note.trim() }),
                      });
                      const data = await res.json().catch(() => ({})); if (res.ok && data?.ok) { await onRefresh?.(); onNotify(isEn ? 'Student record closed as Closed Incomplete.' : 'Dossier clôturé (Incomplet).'); } else { onNotify(data?.error || 'Closure failed.'); }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-slate-50 text-[#0f3d4c] border border-slate-300 shadow-xs transition cursor-pointer"
                  >
                    <span>{isEn ? 'Close Incomplete' : 'Clôturer Incomplet'}</span>
                  </button>
                </>
              )}

              {/* Admin-Only Reopen Button (Visible only when closed, positioned in normal record action bar) */}
              {isAdmin && isRecordClosed(selectedCandidat) && (
                <button
                  type="button"
                  data-testid="record-action-reopen"
                  onClick={async () => {
                    const reason = window.prompt(
                      isEn
                        ? 'Enter mandatory reopening reason (minimum 10 characters):'
                        : 'Motif de réouverture obligatoire (minimum 10 caractères) :'
                    );
                    if (!reason || reason.trim().length < 10) {
                      onNotify(
                        isEn
                          ? 'A documented reopening reason (minimum 10 characters) is required.'
                          : 'Un motif de réouverture documenté (minimum 10 caractères) est requis.'
                      );
                      return;
                    }
                    const res = await fetch('/api/candidats/lifecycle', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': (typeof crypto !== 'undefined' && 'randomUUID' in crypto) ? crypto.randomUUID() : `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` },
                      body: JSON.stringify({
                        ref: selectedCandidat.ref,
                        event: 'CASE_REOPENED',
                        reopenReason: reason.trim(),
                      }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (res.ok && data?.ok && data?.is_closed === false) {
                      await onRefresh?.();
                      onNotify(isEn ? 'Student record reopened.' : 'Dossier étudiant rouvert.');
                    } else {
                      onNotify(data?.error || (isEn ? 'Reopen failed: record state did not unlock.' : 'Échec de réouverture : le dossier reste verrouillé.'));
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-slate-50 text-[#0f3d4c] border border-slate-300 shadow-xs transition cursor-pointer"
                >
                  <span>{isEn ? 'Reopen' : 'Rouvrir'}</span>
                </button>
              )}

              {/* Delete Action (Red Destructive Styling Retained — Admin Only) */}
              {isAdmin && (
                <button
                  type="button"
                  onClick={handleDeleteCheck}
                  disabled={isDeleting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition disabled:opacity-50 cursor-pointer"
                  title="Delete record with safeguard check"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Delete' : 'Supprimer'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Sub-Tabs: ServiceNow Student Record vs Milestones & Documents + Right-Aligned Record Presence */}
          <div className="border-b border-slate-200 px-6 bg-[#f9fbfd] flex items-center justify-between gap-4 text-xs font-bold">
            <div className="flex items-center gap-6 overflow-x-auto min-w-0">
              <button
                onClick={() => setActiveSubTab(1)}
                className={`py-3 border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors ${
                  activeSubTab === 1
                    ? 'border-indigo-600 text-indigo-700 font-extrabold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>{isEn ? 'Student Profile & Details' : 'Profil & Dossier Étudiant'}</span>
              </button>

              <button
                onClick={() => setActiveSubTab(2)}
                className={`py-3 border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors ${
                  activeSubTab === 2
                    ? 'border-indigo-600 text-indigo-700 font-extrabold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isEn ? 'Academic Milestones' : 'Jalons Académiques'}</span>
              </button>

              <button
                onClick={() => setActiveSubTab(3)}
                className={`py-3 border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors ${
                  activeSubTab === 3
                    ? 'border-indigo-600 text-indigo-700 font-extrabold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Building2 className="w-4 h-4" />
                <span>{isEn ? `Partner School Targets (${linkedSchoolApplications.length})` : `Vœux Écoles Partenaires (${linkedSchoolApplications.length})`}</span>
              </button>

              <button
                onClick={() => setActiveSubTab(4)}
                className={`py-3 border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors ${
                  activeSubTab === 4
                    ? 'border-indigo-600 text-indigo-700 font-extrabold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <ClipboardCheck className="w-4 h-4" />
                <span>{isEn ? `Documents (${selectedCandidat.pieces?.length || 0})` : `Pièces Justificatives (${selectedCandidat.pieces?.length || 0})`}</span>
              </button>
            </div>

            <RecordPresenceAvatars viewers={recordViewers} />
          </div>

          {/* TAB 1: SERVICENOW INCIDENT-INSPIRED STUDENT RECORD FORM */}
          {activeSubTab === 1 && (
            <div className="p-6 space-y-8">
              <fieldset
                disabled={isRecordClosed(selectedCandidat)}
                className={
                  isRecordClosed(selectedCandidat)
                    ? 'space-y-8 opacity-75 [&_input]:bg-slate-100 [&_input]:text-slate-500 [&_input]:cursor-not-allowed [&_select]:bg-slate-100 [&_select]:text-slate-500 [&_select]:cursor-not-allowed [&_textarea]:bg-slate-100 [&_textarea]:text-slate-500 [&_textarea]:cursor-not-allowed'
                    : 'space-y-8'
                }
              >
              {/* Form Grid: Sections A & B */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* SECTION A: STUDENT INFORMATION */}
                <div className="bg-slate-50/70 p-5 rounded-xl border border-slate-200/80 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-slate-200 text-indigo-950 font-bold text-xs uppercase tracking-wider">
                    <User className="w-4 h-4 text-indigo-600" />
                    <span>A. Student Information</span>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        {isEn ? 'LIEC Reference (Unique Identifier)' : 'Référence LIEC (Identifiant Unique)'}
                      </label>
                      <input
                        type="text"
                        readOnly
                        value={selectedCandidat.ref}
                        className="w-full py-2 px-3 rounded-lg border border-slate-200 bg-slate-100 font-mono font-bold text-slate-700 cursor-not-allowed"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {isEn ? 'Student Full Name *' : 'Nom & Prénom de l’Étudiant *'}
                      </label>
                      <input
                        type="text"
                        value={formFullName}
                        onChange={(e) => setFormFullName(e.target.value)}
                        className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 focus:ring-2 focus:ring-indigo-500"
                        required
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {isEn ? 'Email Address *' : 'Adresse Email *'}
                        </label>
                        <input
                          type="email"
                          value={formEmail}
                          onChange={(e) => setFormEmail(e.target.value)}
                          className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {isEn ? 'Phone / WhatsApp (max 14 digits) *' : 'Téléphone / WhatsApp (max 14 chiffres) *'}
                        </label>
                        <input
                          type="text"
                          value={formPhone}
                          onChange={(e) => setFormPhone(e.target.value)}
                          className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                          placeholder="+243 81 552 1904"
                          required
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {isEn ? "Nationality" : "Nationalité"}
                        </label>
                        <input
                          type="text"
                          value={formNationality}
                          onChange={(e) => setFormNationality(e.target.value)}
                          className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {isEn ? "Location / Residence" : "Lieu / Résidence"}
                        </label>
                        <input
                          type="text"
                          value={formCountry}
                          onChange={(e) => setFormCountry(e.target.value)}
                          className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {isEn ? 'Gender' : 'Sexe'}
                      </label>
                      <select
                        value={formSexe}
                        onChange={(e) => setFormSexe(e.target.value)}
                        className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 font-semibold"
                      >
                        <option value="Male">{isEn ? 'Male' : 'Masculin'}</option>
                        <option value="Female">{isEn ? 'Female' : 'Féminin'}</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {isEn ? "Admission Status" : "Statut d’Admission"}
                        </label>
                        <div
                          data-testid="section-a-admission-status"
                          className="w-full py-2 px-3 rounded-lg border border-slate-200 bg-slate-50 text-slate-900"
                          title={isEn ? 'Changed only through controlled lifecycle actions' : 'Modifiable uniquement via les actions de cycle de vie'}
                        >
                          {formAdmissionStatus || (isEn ? 'Not set' : 'Non défini')}
                          {formAdmissionStatus && !(ADMISSION_STATUSES as readonly string[]).includes(formAdmissionStatus) && (
                            <span className="ml-2 text-[10px] font-semibold text-amber-700">
                              {isEn ? 'Legacy status — lifecycle review needed' : 'Statut hérité — revue requise'}
                            </span>
                          )}
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {isEn ? "Procedure Status" : "Statut de Procédure"}
                        </label>
                        <div
                          data-testid="section-a-procedure-status"
                          className="w-full py-2 px-3 rounded-lg border border-slate-200 bg-slate-50 text-slate-900"
                          title={isEn ? 'Changed only through controlled lifecycle actions' : 'Modifiable uniquement via les actions de cycle de vie'}
                        >
                          {formProcedureStatus || (isEn ? 'Not set' : 'Non défini')}
                          {formProcedureStatus && !(PROCEDURE_STATUSES as readonly string[]).includes(formProcedureStatus) && (
                            <span className="ml-2 text-[10px] font-semibold text-amber-700">
                              {isEn ? 'Legacy status — lifecycle review needed' : 'Statut hérité — revue requise'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <StudentLifecyclePanel
                      candidateRef={selectedCandidat.ref}
                      role={currentRole}
                      isAdmin={isAdmin}
                      isClosed={isRecordClosed(selectedCandidat)}
                      reopenedForCorrection={Boolean(selectedCandidat?.reopened_for_correction)}
                      isEn={isEn}
                      onLifecycleUpdated={async () => {
                        await onRefresh?.();
                      }}
                    />
                    <ParentContractPanel
                      candidateRef={selectedCandidat.ref}
                      role={currentRole}
                      isEn={isEn}
                      onUpdated={async () => {
                        await onRefresh?.();
                      }}
                    />
                  </div>
                </div>

                {/* SECTION B: PARENT / TUTOR INFORMATION */}
                <div className="bg-slate-50/70 p-5 rounded-xl border border-slate-200/80 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-slate-200 text-indigo-950 font-bold text-xs uppercase tracking-wider">
                    <Shield className="w-4 h-4 text-teal-600" />
                    <span>{isEn ? 'B. PARENT / TUTOR INFORMATION' : 'B. INFORMATIONS PARENT / TUTEUR'}</span>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {isEn ? "Parent or Tutor Full Name" : "Nom du Parent ou Tuteur"}
                      </label>
                      <input
                        type="text"
                        value={formParentFullName}
                        onChange={(e) => setFormParentFullName(e.target.value)}
                        placeholder="Jean-Pierre Kabangele"
                        className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {isEn ? "Relationship to Student" : "Lien de Parenté"}
                      </label>
                      <select
                        value={formParentRelation}
                        onChange={(e) => setFormParentRelation(e.target.value)}
                        className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                      >
                        <option value="Father">{isEn ? 'Father' : 'Père'}</option>
                        <option value="Mother">{isEn ? 'Mother' : 'Mère'}</option>
                        <option value="Legal Tutor">{isEn ? 'Legal Guardian / Tutor' : 'Tuteur légal'}</option>
                        <option value="Uncle / Aunt">{isEn ? 'Uncle / Aunt' : 'Oncle / Tante'}</option>
                        <option value="Sponsor">{isEn ? 'Financial Sponsor' : 'Garant financier'}</option>
                        <option value="Other">{isEn ? 'Other' : 'Autre'}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {isEn ? "Parent Phone / WhatsApp (max 14 digits)" : "Téléphone Parent / WhatsApp (max 14 chiffres)"}
                      </label>
                      <input
                        type="text"
                        value={formParentPhone}
                        onChange={(e) => setFormParentPhone(e.target.value)}
                        placeholder="+243 81 900 12 34"
                        className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {isEn ? "Parent Email Address" : "Adresse Email du Parent"}
                      </label>
                      <input
                        type="email"
                        value={formParentEmail}
                        onChange={(e) => setFormParentEmail(e.target.value)}
                        placeholder="jp.kabangele@gmail.com"
                        className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                      />
                    </div>

                    <div className="p-3 bg-teal-50/60 rounded-lg border border-teal-200/80 text-[11px] text-teal-800">
                      <strong>{isEn ? "Guarantor Verification:" : "Vérification du Garant :"}</strong> {isEn ? "Financial sponsor records are linked to AVI calculations and consulate certificates." : "Les données du garant sont associées aux calculs AVI et attestations consulaires."}
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION C: ACADEMIC INTAKE & CONSULAR VISA OUTCOME */}
              <div className="bg-slate-50/70 p-5 rounded-xl border border-slate-200/80 space-y-4">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-200 text-indigo-950 font-bold text-xs uppercase tracking-wider">
                  <Plane className="w-4 h-4 text-blue-600" />
                  <span>{isEn ? 'C. Academic Intake & Consular Visa' : 'C. Session Académique & Visa Consulaire'}</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      {isEn ? 'Academic Intake Year' : 'Session Académique'}
                    </label>
                    <select
                      value={formApplicationYear}
                      onChange={(e) => setFormApplicationYear(e.target.value)}
                      className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 font-semibold"
                    >
                      <option value="2027–2028">2027–2028</option>
                      <option value="2026–2027">2026–2027</option>
                      <option value="2025–2026">2025–2026</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      {isEn ? 'Consular Visa Status *' : 'Statut Visa Consulaire *'}
                    </label>
                    <select
                      value={formVisaStatus}
                      onChange={(e) => setFormVisaStatus(e.target.value as any)}
                      className={`w-full py-2 px-3 rounded-lg border font-bold ${
                        formVisaStatus === 'Obtained'
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                          : formVisaStatus === 'Refused'
                          ? 'border-red-500 bg-red-50 text-red-900'
                          : formVisaStatus === 'Submitted'
                          ? 'border-amber-500 bg-amber-50 text-amber-900'
                          : 'border-slate-300 bg-white text-slate-900'
                      }`}
                    >
                      <option value="Not Applied">{isEn ? 'Not Applied' : 'Non Initié'}</option>
                      <option value="In Preparation">{isEn ? 'In Preparation' : 'En Préparation'}</option>
                      <option value="Submitted">{isEn ? 'Submitted (Pending Consular Decision)' : 'Déposé (En Attente Décision)'}</option>
                      <option value="Obtained">{isEn ? 'Obtained (Visa Accordé)' : 'Obtenu (Visa Accordé)'}</option>
                      <option value="Refused">{isEn ? 'Refused (Visa Refusé)' : 'Refusé (Visa Refusé)'}</option>
                      <option value="Withdrawn">{isEn ? 'Withdrawn' : 'Annulé / Abandonné'}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      {isEn ? 'Consular Decision Date' : 'Date de Décision Consulaire'}
                    </label>
                    <input
                      type="date"
                      value={formVisaDecisionDate}
                      onChange={(e) => setFormVisaDecisionDate(e.target.value)}
                      className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      {isEn ? 'Visa Application Submission Date' : 'Date de Dépôt du Visa'}
                    </label>
                    <input
                      type="date"
                      value={formVisaSubmissionDate}
                      onChange={(e) => setFormVisaSubmissionDate(e.target.value)}
                      className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      {isEn ? 'Consular Decision Notes / References' : 'Notes / Références Consulat'}
                    </label>
                    <input
                      type="text"
                      value={formVisaOutcomeNotes}
                      onChange={(e) => setFormVisaOutcomeNotes(e.target.value)}
                      placeholder="e.g. Visa VLS-TS validé Ambassade France Kinshasa"
                      className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                    />
                  </div>
                </div>
              </div>
              </fieldset>

              {/* SECTION D: DOCUMENT RETENTION POLICY & SAFEGUARDS */}
              <div className="bg-slate-50/70 p-5 rounded-xl border border-slate-200/80 space-y-3 text-xs">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200 text-indigo-950 font-bold uppercase tracking-wider">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>{isEn ? 'D. Sensitive Document Retention Compliance' : 'D. Conformité Rétention Documents Sensibles'}</span>
                  </div>
                  <span className="text-[10.5px] px-2.5 py-0.5 rounded-full font-bold bg-blue-100 text-blue-900">
                    11-Month Policy
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <div className="text-[10px] uppercase font-bold text-slate-500">Qualification Timestamp</div>
                    <div className="font-semibold text-slate-900 mt-1">
                      {selectedCandidat.qualified_at
                        ? new Date(selectedCandidat.qualified_at).toLocaleString()
                        : isEn ? 'Unverified (Requires Review)' : 'Non vérifié (Audit Requis)'}
                    </div>
                  </div>

                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <div className="text-[10px] uppercase font-bold text-slate-500">Purge Status</div>
                    <div className="font-semibold mt-1">
                      {selectedCandidat.documents_purged ? (
                        <span className="text-emerald-700 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Purged (Compliant)
                        </span>
                      ) : selectedCandidat.legal_review_status === 'LEGAL_HOLD' ? (
                        <span className="text-rose-700 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" /> {isEn ? 'Legal Hold (deletion blocked)' : 'Gel juridique (suppression bloquée)'}
                        </span>
                      ) : selectedCandidat.admission_status === 'Visa obtained' && selectedCandidat.visa_received_at ? (
                        <span className="text-amber-700 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" /> Eligible for Early Purge
                        </span>
                      ) : (
                        <span className="text-blue-700">Retention Period Active</span>
                      )}
                    </div>
                  </div>

                  <div className="p-3 bg-white rounded-lg border border-slate-200 flex flex-col justify-between">
                    <div className="text-[10px] uppercase font-bold text-slate-500">Early Deletion Action</div>
                    {selectedCandidat.documents_purged ? (
                      <div className="text-[11px] text-slate-500 italic mt-1">
                        {isEn ? 'All sensitive files permanently deleted.' : 'Pièces sensibles supprimées.'}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowPurgeConfirmModal(true)}
                        className="mt-1 px-2.5 py-1 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-md transition shadow-sm"
                      >
                        {isEn ? 'Purge Sensitive Documents' : 'Purger Documents'}
                      </button>
                    )}
                    {isAdmin && !selectedCandidat.documents_purged && (
                      <div className="mt-2 flex flex-wrap gap-1.5" data-testid="retention-admin-controls">
                        {selectedCandidat.legal_review_status === 'LEGAL_HOLD' ? (
                          <button type="button" onClick={() => handleLegalReview('release_legal_hold')}
                            className="px-2 py-0.5 text-[11px] font-semibold rounded border border-slate-300 bg-white hover:bg-slate-50">
                            {isEn ? 'Release Legal Hold' : 'Lever le gel juridique'}
                          </button>
                        ) : (
                          <>
                            <button type="button" onClick={() => handleLegalReview('set_legal_hold')}
                              className="px-2 py-0.5 text-[11px] font-semibold rounded border border-rose-300 text-rose-800 bg-white hover:bg-rose-50">
                              {isEn ? 'Set Legal Hold' : 'Activer le gel juridique'}
                            </button>
                            {selectedCandidat.legal_review_status !== 'APPROVED_FOR_DELETION' && (
                              <button type="button" onClick={() => handleLegalReview('approve_deletion')}
                                className="px-2 py-0.5 text-[11px] font-semibold rounded border border-slate-300 bg-white hover:bg-slate-50">
                                {isEn ? 'Approve Deletion' : 'Approuver la suppression'}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* SECTION E: DESCRIPTION */}
              <div className="bg-slate-50/70 p-5 rounded-xl border border-slate-200/80 space-y-2 text-xs">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-200 text-indigo-950 font-bold text-xs uppercase tracking-wider">
                  <FileText className="w-4 h-4 text-indigo-600" />
                  <span>C. Description &amp; Candidate Situation</span>
                </div>
                <p className="text-[11px] text-slate-500">
                  {isEn ? 'Comprehensive background, career plan, academic prerequisites, special constraints, or requirements.' : 'Projet d’études, débouchés visés, prérequis académiques et besoins spécifiques.'}
                </p>
                <textarea
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full p-3 rounded-lg border border-slate-300 bg-white text-slate-900 focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* SECTION D: COMMENTS & COMMUNICATIONS */}
              <div className="bg-slate-50/70 p-5 rounded-xl border border-slate-200/80 space-y-3 text-xs">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-200 text-indigo-950 font-bold text-xs uppercase tracking-wider">
                  <MessageSquare className="w-4 h-4 text-indigo-600" />
                  <span>D. Comments &amp; Communications</span>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={formNewComment}
                    onChange={(e) => setFormNewComment(e.target.value)}
                    placeholder={isEn ? "Enter an internal advisor note or student communication update..." : "Ajouter une note de suivi interne ou communication étudiant..."}
                    className="flex-1 py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleSaveOrUpdateRecord}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg shadow-sm"
                  >
                    Post Comment
                  </button>
                </div>

                {/* Historical Comments Stream */}
                {selectedCandidat.notes && selectedCandidat.notes.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <p className="text-[10.5px] font-semibold text-slate-400 uppercase">
                      {isEn ? 'Historical Communications:' : 'Historique des échanges :'}
                    </p>
                    {selectedCandidat.notes.map((n: any, idx: number) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs"
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                          <span className="font-bold text-slate-800">
                            {isEn && (n.author === 'Système' || n.author === 'Systeme') ? 'System' : n.author}
                          </span>
                          <span>
                            {isEn && (n.date === "À l'instant" || n.date === "A l'instant")
                              ? 'Just now'
                              : isEn && n.date === "Aujourd'hui, à l'instant"
                              ? 'Today, just now'
                              : n.date}
                          </span>
                        </div>
                        <p className="text-slate-700">
                          {isEn && n.text?.startsWith('Demande web reçue')
                            ? n.text.replace('Demande web reçue', 'Web application received')
                            : isEn && n.text?.startsWith('Passeport et Diplome')
                            ? 'Passport and Diploma documents submitted'
                            : n.text}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* SECTION E: ACTIVITIES / HISTORY STREAM */}
              <div className="bg-slate-50/70 p-5 rounded-xl border border-slate-200/80 space-y-3 text-xs">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-200 text-indigo-950 font-bold text-xs uppercase tracking-wider">
                  <History className="w-4 h-4 text-indigo-600" />
                  <span>{isEn ? 'E. Activities & Lifecycle History Stream' : 'E. Journal d’Activités & Historique'}</span>
                </div>

                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {selectedCandidat.history && selectedCandidat.history.length > 0 ? (
                    selectedCandidat.history.map((item: any, idx: number) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-start justify-between gap-3 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-800">
                              {isEn && item.author === 'Portail Web (demarrer-mon-projet)'
                                ? 'Public Website Portal (Start My Project)'
                                : item.author}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 text-slate-600 font-mono">
                              {item.activity_type || 'UPDATE'}
                            </span>
                          </div>
                          <p className="text-slate-600 mt-0.5">{item.details}</p>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap">
                          {item.timestamp}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-slate-400 italic text-[11px] p-2">
                      No previous activity logged. Initial record creation tracked.
                    </div>
                  )}
                </div>
              </div>

              {/* SECTION F: SERVICENOW RELATED LISTS */}
              <div className="pt-4 border-t-2 border-slate-200">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <Layers className="w-4 h-4 text-indigo-600" />
                      <span>{isEn ? 'Related Lists (Secondary Requests)' : 'Listes Associées (Dossiers Annexes)'}</span>
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      {isEn ? 'Directly view, track, or initiate secondary service requests linked to this student.' : 'Visualisez, suivez ou initiez directement les demandes de services associées à cet étudiant.'}
                    </p>
                  </div>

                  {/* Related Lists Sub-Tabs */}
                  <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-semibold text-slate-600">
                    <button
                      type="button"
                      onClick={() => setRelatedListTab('accommodation')}
                      className={`px-3 py-1 rounded-md transition ${
                        relatedListTab === 'accommodation'
                          ? 'bg-white text-indigo-600 shadow-sm'
                          : 'hover:text-slate-900'
                      }`}
                    >
                      {isEn ? `Accommodation (${linkedAccommodationRequests.length})` : `Logement (${linkedAccommodationRequests.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRelatedListTab('avi')}
                      className={`px-3 py-1 rounded-md transition ${
                        relatedListTab === 'avi'
                          ? 'bg-white text-indigo-600 shadow-sm'
                          : 'hover:text-slate-900'
                      }`}
                    >
                      {isEn ? `AVI Requests (${linkedAviRequests.length})` : `Dossiers AVI (${linkedAviRequests.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRelatedListTab('schools')}
                      className={`px-3 py-1 rounded-md transition ${
                        relatedListTab === 'schools'
                          ? 'bg-white text-indigo-600 shadow-sm'
                          : 'hover:text-slate-900'
                      }`}
                    >
                      {isEn ? `School Applications (${linkedSchoolApplications.length})` : `Candidatures Écoles (${linkedSchoolApplications.length})`}
                    </button>
                  </div>
                </div>

                {/* RELATED LIST CONTENT */}
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                  {/* LIST 1: ACCOMMODATION REQUESTS */}
                  {relatedListTab === 'accommodation' && (
                    <div>
                      <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">
                          {isEn ? `Accommodation Reservation Requests for ${selectedCandidat.full_name}` : `Demandes de Réservation de Logement pour ${selectedCandidat.full_name}`}
                        </span>
                        {isAuthorizedToEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenAccommodationCreation) {
                                onOpenAccommodationCreation(selectedCandidat.ref);
                              } else {
                                onNotify(`Initiating accommodation request for ${selectedCandidat.ref}...`);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-indigo-600 text-white rounded-md hover:bg-indigo-700"
                          >
                            <Plus className="w-3 h-3" />
                            <span>New Request</span>
                          </button>
                        )}
                      </div>

                      {linkedAccommodationRequests.length === 0 ? (
                        <div className="py-8 text-center text-xs text-slate-500 space-y-2">
                          <Home className="w-6 h-6 text-slate-300 mx-auto" />
                          <p>{isEn ? 'No accommodation requests linked to this student.' : 'Aucune demande de logement associée à cet étudiant.'}</p>
                          {isAuthorizedToEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                if (onOpenAccommodationCreation) {
                                  onOpenAccommodationCreation(selectedCandidat.ref);
                                }
                              }}
                              className="text-indigo-600 font-semibold hover:underline"
                            >
                              {isEn ? '+ Create New Accommodation Request' : '+ Créer une demande de logement'}
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-[10.5px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                              <tr>
                                <th className="py-2.5 px-3">Reference</th>
                                <th className="py-2.5 px-3">Location &amp; Type</th>
                                <th className="py-2.5 px-3">Arrival Date</th>
                                <th className="py-2.5 px-3">Budget</th>
                                <th className="py-2.5 px-3">Status</th>
                                <th className="py-2.5 px-3">Agent</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {linkedAccommodationRequests.map((acc: any) => (
                                <tr key={acc.ref} className="hover:bg-slate-50/60">
                                  <td className="py-2.5 px-3 font-mono font-bold text-indigo-600">
                                    {acc.ref}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <div className="font-semibold">{acc.preferred_location}</div>
                                    <div className="text-[10px] text-slate-400">{acc.accommodation_type}</div>
                                  </td>
                                  <td className="py-2.5 px-3">{acc.arrival_date}</td>
                                  <td className="py-2.5 px-3 font-medium">{acc.budget}</td>
                                  <td className="py-2.5 px-3">
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                        acc.status === 'Sent'
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                          : acc.status === 'Failed'
                                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                                          : 'bg-amber-50 text-amber-700 border-amber-200'
                                      }`}
                                    >
                                      {acc.status}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-500">{acc.assigned_agent}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* LIST 2: AVI REQUESTS */}
                  {relatedListTab === 'avi' && (
                    <div>
                      <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">
                          AVI &amp; Parent Financing Dossiers for {selectedCandidat.full_name}
                        </span>
                        {isAuthorizedToEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenAviCreation) {
                                onOpenAviCreation(selectedCandidat.ref);
                              } else {
                                onNotify(`Initiating AVI request for ${selectedCandidat.ref}...`);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700"
                          >
                            <Plus className="w-3 h-3" />
                            <span>New Request</span>
                          </button>
                        )}
                      </div>

                      {linkedAviRequests.length === 0 ? (
                        <div className="py-8 text-center text-xs text-slate-500 space-y-2">
                          <Euro className="w-6 h-6 text-slate-300 mx-auto" />
                          <p>No AVI requests currently linked to this student record.</p>
                          {isAuthorizedToEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                if (onOpenAviCreation) {
                                  onOpenAviCreation(selectedCandidat.ref);
                                }
                              }}
                              className="text-teal-600 font-semibold hover:underline"
                            >
                              + Create New AVI Request
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-[10.5px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                              <tr>
                                <th className="py-2.5 px-3">Reference</th>
                                <th className="py-2.5 px-3">Offer / Formula</th>
                                <th className="py-2.5 px-3">Amount (EUR)</th>
                                <th className="py-2.5 px-3">Parent Sponsor</th>
                                <th className="py-2.5 px-3">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {linkedAviRequests.map((avi: any) => (
                                <tr key={avi.ref} className="hover:bg-slate-50/60">
                                  <td className="py-2.5 px-3 font-mono font-bold text-teal-700">
                                    {avi.ref}
                                  </td>
                                  <td className="py-2.5 px-3 font-medium">{avi.offer_name || 'Classique'}</td>
                                  <td className="py-2.5 px-3 font-semibold">
                                    {Number(avi.principal_eur || 0).toLocaleString()} €
                                  </td>
                                  <td className="py-2.5 px-3">{avi.parent_name}</td>
                                  <td className="py-2.5 px-3">
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-teal-50 text-teal-700 border border-teal-200">
                                      {avi.status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* LIST 3: SCHOOL APPLICATIONS */}
                  {relatedListTab === 'schools' && (
                    <div>
                      <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">
                          Partner School Targets &amp; Applications in Lyon
                        </span>
                        {isAuthorizedToEdit && (
                          <button
                            type="button"
                            onClick={() => setShowNewVoeuModal(true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-[#0c685a] text-white rounded-md hover:bg-[#0c685a]/90"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Add Application Target</span>
                          </button>
                        )}
                      </div>

                      {linkedSchoolApplications.length === 0 ? (
                        <div className="py-8 text-center text-xs text-slate-500 space-y-2">
                          <Building2 className="w-6 h-6 text-slate-300 mx-auto" />
                          <p>No school applications currently added.</p>
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-[10.5px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                              <tr>
                                <th className="py-2.5 px-3">Partner Institution</th>
                                <th className="py-2.5 px-3">Program / Major</th>
                                <th className="py-2.5 px-3">Location</th>
                                <th className="py-2.5 px-3">Preference Rank</th>
                                <th className="py-2.5 px-3">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {linkedSchoolApplications.map((app: any, idx: number) => (
                                <tr key={idx} className="hover:bg-slate-50/60">
                                  <td className="py-2.5 px-3 font-semibold text-slate-900">
                                    {app.university}
                                  </td>
                                  <td className="py-2.5 px-3">{app.program}</td>
                                  <td className="py-2.5 px-3 text-slate-500">{app.location || 'Lyon'}</td>
                                  <td className="py-2.5 px-3 font-mono text-indigo-600">
                                    {app.rankBadge || `Choice #${idx + 1}`}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                      {app.statusBadge || 'Validated Target'}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: MILESTONES (Existing Jalons View) */}
          {activeSubTab === 2 && (
            <div className="p-6 space-y-4">
              {/* Phase 2C: Non-Destructive Student Record Closure Controls */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <span className="font-bold text-slate-700">
                    {isEn ? 'Record Lifecycle Status: ' : 'Statut du dossier : '}
                  </span>
                  {selectedCandidat.closure_status ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-extrabold text-[11px]">
                      {selectedCandidat.closure_status === 'CLOSED_COMPLETE'
                        ? isEn ? 'Closed Complete' : 'Clôturé Complet'
                        : isEn ? 'Closed Incomplete' : 'Clôturé Incomplet'}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[11px]">
                      {isEn ? 'Active' : 'Actif'}
                    </span>
                  )}
                </div>
                {isAuthorizedToEdit && (
                  <div className="flex flex-wrap items-center gap-2">
                    {!selectedCandidat.closure_status ? (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(isEn ? 'Confirm closing this student record as Closed Complete? Linked records and history are preserved.' : 'Confirmer la clôture du dossier en Clôturé Complet ?')) return;
                            const note = window.prompt(isEn ? 'Enter mandatory closure note (min 10 chars):' : 'Note de clôture obligatoire (min 10 car.) :');
                            if (!note || note.trim().length < 10) {
                              onNotify(isEn ? 'A mandatory closure note (minimum 10 characters) is required.' : 'Une note de clôture obligatoire (minimum 10 caractères) est requise.');
                              return;
                            }
                            const res = await fetch('/api/candidats', {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json', 'Idempotency-Key': (typeof crypto !== 'undefined' && 'randomUUID' in crypto) ? crypto.randomUUID() : `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` },
                              body: JSON.stringify({ ref: selectedCandidat.ref, action: 'close_student', closureStatus: 'CLOSED_COMPLETE', note: note.trim() }),
                            });
                            const data = await res.json().catch(() => ({})); if (res.ok && data?.ok) { await onRefresh?.(); onNotify(isEn ? 'Student record closed as Closed Complete.' : 'Dossier clôturé (Complet).'); } else { onNotify(data?.error || 'Closure failed.'); }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#092342] hover:bg-[#12365a] text-white text-[11px] font-bold cursor-pointer"
                        >
                          {isEn ? 'Close Complete' : 'Clôturer Complet'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(isEn ? 'Confirm closing this student record as Closed Incomplete? Linked records and history are preserved.' : 'Confirmer la clôture du dossier en Clôturé Incomplet ?')) return;
                            const note = window.prompt(isEn ? 'Enter mandatory closure note (min 10 chars):' : 'Note de clôture obligatoire (min 10 car.) :');
                            if (!note || note.trim().length < 10) {
                              onNotify(isEn ? 'A mandatory closure note (minimum 10 characters) is required.' : 'Une note de clôture obligatoire (minimum 10 caractères) est requise.');
                              return;
                            }
                            const res = await fetch('/api/candidats', {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json', 'Idempotency-Key': (typeof crypto !== 'undefined' && 'randomUUID' in crypto) ? crypto.randomUUID() : `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` },
                              body: JSON.stringify({ ref: selectedCandidat.ref, action: 'close_student', closureStatus: 'CLOSED_INCOMPLETE', note: note.trim() }),
                            });
                            const data = await res.json().catch(() => ({})); if (res.ok && data?.ok) { await onRefresh?.(); onNotify(isEn ? 'Student record closed as Closed Incomplete.' : 'Dossier clôturé (Incomplet).'); } else { onNotify(data?.error || 'Closure failed.'); }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          {isEn ? 'Close Incomplete' : 'Clôturer Incomplet'}
                        </button>
                      </>
                    ) : currentRole === 'admin' ? (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(isEn ? 'Confirm reopening this closed student record?' : 'Confirmer la réouverture de ce dossier clôturé ?')) return;
                          const reason = window.prompt(isEn ? 'Enter mandatory Admin reopening reason (min 10 chars):' : 'Motif de réouverture Admin obligatoire (min 10 car.) :');
                          if (!reason || reason.trim().length < 10) {
                            onNotify(isEn ? 'A mandatory reopening reason (minimum 10 characters) is required.' : 'Un motif de réouverture obligatoire (minimum 10 caractères) est requis.');
                            return;
                          }
                          const res = await fetch('/api/candidats', {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': (typeof crypto !== 'undefined' && 'randomUUID' in crypto) ? crypto.randomUUID() : `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` },
                            body: JSON.stringify({ ref: selectedCandidat.ref, action: 'reopen_student', reason: reason.trim() }),
                          });
                          const data = await res.json().catch(() => ({}));
                          if (res.ok && data?.ok && data?.closure_status === null) { await onRefresh?.(); onNotify(isEn ? 'Student record reopened.' : 'Dossier réouvert.'); }
                          else { onNotify(data?.error || 'Reopen failed.'); }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        {isEn ? 'Reopen Record (Admin)' : 'Réouvrir le dossier (Admin)'}
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
              <h3 className="font-bold text-slate-900 text-sm mb-2">{isEn ? "Academic & Consular Milestones" : "Jalons Académiques & Consulaires"}</h3>
              <div className="space-y-3">
                {selectedCandidat.jalons?.map((jalon: any) => (
                  <div
                    key={jalon.num}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-indigo-600">
                          {translateMilestone(jalon.label, isEn)}
                        </span>
                        <h4 className="font-bold text-slate-900 text-xs">
                          {translateMilestoneTitle(jalon.title, isEn)}
                        </h4>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                            jalon.tone === 'done'
                              ? 'bg-emerald-100 text-emerald-800'
                              : jalon.tone === 'active'
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {translateMilestoneStatus(jalon.status, isEn)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        {translateMilestoneDesc(jalon.description, isEn)}
                      </p>
                    </div>

                    {isAuthorizedToEdit && (
                      <div className="flex items-center gap-2">
                        {jalon.tone !== 'done' && (
                          <button
                            onClick={async () => {
                              const promptMsg = isEn
                                ? `Enter mandatory work note to mark Milestone ${jalon.num} (${translateMilestoneTitle(jalon.title, true)}) as Completed:`
                                : `Saisissez une note de travail obligatoire pour marquer le Jalon ${jalon.num} (${jalon.title}) comme Validé :`;
                              const note = window.prompt(promptMsg);
                              if (!note || note.trim().length < 10) {
                                onNotify(
                                  isEn
                                    ? 'A mandatory work note (minimum 10 characters) is required to complete a milestone.'
                                    : 'Une note de travail obligatoire (minimum 10 caractères) est requise pour valider un jalon.'
                                );
                                return;
                              }
                              const res = await fetch('/api/candidats', {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  ref: selectedCandidat.ref,
                                  action: 'complete_jalon',
                                  jalonNum: jalon.num,
                                  note: note.trim(),
                                }),
                              });
                              if (res.ok) {
                                onNotify(
                                  isEn
                                    ? `Milestone ${jalon.num} marked Completed with work note.`
                                    : `Jalon ${jalon.num} validé avec note de travail.`
                                );
                                onRefresh?.();
                              } else {
                                const err = await res.json().catch(() => ({}));
                                onNotify(err.error || (isEn ? 'Unable to complete milestone.' : 'Impossible de valider le jalon.'));
                              }
                            }}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 whitespace-nowrap cursor-pointer"
                          >
                            {isEn ? 'Complete Milestone' : 'Valider le Jalon'}
                          </button>
                        )}
                        <button
                          onClick={() => onAdvanceJalon(selectedCandidat.ref, jalon.num)}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 whitespace-nowrap cursor-pointer"
                        >
                          {isEn ? 'Set Active' : 'Activer'}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: PARTNER SCHOOL TARGETS */}
          {activeSubTab === 3 && (
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-900 text-sm">{isEn ? "Lyon Partner Schools" : "Écoles Partenaires de Lyon"}</h3>
                {isAuthorizedToEdit && (
                  <button
                    onClick={() => setShowNewVoeuModal(true)}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white"
                  >
                    + Add School Target
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {selectedCandidat.voeux?.map((voeu: any, idx: number) => (
                  <div key={idx} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                    <span className="text-[10px] font-bold text-indigo-600 font-mono">
                      {translateRankBadge(voeu.rankBadge, idx, isEn)}
                    </span>
                    <h4 className="font-bold text-slate-900 text-xs">{voeu.university}</h4>
                    <p className="text-xs text-slate-600">{voeu.program}</p>
                    <span className="inline-block mt-2 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                      {translateTargetStatus(voeu.statusBadge, isEn)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: DOCUMENTS */}
          {activeSubTab === 4 && (
            <div className="p-6 space-y-3">
              <h3 className="font-bold text-slate-900 text-sm mb-2">{isEn ? "Student Dossier Documents" : "Pièces Justificatives du Dossier"}</h3>
              <div className="space-y-2">
                {selectedCandidat.pieces?.map((piece: any, idx: number) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">
                        {translatePieceName(piece.name, isEn)}
                      </span>
                      <span className="text-slate-400 text-[11px] ml-2 font-mono">
                        {translatePieceMeta(piece.meta, isEn)}
                      </span>
                    </div>
                    <button
                      onClick={() => onTogglePiece(selectedCandidat.ref, idx)}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                        piece.status === 'valid'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {piece.status === 'valid'
                        ? (isEn ? '✓ Verified' : '✓ Validé')
                        : (isEn ? 'Pending Review' : 'En attente')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* DELETE SAFEGUARD CONFIRMATION MODAL */}
      {showDeleteConfirmModal && selectedCandidat && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl p-6 space-y-4 text-xs">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  {deleteSafeguardData?.hasLinkedRecords
                    ? 'Safeguard: Linked Requests Detected'
                    : 'Confirm Student Record Deletion'}
                </h3>
                <p className="text-slate-500 font-mono">{selectedCandidat.ref}</p>
              </div>
            </div>

            {deleteSafeguardData?.hasLinkedRecords ? (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-2">
                <p className="font-bold">
                  Cannot perform normal deletion: This student has {deleteSafeguardData.linkedCount} linked secondary request(s).
                </p>
                <div className="text-[11px] space-y-1">
                  {deleteSafeguardData.linkedRecords.map((r, i) => (
                    <div key={i} className="font-mono bg-white/70 p-1 rounded">
                      • {r}
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-rose-800 pt-1">
                  To protect data integrity, remove or archive linked requests first, or confirm an administrative cascade deletion.
                </p>
              </div>
            ) : (
              <p className="text-slate-600">
                Are you sure you want to permanently delete Student Record <strong>{selectedCandidat.full_name}</strong> ({selectedCandidat.ref})? This action will be logged in the audit trail.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirmModal(false);
                  setDeleteSafeguardData(null);
                }}
                disabled={isDeleting}
                className="px-3.5 py-2 font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>

              {deleteSafeguardData?.hasLinkedRecords ? (
                <button
                  type="button"
                  onClick={() => handleConfirmDelete(true)}
                  disabled={isDeleting}
                  className="px-4 py-2 font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow"
                >
                  {isDeleting ? 'Deleting...' : 'Force Cascade Delete'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleConfirmDelete(false)}
                  disabled={isDeleting}
                  className="px-4 py-2 font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow"
                >
                  {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CREATE NEW CANDIDAT MODAL */}
      {showNewCandidatModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4 my-8 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  {isEn ? 'Record a New Student Record' : 'Créer un Nouveau Candidat'}
                </h3>
              </div>
              <button
                onClick={() => setShowNewCandidatModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateCandSubmit} className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isEn ? 'Student Full Name *' : 'Nom & Prénom de l’Étudiant *'}
                </label>
                <input
                  type="text"
                  required
                  value={newCandName}
                  onChange={(e) => setNewCandName(e.target.value)}
                  placeholder="e.g. Dieudonné KABANGELE"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isEn ? 'Target Partner School Program *' : 'Filière Partenaire *'}
                </label>
                <select
                  value={newCandProgram}
                  onChange={(e) => setNewCandProgram(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                >
                  <option value="MyDigitalSchool Lyon — Web dev, digital creation, webmarketing & UX/UI design">
                    MyDigitalSchool Lyon — Web Dev &amp; UX/UI
                  </option>
                  <option value="ISCOM Lyon — Communication, advertising, marketing and events">
                    ISCOM Lyon — Communication &amp; Marketing
                  </option>
                  <option value="École Internationale Tunon Lyon — Tourism, hospitality, PR and events">
                    École Internationale Tunon Lyon — Hospitality &amp; Events
                  </option>
                  <option value="IHECF Lyon — Accounting, auditing, finance and management control">
                    IHECF Lyon — Accounting &amp; Audit
                  </option>
                  <option value="MBway Lyon — Management, HR, finance and international business">
                    MBway Lyon — International Business &amp; MBA
                  </option>
                  <optgroup label="ESMES Business School — Bachelors">
                    <option value="ESMES Business School — Bachelor HR">ESMES — Bachelor HR (Human Resources)</option>
                    <option value="ESMES Business School — Bachelor Business International">ESMES — Bachelor International Business</option>
                    <option value="ESMES Business School — Bachelor Marketing Digital and Communication">ESMES — Bachelor Digital Marketing & Communication</option>
                    <option value="ESMES Business School — Bachelor Comptabilité et Finance">ESMES — Bachelor Accounting & Finance</option>
                    <option value="ESMES Business School — Bachelor Négociation et Relation Client">ESMES — Bachelor Negotiation & Customer Relations</option>
                    <option value="ESMES Business School — Bachelor Informatique">ESMES — Bachelor Computer Science & IT</option>
                    <option value="ESMES Business School — Bachelor Management">ESMES — Bachelor Management</option>
                    <option value="ESMES Business School — Bachelor Commerce et Gestion des Entreprises">ESMES — Bachelor Commerce & Business Administration</option>
                    <option value="ESMES Business School — Bachelor Start-up Management">ESMES — Bachelor Start-up Management</option>
                    <option value="ESMES Business School — Bachelor Entrepreneuriat Social">ESMES — Bachelor Social Entrepreneurship</option>
                  </optgroup>
                  <optgroup label="ESMES Business School — Masters">
                    <option value="ESMES Business School — Master Management, Commerce et Entrepreneuriat">ESMES — Master Management, Commerce & Entrepreneurship</option>
                    <option value="ESMES Business School — Master Management des Ressources Humaines">ESMES — Master Human Resources Management</option>
                    <option value="ESMES Business School — Master Responsabilité Sociale des Entreprises">ESMES — Master Corporate Social Responsibility (CSR)</option>
                    <option value="ESMES Business School — Master Finance Conseil">ESMES — Master Financial Advisory</option>
                    <option value="ESMES Business School — Master Développement Fullstack">ESMES — Master Fullstack Development</option>
                    <option value="ESMES Business School — Master Management de la Santé">ESMES — Master Healthcare Management</option>
                    <option value="ESMES Business School — Master Comptabilité">ESMES — Master Accounting & Audit</option>
                  </optgroup>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Country</label>
                  <input
                    type="text"
                    value={newCandCountry}
                    onChange={(e) => setNewCandCountry(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{isEn ? 'Gender' : 'Sexe'}</label>
                  <select
                    value={newCandSexe}
                    onChange={(e) => setNewCandSexe(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 font-semibold"
                  >
                    <option value="Male">{isEn ? 'Male' : 'Masculin'}</option>
                    <option value="Female">{isEn ? 'Female' : 'Féminin'}</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Graduation Year</label>
                  <input
                    type="text"
                    value={newCandGraduationYear}
                    onChange={(e) => setNewCandGraduationYear(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isEn ? 'Parent / Tutor Full Name' : 'Nom du parent / tuteur'}
                  </label>
                  <input
                    type="text"
                    value={newCandParentName}
                    onChange={(e) => setNewCandParentName(e.target.value)}
                    placeholder="Jean-Pierre Kabangele"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isEn ? 'Parent Phone (max 14 digits)' : 'Tél parent (max 14 chiffres)'}
                  </label>
                  <input
                    type="text"
                    value={newCandParentPhone}
                    onChange={(e) => setNewCandParentPhone(e.target.value)}
                    placeholder="+243 81 900 12 34"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                  />
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowNewCandidatModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 font-bold shadow"
                >
                  Create Student Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD ACADEMIC TARGET */}
      {showNewVoeuModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">
                Add Academic Target ({selectedCandidat.full_name})
              </h3>
              <button
                onClick={() => setShowNewVoeuModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleAddVoeuSubmit} className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Partner School *</label>
                <select
                  value={voeuUniv}
                  onChange={(e) => {
                    const school = e.target.value;
                    setVoeuUniv(school);
                    if (school.includes('ISCOM')) setVoeuCode('ISCO');
                    else if (school.includes('MyDigitalSchool')) setVoeuCode('MDS');
                    else if (school.includes('Tunon')) setVoeuCode('TUNO');
                    else if (school.includes('IHECF')) setVoeuCode('IHEC');
                    else if (school.includes('MBway')) setVoeuCode('MBW');
                    else if (school.includes('ESMES')) setVoeuCode('ESMES');
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="ISCOM Lyon">ISCOM Lyon</option>
                  <option value="MyDigitalSchool Lyon">MyDigitalSchool Lyon</option>
                  <option value="École Internationale Tunon Lyon">École Internationale Tunon Lyon</option>
                  <option value="IHECF Lyon">IHECF Lyon</option>
                  <option value="MBway Lyon">MBway Lyon</option>
                  <option value="ESMES Business School">ESMES Business School</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Program / Major *</label>
                <input
                  type="text"
                  required
                  value={voeuProg}
                  onChange={(e) => setVoeuProg(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowNewVoeuModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 text-white px-5 py-2 font-bold"
                >
                  Add Target
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    
      {/* Modal: Comprehensive Edit Student Record */}
      {showEditModal && selectedCandidat && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-2xl border border-slate-100 space-y-4 max-h-[92vh] overflow-y-auto">
            {/* Persistent Student Record Header */}
            <div className="bg-[#06172e] text-[#93c5fd] -mx-6 -mt-6 mb-4 px-6 py-2.5 rounded-t-2xl text-[11px] font-extrabold uppercase tracking-widest flex items-center justify-between border-b border-blue-900/40">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>LIEC HEAV’N • STUDENT RECORD MANAGEMENT</span>
              </div>
              <span className="font-mono text-[10px] text-slate-300">{selectedCandidat.ref}</span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-md border border-indigo-200">
                    {selectedCandidat.ref}
                  </span>
                  <h3 className="text-lg font-extrabold text-[#092342]">
                    {isEn ? 'Edit Student Information' : 'Modifier les Informations de l’Étudiant'}
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isEn
                    ? 'Update candidate personal details, partner school assignment, and parent linkage.'
                    : 'Mettez à jour les données personnelles, l’école partenaire visée et le lien parent.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-base p-1"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveOrUpdateRecord();
              }}
              className="space-y-5 text-xs"
            >
              {/* Section 1: Personal Details */}
              <div className="space-y-3">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-indigo-700 block border-b border-slate-100 pb-1">
                  {isEn ? '1. Personal & Contact Details' : '1. Coordonnées & Données Personnelles'}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Student Full Name *' : 'Nom complet de l’étudiant *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={formFullName}
                      onChange={(e) => setFormFullName(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-900 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Email Address *' : 'Adresse Email *'}
                    </label>
                    <input
                      type="email"
                      required
                      value={formEmail}
                      onChange={(e) => setFormEmail(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span>{isEn ? 'Phone / WhatsApp *' : 'Téléphone / WhatsApp *'}</span>
                      <span className="text-[10px] text-slate-400 font-normal">
                        {formPhone.replace(/\D/g, '').length}/14 {isEn ? 'digits max' : 'chiffres max'}
                      </span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formPhone}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val.replace(/\D/g, '').length <= 14) {
                          setFormPhone(val);
                        }
                      }}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-900 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Gender' : 'Sexe'}
                    </label>
                    <select
                      value={formSexe}
                      onChange={(e) => setFormSexe(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white text-slate-900 font-semibold"
                    >
                      <option value="Male">{isEn ? 'Male' : 'Masculin'}</option>
                      <option value="Female">{isEn ? 'Female' : 'Féminin'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Nationality' : 'Nationalité'}
                    </label>
                    <input
                      type="text"
                      value={formNationality}
                      onChange={(e) => setFormNationality(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Location / Residence' : 'Lieu / Résidence'}
                    </label>
                    <input
                      type="text"
                      value={formCountry}
                      onChange={(e) => setFormCountry(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: School & Program Assignment */}
              <div className="space-y-3 pt-1">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-indigo-700 block border-b border-slate-100 pb-1">
                  {isEn ? '2. Partner School & Program Assignment' : '2. École Partenaire & Statut'}
                </span>
                <div className="space-y-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Target Partner School & Program *' : 'École Partenaire & Programme Visé *'}
                    </label>
                    <select
                      value={formProgram}
                      onChange={(e) => setFormProgram(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white text-slate-900 font-semibold"
                    >
                      <option value="ISCOM Lyon — Communication, Publicité & Marketing">
                        1. ISCOM Lyon (Communication, marketing & events)
                      </option>
                      <option value="MyDigitalSchool Lyon — Dév. Web & UX/UI">
                        2. MyDigitalSchool Lyon (Web dev, digital & UX/UI)
                      </option>
                      <option value="École Internationale Tunon Lyon — Tourisme & Hôtellerie">
                        3. École Internationale Tunon Lyon (Tourism, hospitality & PR)
                      </option>
                      <option value="IHECF Lyon — Comptabilité, Finance & Audit">
                        4. IHECF Lyon (Accounting, finance & audit)
                      </option>
                      <option value="Ipac Bachelor Factory Lyon — Commerce & Logistique">
                        5. Ipac Bachelor Factory Lyon (Commerce, management & logistics)
                      </option>
                      <option value="MBway Lyon — Management & Commerce International">
                        6. MBway Lyon (Management, entrepreneurship & HR)
                      </option>
                      <optgroup label={isEn ? "7. ESMES Business School — Bachelors (Bac +3)" : "7. ESMES Business School — Bachelors (Bac +3)"}>
                        {ESMES_BACHELOR_PROGRAMS.map((prog) => (
                          <option key={prog.value} value={prog.value}>
                            {isEn ? prog.labelEn : prog.labelFr}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label={isEn ? "7. ESMES Business School — Masters (Bac +5)" : "7. ESMES Business School — Masters (Bac +5)"}>
                        {ESMES_MASTER_PROGRAMS.map((prog) => (
                          <option key={prog.value} value={prog.value}>
                            {isEn ? prog.labelEn : prog.labelFr}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        {isEn ? 'Admission Status' : 'Statut d’Admission'}
                      </label>
                      <input
                        type="text"
                        value={formAdmissionStatus}
                        onChange={(e) => setFormAdmissionStatus(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-900"
                        placeholder="Admitted — Partner School Lyon"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        {isEn ? 'Procedure Status' : 'Statut de Procédure'}
                      </label>
                      <input
                        type="text"
                        value={formProcedureStatus}
                        onChange={(e) => setFormProcedureStatus(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-900"
                        placeholder="Milestone 2 (Academic Records)"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 3: Parent / Tutor Information */}
              <div className="space-y-3 pt-1">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-indigo-700 block border-b border-slate-100 pb-1">
                  {isEn ? '3. Parent / Tutor Information' : '3. Informations Parent / Tuteur'}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Parent Full Name' : 'Nom complet du parent'}
                    </label>
                    <input
                      type="text"
                      value={formParentFullName}
                      onChange={(e) => setFormParentFullName(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-900 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Relationship' : 'Lien de parenté'}
                    </label>
                    <select
                      value={formParentRelation}
                      onChange={(e) => setFormParentRelation(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white text-slate-900 font-semibold"
                    >
                      <option value="Father (Père)">{isEn ? 'Father' : 'Père'}</option>
                      <option value="Mother (Mère)">{isEn ? 'Mother' : 'Mère'}</option>
                      <option value="Legal Tutor (Tuteur Légal)">{isEn ? 'Legal Tutor' : 'Tuteur Légal'}</option>
                      <option value="Sponsor (Garant Financier)">{isEn ? 'Sponsor / Guarantor' : 'Garant Financier'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Parent Phone Number' : 'Téléphone du parent'}
                    </label>
                    <input
                      type="tel"
                      value={formParentPhone}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val.replace(/\D/g, '').length <= 14) {
                          setFormParentPhone(val);
                        }
                      }}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Parent Email Address' : 'Email du parent'}
                    </label>
                    <input
                      type="email"
                      value={formParentEmail}
                      onChange={(e) => setFormParentEmail(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* Section 4: Situation & Description */}
              <div className="space-y-1.5 pt-1">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-indigo-700 block border-b border-slate-100 pb-1">
                  {isEn ? '4. Situation & Notes' : '4. Situation & Notes'}
                </span>
                <textarea
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-slate-900"
                  placeholder={isEn ? "Academic background, career goals, specific requirements..." : "Parcours académique, projet professionnel..."}
                />
              </div>

              {/* Footer Actions */}
              <div className="pt-3 flex justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 font-extrabold shadow-sm transition disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isSaving ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{isSaving ? (isEn ? 'Saving...' : 'Enregistrement...') : (isEn ? 'Save Changes' : 'Enregistrer')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Purge Sensitive Documents Confirmation Modal */}
      {showPurgeConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden border border-slate-200">
            <div className="p-5 bg-gradient-to-r from-amber-600 to-amber-700 text-white flex items-center gap-3">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <div>
                <h3 className="text-base font-bold">
                  {isEn ? 'Confirm Sensitive Document Deletion' : 'Confirmer la Purge des Documents Sensibles'}
                </h3>
                <p className="text-xs text-amber-100">
                  {isEn ? 'LIEC 11-Month Document Retention Policy' : 'Politique de Rétention 11 Mois LIEC'}
                </p>
              </div>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700">
              <p>
                {isEn
                  ? `You are about to permanently delete all sensitive supporting documents (passports, financial statements, partner accommodation uploads) for ${selectedCandidat.full_name} (${selectedCandidat.ref}).`
                  : `Vous allez supprimer définitivement les pièces justificatives sensibles (passeports, relevés, documents hébergement) pour ${selectedCandidat.full_name} (${selectedCandidat.ref}).`}
              </p>
              <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-amber-900 space-y-1">
                <div className="font-bold">{isEn ? 'Safeguards Preserved:' : 'Données Préservées :'}</div>
                <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                  <li>{isEn ? 'Student profile, program choice, and contacts preserved' : 'Profil, choix de programme et contacts préservés'}</li>
                  <li>{isEn ? 'Academic intake reporting metrics preserved' : 'Statistiques et rapports de session préservés'}</li>
                  <li>{isEn ? 'Partner accommodation tokens revoked immediately' : 'Tokens partenaires logement révoqués immédiatement'}</li>
                  <li>{isEn ? 'S3-compatible storage objects permanently deleted' : 'Objets S3 supprimés définitivement'}</li>
                </ul>
              </div>
            </div>
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPurgeConfirmModal(false)}
                disabled={purgingDocuments}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 rounded-lg transition"
              >
                {isEn ? 'Cancel' : 'Annuler'}
              </button>
              <button
                type="button"
                onClick={handlePurgeDocuments}
                disabled={purgingDocuments}
                className="px-4 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg transition shadow-sm disabled:opacity-50 flex items-center gap-1.5"
              >
                {purgingDocuments ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>{purgingDocuments ? (isEn ? 'Purging...' : 'Purge en cours...') : (isEn ? 'Confirm Permanent Deletion' : 'Confirmer la Suppression')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
