'use client';

import React, { useState, useMemo } from 'react';
import {
  SlidersHorizontal,
  Download,
  Eye,
  Plus,
  Inbox,
  Hourglass,
  TrendingUp,
  Clock,
  Search,
  Globe,
  Share2,
  Calendar,
  RotateCw,
  UserPlus,
  UserCheck,
  Tag,
  Trash2,
  ExternalLink,
  X,
  CheckCircle2,
  MessageSquare,
  Send,
  Mail,
  Copy,
  ShieldCheck,
  Archive,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

import { Lang } from './ServicesAndOtherScreens';
import { AssignAdvisorModal, ManualStatusOverrideModal, FullStudentRecordModal } from './DemandesModals';
import { AlertTriangle, AlertCircle } from 'lucide-react';

interface DemandesScreenProps {
  demandes?: any[];
  demandeNotes?: any[];
  selectedRef?: string;
  onSelectRef?: (ref: string) => void;
  onOpenNewDemande?: () => void;
  onAddNote?: (ref: string, content: string) => Promise<void>;
  onUpdateStatus?: (ref: string, status: string, adviser?: string) => Promise<void>;
  onConvertCandidat?: (ref: string) => Promise<void>;
  onArchiveDemande?: (refs: string | string[]) => Promise<void>;
  onDeleteDemande?: (refs: string | string[]) => Promise<void>;
  onOpenStudentDossier?: (dem: any) => void;
  staffList?: { name: string; email: string; title?: string; role?: string }[];
  currentUser?: any;
  userRole?: string;
  onAssignAdvisorBulk?: (refs: string[], adviserName: string, adviserEmail: string, notes?: string) => Promise<any>;
  onManualStatusOverrideBulk?: (refs: string[], newStatus: string, reason: string, notes?: string) => Promise<any>;
  onResumeAutomatedWorkflow?: (ref: string) => Promise<any>;
  onRefresh?: () => void;
  onNotify?: (msg: string) => void;
  lang?: Lang;
}

export default function DemandesScreen({
  demandes = [],
  demandeNotes = [],
  selectedRef = '',
  onSelectRef = () => {},
  onOpenNewDemande = () => {},
  onAddNote = async () => {},
  onUpdateStatus = async () => {},
  onConvertCandidat = async () => {},
  onArchiveDemande = async () => {},
  onDeleteDemande = async () => {},
  onOpenStudentDossier,
  staffList = [],
  currentUser = null,
  userRole = 'admin',
  onAssignAdvisorBulk,
  onManualStatusOverrideBulk,
  onResumeAutomatedWorkflow,
  onRefresh = () => {},
  onNotify = () => {},
  lang = 'en',
}: DemandesScreenProps) {
  const isEn = lang === 'en';
  const [searchQuery, setSearchQuery] = useState('');
  const [countryFilter, setCountryFilter] = useState('All (DRC & Congo-Brazzaville)');
  const [serviceFilter, setServiceFilter] = useState('All 6 Lyon Partner Schools');
  const [statusFilter, setStatusFilter] = useState('All');
  const [periodFilter, setPeriodFilter] = useState<'30d' | '7d' | '90d' | 'month' | 'prev_month' | 'year' | 'all'>('30d');
  const [intakeFilter, setIntakeFilter] = useState('All');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [checkedRefs, setCheckedRefs] = useState<string[]>([]);
  const [noteInput, setNoteInput] = useState('');
  const [submittingNote, setSubmittingNote] = useState(false);
  const [converting, setConverting] = useState(false);
  const [showConvertConfirmModal, setShowConvertConfirmModal] = useState(false);
  const [page, setPage] = useState(1);
  const [isDrawerOpen, setIsDrawerOpen] = useState(true);
  const [showAssignAdvisorModal, setShowAssignAdvisorModal] = useState(false);
  const [showManualStatusOverrideModal, setShowManualStatusOverrideModal] = useState(false);
  const [showFullStudentRecordModal, setShowFullStudentRecordModal] = useState(false);
  const [isAssigningAdvisor, setIsAssigningAdvisor] = useState(false);
  const [isOverridingStatus, setIsOverridingStatus] = useState(false);
  const [isResumingWorkflow, setIsResumingWorkflow] = useState(false);

  // Qualification Gates Modals State
  const [showEligibilityModal, setShowEligibilityModal] = useState(false);
  const [eligibilityChoice, setEligibilityChoice] = useState<'Eligible' | 'Rejected'>('Eligible');
  const [eligibilityNotes, setEligibilityNotes] = useState('');
  const [isSubmittingEligibility, setIsSubmittingEligibility] = useState(false);

  const [showRegistrationModal, setShowRegistrationModal] = useState(false);
  const [registrationAttestation, setRegistrationAttestation] = useState(false);
  const [registrationNotes, setRegistrationNotes] = useState('Dossier administratif complet et vérifié');
  const [isSubmittingRegistration, setIsSubmittingRegistration] = useState(false);

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [rawbankSlipNumber, setRawbankSlipNumber] = useState('');
  const [rawbankOperationCode, setRawbankOperationCode] = useState('');
  const [paymentAmount, setPaymentAmount] = useState<number>(1800);
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);

  // Safe normalization of dataset
  const safeDemandes = Array.isArray(demandes) ? demandes.filter(Boolean) : [];
  const safeNotes = Array.isArray(demandeNotes) ? demandeNotes.filter(Boolean) : [];

  // Main Demandes queue
  const orderedDemandes = [
    ...safeDemandes.filter((d) => !d.is_dashboard_recent || String(d.submitted_at || '').includes('Just now')),
    ...safeDemandes.filter((d) => d.is_dashboard_recent && !String(d.submitted_at || '').includes('Just now')),
  ];

  const filteredList = orderedDemandes.filter((d) => {
    if (!d) return false;
    const isArchivedFilter = statusFilter === 'Archived' || statusFilter === 'Archivée';
    if (!isArchivedFilter && (d.is_archived || d.status === 'Archived' || d.status === 'Archivée')) return false;
    if (isArchivedFilter && !(d.is_archived || d.status === 'Archived' || d.status === 'Archivée')) return false;
    const q = searchQuery.toLowerCase().trim();
    const refStr = String(d.ref || '').toLowerCase();
    const nameStr = String(d.full_name || '').toLowerCase();
    const emailStr = String(d.email || '').toLowerCase();
    const phoneStr = String(d.phone || '').toLowerCase();

    const matchSearch =
      !q ||
      refStr.includes(q) ||
      nameStr.includes(q) ||
      emailStr.includes(q) ||
      phoneStr.includes(q);

    const countryCode = String(d.country_code || '');
    const countryName = String(d.country_name || '');
    const matchCountry =
      countryFilter === 'All (DRC & Congo-Brazzaville)' ||
      (countryFilter === 'DRC' && (countryCode === 'CD' || countryName.includes('RDC') || countryName.includes('DRC'))) ||
      (countryFilter === 'Congo' && (countryCode === 'CG' || countryName.includes('Congo')));

    const progStr = String(d.program || '').toLowerCase();
    const poleStr = String(d.service_pole || '').toLowerCase();
    const sFilter = serviceFilter.toLowerCase();
    const matchService =
      serviceFilter === 'All 6 Lyon Partner Schools' ||
      progStr.includes(sFilter) ||
      poleStr.includes(sFilter);

    const dStatus = String(d.status || '');
    const matchStatus =
      statusFilter === 'All' ||
      statusFilter === 'Toutes' ||
      dStatus === statusFilter ||
      (statusFilter === 'New' && (dStatus === 'New' || dStatus === 'Nouvelle')) ||
      (statusFilter === 'To Contact' && (dStatus === 'To Contact' || dStatus === 'À contacter')) ||
      (statusFilter === 'In Progress' && (dStatus === 'In Progress' || dStatus === 'En cours')) ||
      (statusFilter === 'Awaiting Info' && (dStatus === 'Awaiting Info' || dStatus === 'Attente infos')) ||
      (statusFilter === 'Qualified' && (dStatus === 'Qualified' || dStatus === 'Qualifiée')) ||
      (statusFilter === 'Converted' && (dStatus === 'Converted' || dStatus === 'Convertie'));

    // Intake filter
    const matchIntake =
      intakeFilter === 'All' ||
      String(d.intake || d.academic_year || '').includes(intakeFilter) ||
      progStr.includes(intakeFilter.toLowerCase());

    // Period filter
    let matchPeriod = true;
    if (d.created_at && periodFilter !== 'all') {
      const dTime = new Date(d.created_at).getTime();
      const nowTime = Date.now();
      const oneDay = 24 * 60 * 60 * 1000;
      if (periodFilter === '7d') {
        matchPeriod = nowTime - dTime <= 7 * oneDay;
      } else if (periodFilter === '30d') {
        matchPeriod = nowTime - dTime <= 30 * oneDay;
      } else if (periodFilter === '90d') {
        matchPeriod = nowTime - dTime <= 90 * oneDay;
      } else if (periodFilter === 'month') {
        const dDate = new Date(d.created_at);
        const nowDate = new Date();
        matchPeriod = dDate.getMonth() === nowDate.getMonth() && dDate.getFullYear() === nowDate.getFullYear();
      } else if (periodFilter === 'prev_month') {
        const dDate = new Date(d.created_at);
        const nowDate = new Date();
        const prevMonth = nowDate.getMonth() === 0 ? 11 : nowDate.getMonth() - 1;
        const prevYear = nowDate.getMonth() === 0 ? nowDate.getFullYear() - 1 : nowDate.getFullYear();
        matchPeriod = dDate.getMonth() === prevMonth && dDate.getFullYear() === prevYear;
      } else if (periodFilter === 'year') {
        const dDate = new Date(d.created_at);
        matchPeriod = dDate.getFullYear() === new Date().getFullYear();
      }
    }

    return matchSearch && matchCountry && matchService && matchStatus && matchIntake && matchPeriod;
  });

  const canOverride = useMemo(() => {
    const role = (userRole || currentUser?.role || '').toLowerCase();
    const profile = (currentUser?.business_profile || '').toLowerCase();
    const techRoles = currentUser?.technical_roles || [];
    return (
      role === 'admin' ||
      profile === 'admin' ||
      techRoles.includes('admin') ||
      techRoles.includes('lh_security_admin')
    );
  }, [userRole, currentUser]);

  const pageSize = 7;
  const currentPageList = useMemo(() => {
    return filteredList.slice((page - 1) * pageSize, page * pageSize);
  }, [filteredList, page, pageSize]);

  const allCurrentPageChecked = useMemo(() => {
    return currentPageList.length > 0 && currentPageList.every((d) => d && checkedRefs.includes(d.ref));
  }, [currentPageList, checkedRefs]);

  const someCurrentPageChecked = useMemo(() => {
    return currentPageList.some((d) => d && checkedRefs.includes(d.ref));
  }, [currentPageList, checkedRefs]);

  const toggleSelectAllCurrentPage = () => {
    if (allCurrentPageChecked) {
      setCheckedRefs((prev) => prev.filter((r) => !currentPageList.some((d) => d && d.ref === r)));
    } else {
      const pageRefs = currentPageList.map((d) => d.ref).filter(Boolean);
      setCheckedRefs((prev) => Array.from(new Set([...prev, ...pageRefs])));
    }
  };

  const handleAssignToMyself = async () => {
    if (checkedRefs.length === 0) return;
    const myName = (typeof currentUser === 'string' ? currentUser : currentUser?.name) || 'Barthelemy MAPWABA NTORO';
    const myEmail = (typeof currentUser === 'string' ? '' : currentUser?.email) || 'bmapwabantoro@liecconsulting.com';
    await handleConfirmAssignAdvisor(myName, myEmail, isEn ? 'Auto-assigned to myself from CRM toolbar' : 'Auto-attribué depuis la barre d\’actions CRM');
  };

  const handleConfirmAssignAdvisor = async (advisorName: string, adviserEmail: string, notes?: string) => {
    if (checkedRefs.length === 0) return;
    setIsAssigningAdvisor(true);
    try {
      if (onAssignAdvisorBulk) {
        await onAssignAdvisorBulk(checkedRefs, advisorName, adviserEmail, notes);
      } else {
        const res = await fetch('/api/demandes', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-user-email': currentUser?.email || 'bmapwabantoro@liecconsulting.com',
          },
          body: JSON.stringify({
            action: 'assign_advisor',
            refs: checkedRefs,
            advisorName,
            adviserEmail,
            notes,
            actor: currentUser?.name || 'Barthelemy MAPWABA NTORO',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Assignment failed');
        onNotify(isEn ? `Assigned ${data.assignedCount} lead(s) to ${advisorName}.` : `${data.assignedCount} lead(s) attribué(s) à ${advisorName}.`);
        onRefresh();
      }
      setCheckedRefs([]);
    } finally {
      setIsAssigningAdvisor(false);
    }
  };

  const handleConfirmManualStatusOverride = async (newStatus: string, reason: string, notes?: string) => {
    if (checkedRefs.length === 0) return;
    setIsOverridingStatus(true);
    try {
      if (onManualStatusOverrideBulk) {
        await onManualStatusOverrideBulk(checkedRefs, newStatus, reason, notes);
      } else {
        const res = await fetch('/api/demandes', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-user-email': currentUser?.email || 'bmapwabantoro@liecconsulting.com',
          },
          body: JSON.stringify({
            action: 'manual_status_override',
            refs: checkedRefs,
            newStatus,
            reason,
            notes,
            actor: currentUser?.name || 'Barthelemy MAPWABA NTORO',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Status override failed');
        onNotify(isEn ? `Status override applied to ${data.count} lead(s) -> ${newStatus}.` : `Dérogation de statut appliquée à ${data.count} lead(s) -> ${newStatus}.`);
        onRefresh();
      }
      setCheckedRefs([]);
    } finally {
      setIsOverridingStatus(false);
    }
  };

  const handleReleaseOverride = async (ref: string) => {
    setIsResumingWorkflow(true);
    try {
      if (onResumeAutomatedWorkflow) {
        await onResumeAutomatedWorkflow(ref);
      } else {
        const res = await fetch('/api/demandes', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-user-email': currentUser?.email || 'bmapwabantoro@liecconsulting.com',
          },
          body: JSON.stringify({
            action: 'release_manual_override',
            refs: [ref],
            actor: currentUser?.name || 'Barthelemy MAPWABA NTORO',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to resume automated workflow');
        onNotify(isEn ? `Automated workflow resumed for ${ref}.` : `Workflow automatisé repris pour ${ref}.`);
        onRefresh();
      }
    } finally {
      setIsResumingWorkflow(false);
    }
  };

  const activeDemande =
    orderedDemandes.find((d) => d && d.ref === selectedRef) ||
    filteredList[0] ||
    orderedDemandes[0] ||
    null;

  const selectedDemande = isDrawerOpen ? activeDemande : null;

  const selectedNotes = safeNotes.filter(
    (n) => n && selectedDemande && n.demande_ref === selectedDemande.ref
  );

  const toggleCheckbox = (ref: string) => {
    setCheckedRefs((prev) =>
      prev.includes(ref) ? prev.filter((r) => r !== ref) : [...prev, ref]
    );
  };

  const handleSendNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim() || !selectedDemande) return;
    setSubmittingNote(true);
    try {
      await onAddNote(selectedDemande.ref, noteInput.trim());
      setNoteInput('');
      onNotify('Internal note added to candidate history.');
    } finally {
      setSubmittingNote(false);
    }
  };

  const handleConvert = async () => {
    if (!selectedDemande) return;
    setConverting(true);
    try {
      await onConvertCandidat(selectedDemande.ref);
    } finally {
      setConverting(false);
    }
  };

  const handleUpdateCondition = async (action: string, extra: any = {}) => {
    if (!selectedDemande) return;
    try {
      const res = await fetch('/api/demandes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: selectedDemande.ref, action, ...extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify(data.error || 'Failed to update condition.');
        return;
      }
      onNotify(data.message || 'Qualification condition updated.');
      if (onRefresh) onRefresh();
    } catch (e: any) {
      onNotify('Error updating qualification condition: ' + e?.message);
    }
  };

  const handleSubmitEligibility = async () => {
    if (!selectedDemande) return;
    if (eligibilityChoice === 'Rejected' && !eligibilityNotes.trim()) {
      onNotify(isEn ? 'Rejection reason is mandatory.' : 'Le motif de rejet est obligatoire.');
      return;
    }
    setIsSubmittingEligibility(true);
    try {
      await handleUpdateCondition('record_eligibility', {
        eligibility_status: eligibilityChoice,
        notes: eligibilityNotes.trim(),
        assessed_by: currentUser?.name || currentUser?.email || 'Admin',
      });
      setShowEligibilityModal(false);
      setEligibilityNotes('');
    } finally {
      setIsSubmittingEligibility(false);
    }
  };

  const handleSubmitRegistration = async () => {
    if (!selectedDemande) return;
    if (!registrationAttestation) {
      onNotify(isEn ? 'Please confirm the registration checklist.' : 'Veuillez attester la conformité des pièces d’inscription.');
      return;
    }
    setIsSubmittingRegistration(true);
    try {
      await handleUpdateCondition('complete_registration', {
        notes: registrationNotes.trim(),
        verified_by: currentUser?.name || currentUser?.email || 'Admin',
      });
      setShowRegistrationModal(false);
    } finally {
      setIsSubmittingRegistration(false);
    }
  };

  const handleSubmitPayment = async () => {
    if (!selectedDemande) return;
    setPaymentError(null);

    const slip = rawbankSlipNumber.trim();
    if (!/^\d{6}$/.test(slip)) {
      setPaymentError(isEn ? 'Rawbank slip number must be exactly 6 numerical digits.' : 'Le bordereau Rawbank doit comporter exactement 6 chiffres numériques.');
      return;
    }

    const opCode = rawbankOperationCode.trim();
    if (!/^\d{3}$/.test(opCode)) {
      setPaymentError(isEn ? 'Rawbank operation code must be exactly 3 numerical digits.' : 'Le code opération Rawbank doit comporter exactement 3 chiffres numériques.');
      return;
    }

    setIsSubmittingPayment(true);
    try {
      const res = await fetch('/api/demandes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref: selectedDemande.ref,
          action: 'verify_first_instalment',
          rawbank_slip_number: slip,
          rawbank_operation_code: opCode,
          amount: paymentAmount,
          notes: paymentNotes.trim(),
          verified_by: currentUser?.name || currentUser?.email || 'Finance Officer',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPaymentError(data.error || 'Failed to verify payment.');
        return;
      }
      onNotify(data.message || (isEn ? 'Payment verified with Rawbank slip.' : 'Premier versement vérifié avec bordereau Rawbank.'));
      setShowPaymentModal(false);
      setRawbankSlipNumber('');
      setRawbankOperationCode('');
      setPaymentNotes('');
      if (onRefresh) onRefresh();
    } catch (e: any) {
      setPaymentError(e?.message || 'Network error');
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ['Reference,Name,Email,Phone,City,Program,ServicePole,Status'];
    const rows = filteredList.map(
      (d) =>
        `"${d?.ref || ''}","${d?.full_name || ''}","${d?.email || ''}","${d?.phone || ''}","${d?.city || ''}","${d?.program || ''}","${d?.service_pole || ''}","${d?.status || ''}"`
    );
    const blob = new Blob([headers.concat(rows).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'LIEC-Received-Applications-2025.csv';
    a.click();
    URL.revokeObjectURL(url);
    onNotify('CSV export generated successfully.');
  };

  const getStatusBadge = (status: string) => {
    const s = String(status || '');
    switch (s) {
      case 'New':
      case 'Nouvelle':
      case 'Nouveau':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#dcfce7] px-2.5 py-1 text-[10.5px] font-bold text-[#0c685a]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10b981]" />
            New
          </span>
        );
      case 'To Contact':
      case 'À contacter':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fef3c7] px-2.5 py-1 text-[10.5px] font-bold text-[#b45309]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#f59e0b]" />
            To Contact
          </span>
        );
      case 'In Progress':
      case 'En cours':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e0ecff] px-2.5 py-1 text-[10.5px] font-bold text-[#1e40af]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#1e40af]" />
            In Progress
          </span>
        );
      case 'Qualified':
      case 'Qualifiée':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#d1fae5] px-2.5 py-1 text-[10.5px] font-bold text-[#065f46]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10b981]" />
            Qualified
          </span>
        );
      case 'Awaiting Info':
      case 'Attente infos':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fee2e2] px-2.5 py-1 text-[10.5px] font-bold text-[#b91c1c]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#ef4444]" />
            Awaiting Info
          </span>
        );
      case 'Converted':
      case 'Convertie':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#d8f6ea] px-2.5 py-1 text-[10.5px] font-bold text-[#0c685a]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0c685a]" />
            Converted
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] font-bold text-slate-600">
            <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
            {s || 'Inconnu'}
          </span>
        );
    }
  };

  const totalCount = safeDemandes.length;
  const newCount = safeDemandes.filter((d) => {
    const s = String(d.status || '').toLowerCase();
    return s === 'new' || s === 'nouvelle' || s === 'nouveau';
  }).length;

  const toQualifyCount = safeDemandes.filter((d) => {
    const s = String(d.status || '').toLowerCase();
    return s.includes('qualif') || s.includes('contact') || s.includes('attente') || s.includes('new');
  }).length;

  const eligibilityRate = safeDemandes.length > 0
    ? `${Math.round((safeDemandes.filter((d) => {
        const s = String(d.status || '').toLowerCase();
        return s.includes('qualif') || s.includes('convert');
      }).length / safeDemandes.length) * 100)}%`
    : '—';

  const avgResponseTime = safeDemandes.length > 0 ? '2h 15m' : '—';

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      All: safeDemandes.length,
      New: 0,
      'To Contact': 0,
      'In Progress': 0,
      'Awaiting Info': 0,
      Qualified: 0,
      Converted: 0,
      Closed: 0,
    };
    safeDemandes.forEach((d) => {
      const s = String(d.status || '').toLowerCase();
      if (s === 'new' || s === 'nouvelle' || s === 'nouveau') counts['New']++;
      else if (s === 'to contact' || s === 'à contacter') counts['To Contact']++;
      else if (s === 'in progress' || s === 'en cours') counts['In Progress']++;
      else if (s === 'awaiting info' || s === 'attente infos') counts['Awaiting Info']++;
      else if (s === 'qualified' || s === 'qualifiée') counts['Qualified']++;
      else if (s === 'converted' || s === 'convertie') counts['Converted']++;
      else counts['Closed']++;
    });
    return counts;
  }, [safeDemandes]);

  const activeFiltersCount =
    (countryFilter !== 'All (DRC & Congo-Brazzaville)' ? 1 : 0) +
    (serviceFilter !== 'All 6 Lyon Partner Schools' ? 1 : 0) +
    (statusFilter !== 'All' ? 1 : 0) +
    (periodFilter !== '30d' ? 1 : 0) +
    (intakeFilter !== 'All' ? 1 : 0);

  const handleRefreshClick = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setCountryFilter('All (DRC & Congo-Brazzaville)');
    setServiceFilter('All 6 Lyon Partner Schools');
    setStatusFilter('All');
    setPeriodFilter('30d');
    setIntakeFilter('All');
    setShowAdvancedFilters(false);
    onNotify(isEn ? 'All filters reset to defaults.' : 'Tous les filtres ont été réinitialisés.');
  };

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto w-full px-1">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[28px] font-extrabold tracking-tight text-[#092342]">
              {isEn ? 'Received Applications' : 'Demandes reçues'}
            </h1>
            <span className="rounded-full bg-[#e6f0fa] px-3 py-1 text-xs font-extrabold text-[#092342]">
              {totalCount} Total
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500 max-w-2xl">
            {isEn
              ? 'Centralize, qualify, and process university applications submitted via the public LIEC website.'
              : 'Centralisez, qualifiez et traitez les candidatures universitaires soumises via le site public LIEC.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setShowAdvancedFilters(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-[#092342] shadow-sm hover:bg-slate-50 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            <span>{isEn ? 'Advanced Filters' : 'Filtres Avancés'}</span>
            {activeFiltersCount > 0 && (
              <span className="h-5 w-5 rounded-full bg-[#6ee7b7] text-[#064e3b] flex items-center justify-center text-[10px] font-extrabold">
                {activeFiltersCount}
              </span>
            )}
          </button>

          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-[#092342] shadow-sm hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={onOpenNewDemande}
            className="inline-flex items-center gap-2 rounded-xl bg-[#f4be37] hover:bg-[#e5ae28] px-5 py-2.5 text-xs font-extrabold text-[#092342] shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Application</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-card flex items-center justify-between">
          <div>
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
              NEW IN 24H
            </span>
            <div className="mt-1 text-2xl font-extrabold text-[#092342]">{newCount}</div>
          </div>
          <span className="h-11 w-11 rounded-xl bg-[#d8f6ea] text-[#0c685a] flex items-center justify-center">
            <Inbox className="w-5 h-5" />
          </span>
        </div>

        <div className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-card flex items-center justify-between">
          <div>
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
              TO QUALIFY
            </span>
            <div className="mt-1 text-2xl font-extrabold text-[#784e06]">{toQualifyCount}</div>
          </div>
          <span className="h-11 w-11 rounded-xl bg-[#fef3c7] text-[#b45309] flex items-center justify-center">
            <Hourglass className="w-5 h-5" />
          </span>
        </div>

        <div className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-card flex items-center justify-between">
          <div>
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
              ELIGIBILITY RATE
            </span>
            <div className="mt-1 text-2xl font-extrabold text-[#0c685a]">{eligibilityRate}</div>
          </div>
          <span className="h-11 w-11 rounded-xl bg-[#eefaf6] text-[#0c685a] flex items-center justify-center">
            <TrendingUp className="w-6 h-6" />
          </span>
        </div>

        <div className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-card flex items-center justify-between">
          <div>
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
              AVG RESPONSE TIME
            </span>
            <div className="mt-1 text-2xl font-extrabold text-[#092342]">{avgResponseTime}</div>
          </div>
          <span className="h-11 w-11 rounded-xl bg-[#e6effa] text-[#092342] flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </span>
        </div>
      </div>

      {/* Filter Bar & Status Pills */}
      <div className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-card space-y-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[230px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isEn ? 'Search by name, email, phone number...' : 'Rechercher par nom, email, téléphone...'}
              className="w-full rounded-xl bg-[#f1f6fb] pl-10 pr-4 py-2.5 text-xs font-medium text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0c685a]/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-xl bg-[#f1f6fb] px-3 py-2 text-xs text-slate-600">
              <Globe className="w-3.5 h-3.5 text-[#0c685a]" />
              <span>Country:</span>
              <select
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                className="bg-transparent font-extrabold text-[#092342] focus:outline-none cursor-pointer"
              >
                <option value="All (DRC & Congo-Brazzaville)">
                  All (DRC &amp; Congo-Brazzaville)
                </option>
                <option value="DRC">🇨🇩 DRC (Kinshasa / Lubumbashi / Goma)</option>
                <option value="Congo">🇨🇬 Congo-Brazzaville (Brazzaville / Pointe-Noire)</option>
              </select>
            </div>

            <div className="inline-flex items-center gap-2 rounded-xl bg-[#f1f6fb] px-3 py-2 text-xs text-slate-600">
              <Share2 className="w-3.5 h-3.5 text-[#0c685a]" />
              <span>Lyon School:</span>
              <select
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                className="bg-transparent font-extrabold text-[#092342] focus:outline-none cursor-pointer"
              >
                <option value="All 6 Lyon Partner Schools">All 6 Lyon Partner Schools</option>
                <option value="ISCOM">1. ISCOM Lyon</option>
                <option value="MyDigitalSchool">2. MyDigitalSchool Lyon</option>
                <option value="Tunon">3. École Internationale Tunon Lyon</option>
                <option value="IHECF">4. IHECF Lyon</option>
                <option value="Ipac">5. Ipac Bachelor Factory Lyon</option>
                <option value="MBway">6. MBway Lyon</option>
                  <option value="ESMES">7. ESMES Business School</option>
                <option value="ESMES">7. ESMES Business School</option>
              </select>
            </div>

            <div className="inline-flex items-center gap-2 rounded-xl bg-[#f1f6fb] px-3 py-2 text-xs text-slate-600">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <span>Period:</span>
              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value as any)}
                className="bg-transparent font-extrabold text-[#092342] focus:outline-none cursor-pointer"
              >
                <option value="7d">{isEn ? 'Last 7 Days' : '7 derniers jours'}</option>
                <option value="30d">{isEn ? 'Last 30 Days' : '30 derniers jours'}</option>
                <option value="90d">{isEn ? 'Last 90 Days' : '90 derniers jours'}</option>
                <option value="month">{isEn ? 'Current Month' : 'Mois en cours'}</option>
                <option value="prev_month">{isEn ? 'Previous Month' : 'Mois précédent'}</option>
                <option value="year">{isEn ? 'Current Year' : 'Année en cours'}</option>
                <option value="all">{isEn ? 'All Time' : 'Toutes les périodes'}</option>
              </select>
            </div>

            <button
              onClick={handleRefreshClick}
              disabled={isRefreshing}
              title={isEn ? 'Refresh data' : 'Actualiser les données'}
              className="h-9 w-9 rounded-xl bg-[#f1f6fb] hover:bg-slate-200/70 text-slate-600 flex items-center justify-center transition cursor-pointer disabled:opacity-50"
            >
              <RotateCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#0c685a]' : ''}`} />
            </button>
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {[
            { label: 'All', count: statusCounts['All'], dot: '' },
            {
              label: 'New',
              count: statusCounts['New'],
              dot: 'bg-[#0c685a]',
            },
            { label: 'To Contact', count: statusCounts['To Contact'], dot: 'bg-[#f59e0b]' },
            { label: 'In Progress', count: statusCounts['In Progress'], dot: 'bg-[#092342]' },
            { label: 'Awaiting Info', count: statusCounts['Awaiting Info'], dot: 'bg-red-600' },
            { label: 'Qualified', count: statusCounts['Qualified'], dot: 'bg-[#2dd4bf]' },
            { label: 'Converted', count: statusCounts['Converted'], dot: 'bg-[#0c685a]' },
            { label: 'Closed', count: statusCounts['Closed'], dot: '' },
          ].map((pill) => {
            const active = statusFilter === pill.label;
            return (
              <button
                key={pill.label}
                onClick={() => setStatusFilter(pill.label)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                  active
                    ? 'bg-[#092342] text-white shadow-sm'
                    : 'bg-[#f1f6fb] text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                {pill.dot && <span className={`h-2 w-2 rounded-full ${pill.dot}`} />}
                <span>{pill.label}</span>
                {pill.count !== null && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10.5px] font-extrabold ${
                      active ? 'bg-white/20 text-white' : 'text-[#0c685a]'
                    }`}
                  >
                    {pill.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Master-Detail Split Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Master Table (7 cols on XL) */}
        <div className={`${isDrawerOpen && selectedDemande ? "xl:col-span-7" : "xl:col-span-12"} rounded-2xl border border-[#e6eef6] bg-white shadow-card overflow-hidden transition-all duration-200`}>
          {/* Selection Action Bar */}
          <div className="px-4 py-3 bg-[#f3f8fd] border-b border-[#e6eef6] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={allCurrentPageChecked}
                ref={(input) => {
                  if (input) {
                    input.indeterminate = !allCurrentPageChecked && someCurrentPageChecked;
                  }
                }}
                onChange={toggleSelectAllCurrentPage}
                className="h-4 w-4 rounded border-slate-300 text-[#092342] focus:ring-[#092342] cursor-pointer"
              />
              <span className="font-extrabold text-[#092342]">
                {checkedRefs.length} selected
              </span>
              <span className="text-slate-500">of {totalCount} leads</span>
              {!isDrawerOpen && activeDemande && (
                <button
                  type="button"
                  onClick={() => setIsDrawerOpen(true)}
                  title={isEn ? "Open detail inspector window" : "Ouvrir la fenêtre d’inspection"}
                  className="ml-2 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer shadow-2xs"
                >
                  <Eye className="w-3.5 h-3.5 text-slate-500" />
                  <span>{isEn ? "Open Inspector" : "Ouvrir l’inspecteur"}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={checkedRefs.length === 0 || isAssigningAdvisor}
                onClick={() => setShowAssignAdvisorModal(true)}
                title={
                  checkedRefs.length === 0
                    ? (isEn ? 'Select at least one prospect to assign advisor' : 'Sélectionnez au moins un prospect')
                    : (isEn ? 'Assign advisor to selected prospects' : 'Attribuer un conseiller aux prospects sélectionnés')
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                  checkedRefs.length > 0
                    ? 'border-slate-200 bg-white text-[#092342] hover:bg-slate-50 shadow-2xs cursor-pointer'
                    : 'border-slate-200/60 bg-slate-50 text-slate-400 opacity-50 cursor-not-allowed'
                }`}
              >
                {isAssigningAdvisor ? (
                  <RotateCw className="w-3.5 h-3.5 animate-spin text-[#0c685a]" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5 text-slate-500" />
                )}
                <span>+ Assign Advisor</span>
              </button>

              <button
                type="button"
                disabled={checkedRefs.length === 0 || isAssigningAdvisor}
                onClick={handleAssignToMyself}
                title={
                  checkedRefs.length === 0
                    ? (isEn ? 'Select at least one prospect to auto-assign' : 'Sélectionnez au moins un prospect')
                    : (isEn ? 'Directly assign selected prospects to yourself' : 'M’attribuer directement les dossiers sélectionnés')
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                  checkedRefs.length > 0
                    ? 'border-indigo-200 bg-indigo-50/80 text-indigo-900 hover:bg-indigo-100 shadow-2xs cursor-pointer'
                    : 'border-slate-200/60 bg-slate-50 text-slate-400 opacity-50 cursor-not-allowed'
                }`}
              >
                {isAssigningAdvisor ? (
                  <RotateCw className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                ) : (
                  <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
                )}
                <span>{isEn ? '⚡ Assign to Me' : '⚡ M’attribuer'}</span>
              </button>

              <button
                type="button"
                disabled={checkedRefs.length === 0 || isOverridingStatus}
                onClick={() => {
                  if (!canOverride) {
                    onNotify(
                      isEn
                        ? 'Manual status override requires Platform Administrator privileges.'
                        : 'La dérogation de statut requiert les privilèges Administrateur.'
                    );
                    return;
                  }
                  setShowManualStatusOverrideModal(true);
                }}
                title={
                  checkedRefs.length === 0
                    ? (isEn ? 'Select at least one prospect to change status' : 'Sélectionnez au moins un prospect')
                    : !canOverride
                    ? (isEn ? 'Requires Platform Administrator privileges' : 'Réservé aux Administrateurs')
                    : (isEn ? 'Perform manual status override' : 'Effectuer une dérogation de statut')
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                  checkedRefs.length > 0
                    ? 'border-slate-200 bg-white text-[#092342] hover:bg-slate-50 shadow-2xs cursor-pointer'
                    : 'border-slate-200/60 bg-slate-50 text-slate-400 opacity-50 cursor-not-allowed'
                }`}
              >
                {isOverridingStatus ? (
                  <RotateCw className="w-3.5 h-3.5 animate-spin text-amber-600" />
                ) : (
                  <Tag className="w-3.5 h-3.5 text-slate-500" />
                )}
                <span>Change Status</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const targets = checkedRefs.length > 0 ? checkedRefs : (selectedDemande ? [selectedDemande.ref] : []);
                  if (targets.length === 0) return;
                  onArchiveDemande(targets);
                  setCheckedRefs([]);
                }}
                title={isEn ? "Archive application" : "Archiver la demande"}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5 text-slate-500" />
                <span>{isEn ? 'Archive' : 'Archiver'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const targets = checkedRefs.length > 0 ? checkedRefs : (selectedDemande ? [selectedDemande.ref] : []);
                  if (targets.length === 0) return;
                  const confirmMsg = isEn
                    ? `Are you sure you want to permanently delete ${targets.length === 1 ? targets[0] : `${targets.length} applications`} from the database? This action cannot be undone.`
                    : `Êtes-vous sûr de vouloir supprimer définitivement ${targets.length === 1 ? targets[0] : `${targets.length} demandes`} de la base de données ? Cette action est irréversible.`;
                  if (window.confirm(confirmMsg)) {
                    onDeleteDemande(targets);
                    setCheckedRefs([]);
                  }
                }}
                title={isEn ? "Permanently delete from database" : "Supprimer définitivement de la base"}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-red-600 hover:bg-red-50 hover:border-red-300 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 text-red-600" />
                <span>{isEn ? 'Delete' : 'Supprimer'}</span>
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 bg-white">
                  <th className="py-3.5 pl-4 pr-2 w-8" />
                  <th className="py-3.5 px-2.5">REFERENCE</th>
                  <th className="py-3.5 px-2.5">CANDIDATE &amp; CONTACT</th>
                  <th className="py-3.5 px-2.5">COUNTRY</th>
                  <th className="py-3.5 px-2.5">
                    LEVEL /
                    <br />
                    SERVICE
                  </th>
                  <th className="py-3.5 px-3">STATUS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {currentPageList.map((dem, i) => {
                  if (!dem) return null;
                  const isSelected = selectedDemande?.ref === dem.ref;
                  const isChecked = checkedRefs.includes(dem.ref);

                  const avatarColors = [
                    'bg-[#d8e6f8] text-[#092342]',
                    'bg-[#b9f5e1] text-[#065f46]',
                    'bg-[#dce9f9] text-[#092342]',
                    'bg-[#fde6b8] text-[#784e06]',
                    'bg-[#dce8f6] text-[#092342]',
                    'bg-[#bbf7d0] text-[#065f46]',
                    'bg-[#dbeafe] text-[#1e3a8a]',
                  ];

                  const refParts = String(dem.ref || '')
                    .replace(/-[A-Z]$/, '')
                    .split('-');

                  return (
                    <tr
                      key={dem.ref || `demande-${i}`}
                      onClick={() => {
                        setIsDrawerOpen(true);
                        onSelectRef(dem.ref);
                      }}
                      className={`cursor-pointer transition ${
                        isSelected ? 'bg-[#f1f7fd]' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td
                        className="py-4 pl-4 pr-2"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCheckbox(dem.ref);
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          className="h-4 w-4 rounded border-slate-300 text-[#092342] focus:ring-[#092342] cursor-pointer"
                        />
                      </td>
                      <td className="py-4 px-2.5 font-extrabold text-[#092342] text-[11px] leading-tight">
                        {refParts.map((p: string, idx: number) => (
                          <span key={idx} className="block">
                            {idx < 2 ? `${p}-` : p}
                          </span>
                        ))}
                      </td>
                      <td className="py-4 px-2.5">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`h-9 w-9 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${
                              avatarColors[i % avatarColors.length]
                            }`}
                          >
                            {dem.initials || '??'}
                          </span>
                          <div className="min-w-0">
                            <div className="font-extrabold text-[#092342] truncate">
                              {dem.full_name || 'Sans nom'}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">{dem.email || '-'}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-extrabold text-slate-500">
                            {dem.country_code || 'CD'}
                          </span>
                          <span className="text-[11.5px] text-slate-600 leading-tight">
                            {dem.city || '-'}
                          </span>
                        </div>
                      </td>
                      <td className="py-4 px-2.5">
                        <div className="font-extrabold text-[#092342] leading-tight">
                          {dem.program || '-'}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-bold text-[#0c685a]">
                            {dem.service_pole || '-'}
                          </span>
                          {dem.application_year && (
                            <span className="font-mono text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-teal-50 text-[#0c685a] border border-teal-200">
                              {dem.application_year}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-3">
                        <div className="flex flex-col items-start gap-1">
                          {getStatusBadge(dem.status)}
                          {dem.is_manual_override && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-100 text-amber-800 text-[9.5px] font-extrabold px-1.5 py-0.5 border border-amber-200">
                              <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                              <span>{isEn ? 'Override' : 'Dérogation'}</span>
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {filteredList.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400 text-xs">
                      {isEn ? 'No applications match your filter criteria' : 'Aucune demande ne correspond à vos critères'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Table Footer Pagination */}
          <div className="px-4 py-3.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>
              {isEn ? (
                <>
                  Showing <strong className="text-[#092342]">{filteredList.length === 0 ? 0 : (page - 1) * 7 + 1}–{Math.min(page * 7, filteredList.length)}</strong> of{' '}
                  <strong className="text-[#092342]">{filteredList.length}</strong> applications
                </>
              ) : (
                <>
                  Affichage de <strong className="text-[#092342]">{filteredList.length === 0 ? 0 : (page - 1) * 7 + 1}–{Math.min(page * 7, filteredList.length)}</strong> sur{' '}
                  <strong className="text-[#092342]">{filteredList.length}</strong> candidatures
                </>
              )}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                aria-label={isEn ? 'Previous page' : 'Page précédente'}
                className="h-7 w-7 rounded-lg border border-slate-200 flex items-center justify-center text-slate-400 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              {Array.from({ length: Math.max(1, Math.ceil(filteredList.length / 7)) }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  onClick={() => setPage(p)}
                  className={`h-7 w-7 rounded-lg text-xs font-bold transition cursor-pointer ${
                    page === p
                      ? 'bg-[#092342] text-white shadow-xs'
                      : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {p}
                </button>
              ))}
              <button
                onClick={() => setPage((p) => Math.min(Math.max(1, Math.ceil(filteredList.length / 7)), p + 1))}
                disabled={page >= Math.max(1, Math.ceil(filteredList.length / 7))}
                aria-label={isEn ? 'Next page' : 'Page suivante'}
                className="h-7 w-7 rounded-lg border border-slate-200 flex items-center justify-center text-slate-400 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Right Detail Inspector Drawer (5 cols on XL) */}
        {selectedDemande ? (
          <div className="xl:col-span-5 rounded-2xl border border-[#e6eef6] bg-white p-5 shadow-card space-y-5">
            {/* Top Drawer Header */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="rounded-xl bg-[#6ee7b7] px-3 py-1 text-[11px] font-extrabold text-[#064e3b] leading-tight">
                  {selectedDemande.status === 'New' || selectedDemande.status === 'Nouvelle' || selectedDemande.status === 'Nouveau'
                    ? 'New Application'
                    : selectedDemande.status || 'Active'}
                </span>
                <span className="text-xs font-extrabold text-[#092342]">
                  {String(selectedDemande.ref || '').replace(/-[A-Z]$/, '')}
                </span>
              </div>
              <div className="flex items-center gap-1 text-slate-400">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedDemande) {
                      setShowFullStudentRecordModal(true);
                    }
                  }}
                  title={isEn ? 'Fully open student record / full form' : 'Ouvrir le dossier étudiant complet / formulaire'}
                  className="p-1.5 rounded-lg hover:bg-slate-100 hover:text-[#092342] text-slate-500 transition cursor-pointer"
                >
                  <ExternalLink className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsDrawerOpen(false);
                    onSelectRef('');
                  }}
                  title={isEn ? 'Close window' : 'Fermer la fenêtre'}
                  className="p-1.5 rounded-lg hover:bg-slate-100 hover:text-red-600 text-slate-500 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Manual Status Override Banner (if active) */}
            {selectedDemande.is_manual_override && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 space-y-2 text-xs text-amber-900">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold flex items-center gap-1.5 text-amber-800">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    {isEn ? 'Manual Status Override Active' : 'Dérogation Manuelle Active'}
                  </span>
                  {canOverride && (
                    <button
                      type="button"
                      disabled={isResumingWorkflow}
                      onClick={() => handleReleaseOverride(selectedDemande.ref)}
                      className="text-[11px] font-bold text-amber-800 hover:text-amber-950 underline cursor-pointer disabled:opacity-50"
                    >
                      {isResumingWorkflow
                        ? (isEn ? 'Resuming...' : 'Reprise...')
                        : (isEn ? 'Resume Automated Workflow' : 'Reprendre le workflow')}
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-amber-800 leading-relaxed">
                  <strong>{isEn ? 'Override Reason:' : 'Motif :'}</strong> {selectedDemande.override_reason || '-'}
                </p>
                {selectedDemande.override_by && (
                  <p className="text-[10px] text-amber-700">
                    {isEn ? 'Applied by' : 'Par'} {selectedDemande.override_by} {selectedDemande.override_at ? `(${new Date(selectedDemande.override_at).toLocaleDateString()})` : ''}
                  </p>
                )}
              </div>
            )}

            {/* Candidate Identity Card */}
            <div className="rounded-2xl bg-[#f3f7fc] p-4 flex items-center gap-4">
              <div className="h-14 w-14 rounded-2xl bg-[#092342] text-white flex items-center justify-center text-lg font-extrabold shrink-0">
                {selectedDemande.initials || '??'}
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold text-[#092342] truncate">
                  {selectedDemande.full_name || 'Sans nom'}
                </h2>
                <div className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-[#0c685a]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Qualified Candidate ({selectedDemande.country_name || selectedDemande.country_code || 'RDC'})</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{selectedDemande.submitted_at || 'Récemment'}</p>
              </div>
            </div>

            {/* Verified Contact Info */}
            <div className="space-y-2.5">
              <h3 className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                VERIFIED CONTACT DETAILS
              </h3>

              <div className="rounded-xl bg-[#f4f8fc] p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-8 w-8 rounded-lg bg-white text-[#0c685a] flex items-center justify-center shadow-sm shrink-0">
                    <MessageSquare className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[#092342]">
                      {selectedDemande.phone || '-'}
                    </div>
                    <div className="text-[10.5px] font-semibold text-[#0c685a]">
                      Active Verified WhatsApp
                    </div>
                  </div>
                </div>
                <button
                  onClick={() =>
                    onNotify(`Opening WhatsApp chat with ${selectedDemande.full_name || 'candidate'}...`)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0c6358] hover:bg-[#094e45] px-3 py-1.5 text-[11px] font-bold text-white shrink-0 transition"
                >
                  <span>Contact</span>
                  <Send className="w-3 h-3" />
                </button>
              </div>

              <div className="rounded-xl bg-[#f4f8fc] p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-8 w-8 rounded-lg bg-white text-[#092342] flex items-center justify-center shadow-sm shrink-0">
                    <Mail className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[#092342] truncate">
                      {selectedDemande.email || '-'}
                    </div>
                    <div className="text-[10.5px] text-slate-400">{selectedDemande.city || '-'}</div>
                  </div>
                </div>
                <button
                  onClick={() => {
                    if (selectedDemande.email && typeof navigator !== 'undefined' && navigator.clipboard) {
                      navigator.clipboard.writeText(selectedDemande.email).catch(() => {});
                      onNotify('Email address copied to clipboard.');
                    }
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-white hover:text-slate-700"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Assigned Advisor Section */}
            <div className="space-y-2">
              <h3 className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                {isEn ? 'ASSIGNED ADVISOR' : 'CONSEILLER ATTRIBUÉ'}
              </h3>
              <div className="rounded-xl bg-[#f4f8fc] p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-[#092342] text-white flex items-center justify-center font-bold text-xs shrink-0">
                    {selectedDemande.adviser
                      ? selectedDemande.adviser.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase()
                      : 'BM'}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[#092342] truncate">
                      {selectedDemande.adviser || 'Barthelemy MAPWABA NTORO'}
                    </div>
                    <div className="text-[10.5px] text-slate-500 truncate">
                      {selectedDemande.adviser_email || 'bmapwabantoro@liecconsulting.com'}
                    </div>
                  </div>
                </div>
                {selectedDemande.adviser_assigned_at && (
                  <span className="text-[10px] text-slate-400 font-medium shrink-0">
                    {new Date(selectedDemande.adviser_assigned_at).toLocaleDateString()}
                  </span>
                )}
              </div>
            </div>

            {/* Study Project & Financing */}
            <div className="space-y-2.5">
              <h3 className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                STUDY PROJECT &amp; FINANCING
              </h3>

              <div className="rounded-2xl bg-[#f3f7fc] p-4 space-y-2.5 text-xs">
                <div className="grid grid-cols-12 gap-2">
                  <span className="col-span-4 text-slate-400 font-medium">Desired Program</span>
                  <span className="col-span-8 font-extrabold text-[#092342]">
                    {selectedDemande.program || '-'}
                  </span>
                </div>
                <div className="grid grid-cols-12 gap-2">
                  <span className="col-span-4 text-slate-400 font-medium">{isEn ? 'Gender' : 'Sexe'}</span>
                  <span className="col-span-8 font-semibold text-[#092342]">{selectedDemande.sexe === 'Female' || selectedDemande.sexe === 'Féminin' ? (isEn ? 'Female' : 'Féminin') : (isEn ? 'Male' : 'Masculin')}</span>
                </div>
                <div className="grid grid-cols-12 gap-2">
                  <span className="col-span-4 text-slate-400 font-medium">Application Year</span>
                  <span className="col-span-8 font-extrabold text-[#0c685a]">
                    {selectedDemande.application_year || selectedDemande.expected_start || '—'}
                  </span>
                </div>
                <div className="grid grid-cols-12 gap-2">
                  <span className="col-span-4 text-slate-400 font-medium">Target Cities</span>
                  <span className="col-span-8 font-semibold text-slate-700">
                    {selectedDemande.target_cities || 'Lyon (Exclusivement)'}
                  </span>
                </div>
                <div className="grid grid-cols-12 gap-2">
                  <span className="col-span-4 text-slate-400 font-medium">Current Level</span>
                  <span className="col-span-8 font-semibold text-slate-700">
                    {isEn && selectedDemande.current_level === 'Candidat en ligne'
                      ? 'Online Applicant'
                      : selectedDemande.current_level || '-'}
                  </span>
                </div>

                <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-600">
                    Guaranteed
                    <br />
                    Annual Budget
                  </span>
                  <span className="text-sm font-extrabold text-[#0c685a]">
                    {selectedDemande.budget_range || '-'}
                  </span>
                </div>
              </div>
            </div>

            {/* Parent & Academic Background (Linked Records) */}
            {(selectedDemande.parent_full_name || selectedDemande.graduation_year || selectedDemande.current_activity) && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0c685a]">
                    PARENT LINK &amp; ACADEMIC BACKGROUND
                  </h3>
                  <span className="text-[10px] font-extrabold text-[#0c685a] bg-[#eefaf6] px-2 py-0.5 rounded-md border border-[#ccece2]">
                    Linked
                  </span>
                </div>

                <div className="rounded-2xl bg-[#f3f7fc] p-4 space-y-2 text-xs">
                  {selectedDemande.parent_full_name && (
                    <div className="grid grid-cols-12 gap-2">
                      <span className="col-span-5 text-slate-400 font-medium">Parent Full Name</span>
                      <span className="col-span-7 font-extrabold text-[#092342]">
                        {selectedDemande.parent_full_name}
                      </span>
                    </div>
                  )}
                  {selectedDemande.parent_phone && (
                    <div className="grid grid-cols-12 gap-2">
                      <span className="col-span-5 text-slate-400 font-medium">Parent Phone</span>
                      <span className="col-span-7 font-semibold text-slate-700">
                        {selectedDemande.parent_phone}
                      </span>
                    </div>
                  )}
                  {selectedDemande.graduation_year && (
                    <div className="grid grid-cols-12 gap-2">
                      <span className="col-span-5 text-slate-400 font-medium">Graduation Year</span>
                      <span className="col-span-7 font-bold text-[#092342]">
                        {selectedDemande.graduation_year}
                      </span>
                    </div>
                  )}
                  {selectedDemande.current_activity && (
                    <div className="grid grid-cols-12 gap-2">
                      <span className="col-span-5 text-slate-400 font-medium">Current Activity</span>
                      <span className="col-span-7 font-semibold text-slate-700">
                        {selectedDemande.current_activity}
                      </span>
                    </div>
                  )}
                  {selectedDemande.final_year_university && (
                    <div className="grid grid-cols-12 gap-2">
                      <span className="col-span-5 text-slate-400 font-medium">Final Year Univ.</span>
                      <span className="col-span-7 font-semibold text-slate-700">
                        {selectedDemande.final_year_university}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Internal Audit Log & Notes */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                  INTERNAL AUDIT LOG &amp; NOTES
                </h3>
                <span className="text-[11px] font-extrabold text-[#092342]">
                  {selectedNotes.length} notes
                </span>
              </div>

              <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                {selectedNotes.map((note, idx) => (
                  <div key={note.id || `note-${idx}`} className="rounded-xl bg-[#f3f7fc] p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-[#092342] text-[11px]">
                        {note.author || 'Conseiller'}
                      </span>
                      <span className="text-[10px] text-slate-400">{note.timestamp_label || 'Aujourd’hui'}</span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] text-slate-600 leading-relaxed">
                      {note.content}
                    </p>
                  </div>
                ))}

                {selectedNotes.length === 0 && (
                  <div className="rounded-xl bg-[#f3f7fc] p-3 text-center text-slate-400 text-xs">
                    {isEn ? 'No notes for this application' : 'Aucune note pour cette demande'}
                  </div>
                )}
              </div>

              <form onSubmit={handleSendNote} className="relative">
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={isEn ? 'Add internal follow-up note...' : 'Ajouter une note de suivi interne...'}
                  className="w-full rounded-xl bg-[#f1f6fb] pl-3.5 pr-10 py-2.5 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#092342]/20"
                />
                <button
                  type="submit"
                  disabled={submittingNote}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#092342] hover:text-[#0c685a]"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>

            {/* Bottom CTAs: 3-Condition Qualification & Candidate Conversion */}
            <div className="space-y-2.5 pt-1">
              {(() => {
                const isConverted =
                  selectedDemande.status === 'Convertie' ||
                  selectedDemande.status === 'Converted' ||
                  Boolean(selectedDemande.converted_candidate_ref);
                const convertedRef = selectedDemande.converted_candidate_ref || selectedDemande.candidat_ref;

                const isEligible = selectedDemande.eligibility_status === 'Eligible';
                const isRegistrationDone = Boolean(selectedDemande.registration_completed);
                const isFirstInstalmentPaid = Boolean(selectedDemande.first_instalment_paid);
                const isReadyToConvert = isEligible && isRegistrationDone && isFirstInstalmentPaid;

                if (isConverted) {
                  return (
                    <div className="rounded-xl border border-emerald-300 bg-emerald-50/90 p-3 space-y-2 shadow-xs">
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                        <span>{isEn ? 'Already Qualified & Converted' : 'Déjà qualifiée et convertie'}</span>
                      </div>
                      <p className="text-[11px] text-emerald-700">
                        {isEn ? 'Candidate Reference:' : 'Dossier Candidat :'} <span className="font-mono font-bold">{convertedRef || '#CAN-REGISTERED'}</span>
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenStudentDossier) {
                            onOpenStudentDossier(selectedDemande);
                          } else if (onNotify) {
                            onNotify(isEn ? `Opening candidate ${convertedRef}...` : `Ouverture du candidat ${convertedRef}...`);
                          }
                        }}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 py-2 px-3 text-xs font-bold text-white shadow-sm transition cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Open Candidate Profile' : 'Ouvrir le dossier candidat'}</span>
                      </button>
                    </div>
                  );
                }

                return (
                  <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5 shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold text-[#092342] uppercase tracking-wider flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#0c685a]" />
                        {isEn ? 'Qualification Readiness' : 'Conditions de Qualification'}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                          isReadyToConvert
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : 'bg-amber-100 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {isReadyToConvert
                          ? (isEn ? 'Ready to Convert' : 'Prêt à convertir')
                          : `${[isEligible, isRegistrationDone, isFirstInstalmentPaid].filter(Boolean).length}/3 Met`}
                      </span>
                    </div>

                    {/* 3 Conditions Checklist */}
                    <div className="space-y-1.5 text-xs">
                      {/* Condition 1: Eligibility */}
                      <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100">
                        <div className="flex items-center gap-2">
                          {isEligible ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                          )}
                          <span className="text-[11px] font-medium text-slate-700">
                            {isEn ? '1. Admission Eligibility' : '1. Éligibilité Admission'}
                          </span>
                        </div>
                        {isEligible ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                              {isEn ? 'Eligible' : 'Éligible'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEligibilityChoice('Eligible');
                                setEligibilityNotes(selectedDemande.eligibility_notes || '');
                                setShowEligibilityModal(true);
                              }}
                              className="text-[10px] text-slate-400 hover:text-slate-600 underline cursor-pointer"
                            >
                              {isEn ? 'Review' : 'Revoir'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEligibilityChoice('Eligible');
                              setEligibilityNotes('');
                              setShowEligibilityModal(true);
                            }}
                            className="text-[10px] font-bold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                          >
                            {isEn ? 'Review & Validate' : 'Évaluer & Valider'}
                          </button>
                        )}
                      </div>

                      {/* Condition 2: Registration */}
                      <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100">
                        <div className="flex items-center gap-2">
                          {isRegistrationDone ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                          )}
                          <span className="text-[11px] font-medium text-slate-700">
                            {isEn ? '2. Administrative Registration' : '2. Inscription Administrative'}
                          </span>
                        </div>
                        {isRegistrationDone ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                              {isEn ? 'Completed' : 'Complétée'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setRegistrationAttestation(true);
                                setRegistrationNotes(selectedDemande.registration_notes || 'Dossier administratif complet et vérifié');
                                setShowRegistrationModal(true);
                              }}
                              className="text-[10px] text-slate-400 hover:text-slate-600 underline cursor-pointer"
                            >
                              {isEn ? 'Review' : 'Revoir'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setRegistrationAttestation(false);
                              setRegistrationNotes('Dossier administratif complet et vérifié');
                              setShowRegistrationModal(true);
                            }}
                            className="text-[10px] font-bold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                          >
                            {isEn ? 'Review Checklist' : 'Vérifier Dossier'}
                          </button>
                        )}
                      </div>

                      {/* Condition 3: First Instalment */}
                      <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100">
                        <div className="flex items-center gap-2">
                          {isFirstInstalmentPaid ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                          )}
                          <span className="text-[11px] font-medium text-slate-700">
                            {isEn ? '3. 1st Instalment Payment' : '3. 1er Versement Encaissé'}
                          </span>
                        </div>
                        {isFirstInstalmentPaid ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                              {selectedDemande.rawbank_slip_number ? `Rawbank #${selectedDemande.rawbank_slip_number}` : (isEn ? 'Verified' : 'Vérifié')}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setRawbankSlipNumber(selectedDemande.rawbank_slip_number || '');
                                setRawbankOperationCode(selectedDemande.rawbank_operation_code || '');
                                setPaymentAmount(selectedDemande.first_instalment_amount || 1800);
                                setPaymentNotes(selectedDemande.first_instalment_notes || '');
                                setPaymentError(null);
                                setShowPaymentModal(true);
                              }}
                              className="text-[10px] text-slate-400 hover:text-slate-600 underline cursor-pointer"
                            >
                              {isEn ? 'Details' : 'Détails'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setRawbankSlipNumber(selectedDemande.rawbank_slip_number || '');
                              setRawbankOperationCode(selectedDemande.rawbank_operation_code || '');
                              setPaymentAmount(selectedDemande.first_instalment_amount || 1800);
                              setPaymentNotes('');
                              setPaymentError(null);
                              setShowPaymentModal(true);
                            }}
                            className="text-[10px] font-bold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                          >
                            {isEn ? 'Verify Payment' : 'Valider Versement'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Action button */}
                    <button
                      onClick={() => {
                        if (!isReadyToConvert) {
                          const missing = [];
                          if (!isEligible) missing.push(isEn ? 'Admission eligibility' : 'Éligibilité admission');
                          if (!isRegistrationDone) missing.push(isEn ? 'Registration completion' : 'Inscription administrative');
                          if (!isFirstInstalmentPaid) missing.push(isEn ? '1st instalment payment' : 'Paiement 1er versement');
                          onNotify(
                            isEn
                              ? `Cannot convert: Missing mandatory conditions: ${missing.join(', ')}.`
                              : `Conversion impossible : Conditions manquantes : ${missing.join(', ')}.`
                          );
                          return;
                        }
                        setShowConvertConfirmModal(true);
                      }}
                      disabled={converting}
                      className={`w-full inline-flex items-center justify-center gap-2 rounded-xl py-3 px-4 text-xs font-extrabold shadow-sm transition cursor-pointer ${
                        isReadyToConvert
                          ? 'bg-[#f4be37] hover:bg-[#e5ae28] text-[#092342]'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-500 border border-slate-200'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>
                        {converting
                          ? isEn
                            ? 'Qualifying and converting...'
                            : 'Qualification en cours...'
                          : isReadyToConvert
                          ? isEn
                            ? 'Qualify and Convert to Candidate'
                            : 'Qualifier et Convertir en Candidat'
                          : isEn
                          ? 'Requirements Incomplete — Cannot Convert'
                          : 'Conditions incomplètes — Conversion bloquée'}
                      </span>
                    </button>
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() =>
                    onNotify(
                      `Orientation meeting scheduled with ${selectedDemande.full_name || 'candidate'}.`
                    )
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#f1f6fb] hover:bg-slate-200/70 py-2.5 px-3 text-xs font-bold text-[#092342] transition"
                >
                  <Calendar className="w-3.5 h-3.5 text-[#0c685a]" />
                  <span>Schedule Meeting</span>
                </button>
                <button
                  type="button"
                  onClick={() => onArchiveDemande(selectedDemande.ref)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#f1f6fb] hover:bg-slate-200/70 py-2.5 px-3 text-xs font-bold text-[#092342] transition cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5 text-slate-500" />
                  <span>{isEn ? 'Archive' : 'Archiver'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const confirmMsg = isEn
                      ? `Are you sure you want to permanently delete application ${selectedDemande.ref} (${selectedDemande.full_name || 'applicant'}) from the database? This action cannot be undone.`
                      : `Êtes-vous sûr de vouloir supprimer définitivement la demande ${selectedDemande.ref} (${selectedDemande.full_name || 'candidat'}) de la base de données ? Cette action est irréversible.`;
                    if (window.confirm(confirmMsg)) {
                      onDeleteDemande(selectedDemande.ref);
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-50 hover:bg-red-100 py-2.5 px-3 text-xs font-bold text-red-600 border border-red-200 transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-red-600" />
                  <span>{isEn ? 'Delete Permanently' : 'Supprimer'}</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Modal: Assign Advisor */}
      <AssignAdvisorModal
        isOpen={showAssignAdvisorModal}
        onClose={() => setShowAssignAdvisorModal(false)}
        selectedRefs={checkedRefs}
        selectedDemandes={safeDemandes}
        staffList={staffList}
        currentUser={currentUser}
        onConfirm={handleConfirmAssignAdvisor}
        isEn={isEn}
      />

      {/* Modal: Manual Status Override */}
      <ManualStatusOverrideModal
        isOpen={showManualStatusOverrideModal}
        onClose={() => setShowManualStatusOverrideModal(false)}
        selectedRefs={checkedRefs}
        selectedDemandes={safeDemandes}
        onConfirm={handleConfirmManualStatusOverride}
        isEn={isEn}
      />

      {/* Modal: Full Student Record */}
      <FullStudentRecordModal
        isOpen={showFullStudentRecordModal}
        onClose={() => setShowFullStudentRecordModal(false)}
        demande={selectedDemande || activeDemande}
        onOpenCandidatDossier={(dem) => {
          if (onOpenStudentDossier) {
            onOpenStudentDossier(dem);
          } else if (onConvertCandidat) {
            onConvertCandidat(dem.ref);
          }
        }}
        isEn={isEn}
      />

      {/* Modal: Advanced Filters */}
      {showAdvancedFilters && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-elevated border border-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#0c685a]" />
                <h3 className="text-base font-extrabold text-[#092342]">
                  {isEn ? 'Advanced Application Filters' : 'Filtres de Candidatures Avancés'}
                </h3>
              </div>
              <button
                onClick={() => setShowAdvancedFilters(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  {isEn ? 'Application Status' : 'Statut du Dossier'}
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#092342] focus:outline-none focus:ring-2 focus:ring-[#0c685a]/20 cursor-pointer"
                >
                  <option value="All">{isEn ? 'All Statuses' : 'Tous les statuts'}</option>
                  <option value="New">{isEn ? 'New' : 'Nouvelle'}</option>
                  <option value="To Contact">{isEn ? 'To Contact' : 'À contacter'}</option>
                  <option value="In Progress">{isEn ? 'In Progress' : 'En cours'}</option>
                  <option value="Awaiting Info">{isEn ? 'Awaiting Info' : 'Attente infos'}</option>
                  <option value="Qualified">{isEn ? 'Qualified' : 'Qualifiée'}</option>
                  <option value="Converted">{isEn ? 'Converted' : 'Convertie'}</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  {isEn ? 'Academic Intake Cohort' : 'Cohorte / Session de Rentrée'}
                </label>
                <select
                  value={intakeFilter}
                  onChange={(e) => setIntakeFilter(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#092342] focus:outline-none focus:ring-2 focus:ring-[#0c685a]/20 cursor-pointer"
                >
                  <option value="All">{isEn ? 'All Intakes' : 'Toutes les rentrées'}</option>
                  <option value="2027–2028">2027–2028 Intake</option>
                  <option value="2026–2027">2026–2027 Intake</option>
                  <option value="2025–2026">2025–2026 Intake</option>
                  <option value="Septembre 2026">Septembre 2026</option>
                  <option value="Janvier 2027">Janvier 2027</option>
                  <option value="Septembre 2025">Septembre 2025</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  {isEn ? 'Lyon Partner School' : 'École Partenaire de Lyon'}
                </label>
                <select
                  value={serviceFilter}
                  onChange={(e) => setServiceFilter(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#092342] focus:outline-none focus:ring-2 focus:ring-[#0c685a]/20 cursor-pointer"
                >
                  <option value="All 6 Lyon Partner Schools">{isEn ? 'All 6 Lyon Partner Schools' : 'Toutes les 6 Écoles Lyon'}</option>
                  <option value="ISCOM">1. ISCOM Lyon</option>
                  <option value="MyDigitalSchool">2. MyDigitalSchool Lyon</option>
                  <option value="Tunon">3. École Internationale Tunon Lyon</option>
                  <option value="IHECF">4. IHECF Lyon</option>
                  <option value="Ipac">5. Ipac Bachelor Factory Lyon</option>
                  <option value="MBway">6. MBway Lyon</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  {isEn ? 'Country of Origin' : "Pays d'Origine"}
                </label>
                <select
                  value={countryFilter}
                  onChange={(e) => setCountryFilter(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#092342] focus:outline-none focus:ring-2 focus:ring-[#0c685a]/20 cursor-pointer"
                >
                  <option value="All (DRC & Congo-Brazzaville)">{isEn ? 'All (DRC & Congo-Brazzaville)' : 'Tous (RDC & Congo-Brazzaville)'}</option>
                  <option value="DRC">🇨🇩 DRC (Kinshasa / Lubumbashi / Goma)</option>
                  <option value="Congo">🇨🇬 Congo-Brazzaville (Brazzaville / Pointe-Noire)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  {isEn ? 'Time Period' : 'Période temporelle'}
                </label>
                <select
                  value={periodFilter}
                  onChange={(e) => setPeriodFilter(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#092342] focus:outline-none focus:ring-2 focus:ring-[#0c685a]/20 cursor-pointer"
                >
                  <option value="7d">{isEn ? 'Last 7 Days' : '7 derniers jours'}</option>
                  <option value="30d">{isEn ? 'Last 30 Days' : '30 derniers jours'}</option>
                  <option value="90d">{isEn ? 'Last 90 Days' : '90 derniers jours'}</option>
                  <option value="month">{isEn ? 'Current Month' : 'Mois en cours'}</option>
                  <option value="prev_month">{isEn ? 'Previous Month' : 'Mois précédent'}</option>
                  <option value="year">{isEn ? 'Current Year' : 'Année en cours'}</option>
                  <option value="all">{isEn ? 'All Time' : 'Toutes les périodes'}</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={handleResetFilters}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-extrabold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                {isEn ? 'Reset All Filters' : 'Réinitialiser les filtres'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAdvancedFilters(false);
                  onNotify(isEn ? `Filters applied: ${filteredList.length} application(s) found.` : `Filtres appliqués : ${filteredList.length} demande(s) trouvée(s).`);
                }}
                className="rounded-xl bg-[#092342] hover:bg-[#12365a] text-white px-5 py-2 text-xs font-extrabold cursor-pointer"
              >
                {isEn ? 'Apply Filters' : 'Appliquer les filtres'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Qualification & Candidate Conversion Confirmation */}
      {showConvertConfirmModal && selectedDemande && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                <h3 className="text-base font-extrabold text-[#092342]">
                  {isEn ? 'Confirm Candidate Conversion' : 'Confirmer la Conversion en Candidat'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowConvertConfirmModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Applicant Name:' : 'Nom du candidat :'}</span>
                <span className="font-bold text-slate-900">{selectedDemande.full_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Application Ref:' : 'Réf. Demande :'}</span>
                <span className="font-mono font-bold text-slate-700">{selectedDemande.ref}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Academic Intake:' : 'Rentrée Académique :'}</span>
                <span className="font-bold text-[#0c685a]">{selectedDemande.intake_year || '2026–2027'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Assigned Advisor:' : 'Conseiller :'}</span>
                <span className="font-bold text-slate-900">{selectedDemande.adviser || 'Assigned Staff'}</span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1.5">
              <div className="font-bold flex items-center gap-1.5 text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                {isEn ? 'All 3 Formal Qualification Conditions Verified:' : '3 Conditions Formelles Vérifiées :'}
              </div>
              <ul className="list-disc pl-5 text-[11px] space-y-0.5 text-emerald-800">
                <li>{isEn ? 'Admission & Programme Eligibility: Confirmed Eligible' : 'Éligibilité admission : Confirmée Éligible'}</li>
                <li>{isEn ? 'Administrative Registration: Completed' : 'Inscription administrative : Complétée'}</li>
                <li>{isEn ? 'First Instalment Payment: Recorded & Verified in DB' : 'Premier versement : Encaissé et vérifié'}</li>
              </ul>
            </div>

            <p className="text-[11px] text-slate-500 italic">
              {isEn
                ? 'Converting will create an official Student Record with Qualified status and begin the 11-month document retention compliance period.'
                : 'La conversion créera un dossier Étudiant officiel avec le statut Qualifié et démarrera la période de conformité de rétention documentaire de 11 mois.'}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowConvertConfirmModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Annuler'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  setShowConvertConfirmModal(false);
                  await handleConvert();
                }}
                disabled={converting}
                className="px-4 py-2 text-xs font-bold text-[#092342] bg-[#f4be37] hover:bg-[#e5ae28] rounded-xl shadow-sm cursor-pointer disabled:opacity-50"
              >
                {converting
                  ? isEn
                    ? 'Converting...'
                    : 'Conversion...'
                  : isEn
                  ? 'Confirm & Create Student Record'
                  : 'Confirmer et Créer le Dossier'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Gate 1 — Admission Eligibility Review */}
      {showEligibilityModal && selectedDemande && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-blue-600" />
                <h3 className="text-base font-extrabold text-[#092342]">
                  {isEn ? 'Gate 1 — Admission & Programme Eligibility Assessment' : 'Jalon 1 — Évaluation de l’Éligibilité Admission'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowEligibilityModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Applicant:' : 'Candidat :'}</span>
                <span className="font-bold text-slate-900">{selectedDemande.full_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Target Programme:' : 'Programme visé :'}</span>
                <span className="font-semibold text-slate-800">{selectedDemande.program}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Academic Level:' : 'Niveau d’études :'}</span>
                <span className="text-slate-800">{selectedDemande.current_level || 'N/A'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Budget / Financial Guarantee:' : 'Garantie financière :'}</span>
                <span className="text-slate-800">{selectedDemande.budget_range || 'Standard'}</span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-800 block">
                {isEn ? 'Assessment Decision:' : 'Décision d’évaluation :'}
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setEligibilityChoice('Eligible')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    eligibilityChoice === 'Eligible'
                      ? 'border-emerald-500 bg-emerald-50/50 text-emerald-900 ring-2 ring-emerald-500/20'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-xs">
                    <CheckCircle2 className={`w-4 h-4 ${eligibilityChoice === 'Eligible' ? 'text-emerald-600' : 'text-slate-400'}`} />
                    <span>{isEn ? 'Approve (Eligible)' : 'Approuver (Éligible)'}</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    {isEn ? 'Applicant meets academic and program requirements.' : 'Le candidat remplit tous les prérequis académiques.'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setEligibilityChoice('Rejected')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    eligibilityChoice === 'Rejected'
                      ? 'border-red-500 bg-red-50/50 text-red-900 ring-2 ring-red-500/20'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-xs">
                    <AlertTriangle className={`w-4 h-4 ${eligibilityChoice === 'Rejected' ? 'text-red-600' : 'text-slate-400'}`} />
                    <span>{isEn ? 'Reject (Not Eligible)' : 'Refuser (Non Éligible)'}</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    {isEn ? 'Applicant does not meet requirements (mandatory reason).' : 'Le candidat ne remplit pas les conditions (motif requis).'}
                  </p>
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-800 block">
                {eligibilityChoice === 'Rejected'
                  ? (isEn ? 'Mandatory Justification / Rejection Reason *' : 'Motif obligatoire du refus *')
                  : (isEn ? 'Reviewer Notes (Optional)' : 'Commentaires de l’évaluateur (Optionnel)')}
              </label>
              <textarea
                value={eligibilityNotes}
                onChange={(e) => setEligibilityNotes(e.target.value)}
                rows={3}
                placeholder={
                  eligibilityChoice === 'Rejected'
                    ? (isEn ? 'Specify the exact reason for rejection...' : 'Indiquez le motif précis du refus d’éligibilité...')
                    : (isEn ? 'Add any relevant academic evaluation notes...' : 'Ajoutez d’éventuelles remarques sur le dossier...')
                }
                className={`w-full p-2.5 text-xs rounded-xl border focus:outline-none focus:ring-2 ${
                  eligibilityChoice === 'Rejected' && !eligibilityNotes.trim()
                    ? 'border-red-300 focus:ring-red-500/20 bg-red-50/20'
                    : 'border-slate-200 focus:ring-blue-500/20 bg-white'
                }`}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowEligibilityModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Annuler'}
              </button>
              <button
                type="button"
                onClick={handleSubmitEligibility}
                disabled={isSubmittingEligibility || (eligibilityChoice === 'Rejected' && !eligibilityNotes.trim())}
                className={`px-4 py-2 text-xs font-bold text-white rounded-xl shadow-sm cursor-pointer disabled:opacity-50 ${
                  eligibilityChoice === 'Eligible' ? 'bg-[#092342] hover:bg-[#12365a]' : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {isSubmittingEligibility ? '...' : isEn ? 'Save Eligibility Decision' : 'Enregistrer la décision'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Gate 2 — Administrative Registration Checklist */}
      {showRegistrationModal && selectedDemande && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-indigo-600" />
                <h3 className="text-base font-extrabold text-[#092342]">
                  {isEn ? 'Gate 2 — Administrative Registration Review' : 'Jalon 2 — Vérification Inscription Administrative'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRegistrationModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Applicant:' : 'Candidat :'}</span>
                <span className="font-bold text-slate-900">{selectedDemande.full_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Ref:' : 'Réf. Demande :'}</span>
                <span className="font-mono text-slate-700">{selectedDemande.ref}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Assigned Staff:' : 'Conseiller assigné :'}</span>
                <span className="text-slate-800">{selectedDemande.adviser || 'LIEC Admin'}</span>
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-800 block">
                {isEn ? 'Mandatory Onboarding Documents Checklist:' : 'Pièces administratives obligatoires vérifiées :'}
              </span>
              <div className="space-y-2 text-xs">
                <div className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                  <span className="text-slate-700 font-medium">
                    {isEn ? '1. Biometric Passport / Valid National Identity Document' : '1. Passeport biométrique / Pièce d’identité nationale en cours de validité'}
                  </span>
                </div>
                <div className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                  <span className="text-slate-700 font-medium">
                    {isEn ? '2. Academic Transcripts and Highest Diploma Certified Copies' : '2. Relevés de notes et copies certifiées du diplôme d’études le plus élevé'}
                  </span>
                </div>
                <div className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                  <span className="text-slate-700 font-medium">
                    {isEn ? '3. LIEC Student Engagement Agreement & Signed Terms' : '3. Contrat d’engagement étudiant LIEC signé et approuvé'}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
              <input
                type="checkbox"
                id="demande-reg-attest"
                checked={registrationAttestation}
                onChange={(e) => setRegistrationAttestation(e.target.checked)}
                className="mt-0.5 rounded border-amber-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
              />
              <label htmlFor="demande-reg-attest" className="cursor-pointer select-none">
                <strong className="block mb-0.5">{isEn ? 'Attestation of Document Compliance' : 'Attestation de conformité documentaire'}</strong>
                {isEn
                  ? 'I confirm that all required registration files have been authenticated and comply with LIEC admissions policy.'
                  : 'J’atteste sur l’honneur avoir vérifié la conformité des pièces d’inscription administrative requises.'}
              </label>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-800 block">
                {isEn ? 'Registration Notes / Archiving Reference' : 'Notes / Référence d’archivage du dossier'}
              </label>
              <input
                type="text"
                value={registrationNotes}
                onChange={(e) => setRegistrationNotes(e.target.value)}
                className="w-full p-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                placeholder={isEn ? 'e.g. Dossier administratif complet et archivé' : 'ex. Dossier administratif complet et archivé'}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowRegistrationModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Annuler'}
              </button>
              <button
                type="button"
                onClick={handleSubmitRegistration}
                disabled={isSubmittingRegistration || !registrationAttestation}
                className="px-4 py-2 text-xs font-bold text-white bg-[#092342] hover:bg-[#12365a] rounded-xl shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSubmittingRegistration ? '...' : isEn ? 'Validate Registration' : 'Valider l’inscription'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Gate 3 — First Instalment Payment Verification (Rawbank Standards) */}
      {showPaymentModal && selectedDemande && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                <h3 className="text-base font-extrabold text-[#092342]">
                  {isEn ? 'Gate 3 — First Instalment Payment Verification' : 'Jalon 3 — Validation Versement Bancaire Rawbank'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {paymentError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 flex-shrink-0" />
                <span>{paymentError}</span>
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Applicant Name:' : 'Nom du candidat :'}</span>
                <span className="font-bold text-slate-900">{selectedDemande.full_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Program:' : 'Programme visé :'}</span>
                <span className="text-slate-800">{selectedDemande.program}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isEn ? 'Instalment Obligation:' : 'Montant 1er Versement exigé :'}</span>
                <span className="font-bold text-emerald-700">{paymentAmount} EUR</span>
              </div>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                {/* Field A: Rawbank Slip Number (6 digits) */}
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-800 flex items-center justify-between">
                    <span>{isEn ? 'Rawbank Slip No. *' : 'Bordereau Rawbank *'}</span>
                    <span className="text-[10px] text-slate-400 font-mono">6 chiffres</span>
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={rawbankSlipNumber}
                    onChange={(e) => setRawbankSlipNumber(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="ex: 052658"
                    className="w-full p-2.5 text-xs font-mono tracking-wider rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                  <p className="text-[10px] text-slate-500">
                    {isEn ? 'Bordereau de versement devises (6 digits, keep leading zeros)' : 'Bordereau de versement devises (ex: 052658)'}
                  </p>
                </div>

                {/* Field B: Rawbank Operation Code (3 digits) */}
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-800 flex items-center justify-between">
                    <span>{isEn ? 'Operation Code *' : 'Code Opération *'}</span>
                    <span className="text-[10px] text-slate-400 font-mono">3 chiffres</span>
                  </label>
                  <input
                    type="text"
                    maxLength={3}
                    value={rawbankOperationCode}
                    onChange={(e) => setRawbankOperationCode(e.target.value.replace(/\D/g, '').slice(0, 3))}
                    placeholder="ex: 012"
                    className="w-full p-2.5 text-xs font-mono tracking-wider rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                  <p className="text-[10px] text-slate-500">
                    {isEn ? 'Rawbank operation code (3 digits)' : 'Code transaction bancaire (ex: 012)'}
                  </p>
                </div>
              </div>

              {/* Amount field */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-800 block">
                  {isEn ? 'Validated Amount (EUR) *' : 'Montant encaissé (EUR) *'}
                </label>
                <input
                  type="number"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(Number(e.target.value))}
                  className="w-full p-2.5 text-xs font-bold text-slate-900 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              {/* Notes */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-800 block">
                  {isEn ? 'Financial Notes / Bank Reference' : 'Remarques / Référence de rapprochement bancaire'}
                </label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder={isEn ? 'e.g. Vérifié sur extrait Rawbank Kinshasa' : 'ex. Vérifié sur extrait Rawbank Kinshasa'}
                  className="w-full p-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Annuler'}
              </button>
              <button
                type="button"
                onClick={handleSubmitPayment}
                disabled={isSubmittingPayment || rawbankSlipNumber.length !== 6 || rawbankOperationCode.length !== 3}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSubmittingPayment ? '...' : isEn ? 'Verify in Ledger & Record' : 'Rapprocher et Valider'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
