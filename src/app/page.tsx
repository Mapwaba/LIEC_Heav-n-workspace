'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  LayoutGrid,
  Inbox,
  Contact,
  GraduationCap,
  CheckSquare,
  Share2,
  FileText,
  BarChart3,
  Bell,
  SlidersHorizontal,
  HelpCircle,
  Search,
  Calendar,
  ExternalLink,
  User,
  LogOut,
  ChevronRight,
  Menu,
  X,
  Sun,
  Moon,
  Globe,
  Home,
  RotateCw,
  Clock,
  Check,
  CheckCheck,
  AlertTriangle,
  TrendingUp,
  Pin,
  PinOff,
} from 'lucide-react';

import OverviewScreen from '@/components/OverviewScreen';
import DemandesScreen from '@/components/DemandesScreen';
import ProspectsScreen from '@/components/ProspectsScreen';
import CandidatsScreen from '@/components/CandidatsScreen';
import AccommodationScreen from '@/components/AccommodationScreen';
import { computeModuleCounters, ModuleCounters } from '@/lib/moduleCounters';
import { createLatestRequestGuard } from '@/lib/requestSequenceGuard';
import ProgrammeReportsScreen from '@/components/ProgrammeReportsScreen';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import {
  PrepaScreen,
  ServicesAviScreen,
  PublicSiteIntakeScreen,
  RapportsFinanceScreen,
  ParametresGovernanceScreen,
  Lang,
  translateAuditAction,
} from '@/components/ServicesAndOtherScreens';
import { KnowledgeBaseScreen } from '@/components/KnowledgeBaseScreen';
import { ACADEMIC_INTAKE_OPTIONS, ACADEMIC_YEAR_OPTIONS } from '@/lib/academicIntake';
import { ESMES_BACHELOR_PROGRAMS, ESMES_MASTER_PROGRAMS } from '@/lib/partnerSchools';
import { usePersistentUrlParam } from '@/lib/urlFilterState';
import { GuidedTour } from '@/components/GuidedTour';
import UserAvatar from '@/components/UserAvatar';
import ProfilePhotoModal from '@/components/ProfilePhotoModal';
import PublicPortalIntakeScreen from '@/components/PublicPortalIntakeScreen';

type NavTab =
  | 'overview'
  | 'demandes'
  | 'prospects'
  | 'candidats'
  | 'prepa'
  | 'services'
  | 'accommodation'
  | 'programme_reports'
  | 'contenus'
  | 'rapports'
  | 'notifications'
  | 'parametres'
  | 'aide';

const TAB_LABELS_EN: Record<NavTab, string> = {
  overview: 'Overview',
  demandes: 'Received Applications',
  prospects: 'Prospects CRM',
  candidats: 'Candidates & Files',
  prepa: 'PREPA Enrollments',
  services: 'AVI Financing Desk',
  accommodation: 'Accommodation Reservations',
  programme_reports: 'Programme Reports (Intake)',
  contenus: 'Public Portal Intake',
  rapports: 'Finance & Analytics',
  notifications: 'Notifications',
  parametres: 'Settings & Security',
  aide: 'Help, Support & LIEC Heav’n Knowledge Base',
};

const TAB_LABELS_FR: Record<NavTab, string> = {
  overview: "Vue d'ensemble",
  demandes: 'Demandes reçues',
  prospects: 'Prospects',
  candidats: 'Candidats',
  prepa: 'Inscriptions PREPA',
  services: 'Guichet Financement AVI',
  accommodation: 'Réservations Logement',
  programme_reports: 'Rapports de Promotion Académique',
  contenus: 'Contenus du site',
  rapports: 'Rapports Financiers & Stats',
  notifications: 'Notifications',
  parametres: 'Paramètres & sécurité',
  aide: 'Aide, Support & Base de Connaissances',
};

export default function LiecWorkspacePage() {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>('en'); // English as primary language by default
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [userRole, setUserRole] = useState<'admin' | 'secretary' | 'avi' | null>(null);
  const [rolePreview, setRolePreview] = useState<'admin' | 'secretary' | 'avi'>('admin');
  const [globalSearch, setGlobalSearch] = usePersistentUrlParam('q', '');
  const [showNewDemandeModal, setShowNewDemandeModal] = useState(false);
  const [isSubmittingDemande, setIsSubmittingDemande] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showProfilePhotoModal, setShowProfilePhotoModal] = useState(false);
  const [userAvatarState, setUserAvatarState] = useState<{ has_avatar: boolean; avatar_updated_at: number | null }>({
    has_avatar: false,
    avatar_updated_at: null,
  });
  const [selectedIntakeHeader, setSelectedIntakeHeader] = usePersistentUrlParam('intake', 'full_2026');

  // Guided Tour State
  const [showGuidedTour, setShowGuidedTour] = useState(false);

  // Notifications Read / Unread State
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>([]);
  const [paymentNotifications, setPaymentNotifications] = useState<any[]>([]);
  const [selectedNotificationModal, setSelectedNotificationModal] = useState<any | null>(null);
  const [notificationTabFilter, setNotificationTabFilter] = useState<'all' | 'unread'>('all');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [navPinned, setNavPinned] = useState(true);

  // Workspace Data from PostgreSQL API
  const [loading, setLoading] = useState(true);
  const [dbEngine, setDbEngine] = useState('postgresql');
  const [demandes, setDemandes] = useState<any[]>([]);
  const [demandeNotes, setDemandeNotes] = useState<any[]>([]);
  const [prospects, setProspects] = useState<any[]>([]);
  const [candidats, setCandidats] = useState<any[]>([]);
  const [priorityTasks, setPriorityTasks] = useState<any[]>([]);
  const [aviRequests, setAviRequests] = useState<any[]>([]);
  const [prepaCohorts, setPrepaCohorts] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [accommodationRequests, setAccommodationRequests] = useState<any[]>([]);
  const [prepaPayments, setPrepaPayments] = useState<any[]>([]);
  const [prepaReceipts, setPrepaReceipts] = useState<any[]>([]);
  const [serverModuleCounters, setServerModuleCounters] = useState<ModuleCounters | null>(null);

  // Session Inactivity Timeout State (Enforces 10 to 30 min Range)
  const [sessionTimeouts, setSessionTimeouts] = useState<any[]>([]);
  const [sessionTimeoutMinutes, setSessionTimeoutMinutes] = useState<number>(15);
  const [lastActivity, setLastActivity] = useState<number>(Date.now());
  const [secondsRemaining, setSecondsRemaining] = useState<number>(900);
  const [showSessionWarning, setShowSessionWarning] = useState<boolean>(false);
  const lastActivityRef = React.useRef<number>(Date.now());

  const [selectedDemandeRef, setSelectedDemandeRef] = useState('');
  const [selectedCandidatRef, setSelectedCandidatRef] = useState('');

  // Real-Time Presence & Live Collaboration State
  const [connectedUsers, setConnectedUsers] = useState<Array<{
    id?: number;
    user_id?: string;
    name: string;
    initials?: string;
    role: string;
    status: 'online' | 'idle' | 'offline';
    has_avatar?: boolean;
    avatar_updated_at?: string | null;
    activity?: string;
  }>>([]);
  const [activeCollaborators, setActiveCollaborators] = useState<Record<string, Array<{
    name: string;
    role: string;
    is_editing: boolean;
  }>>>({});
  const [isUserIdle, setIsUserIdle] = useState<boolean>(false);
  const [isRecordEditing, setIsRecordEditing] = useState<boolean>(false);

  // New Demande Modal Form State
  const [newDemName, setNewDemName] = useState('');
  const [newDemSexe, setNewDemSexe] = useState('Male');
  const [newDemEmail, setNewDemEmail] = useState('');
  const [newDemPhone, setNewDemPhone] = useState('+243 ');
  const [newDemCountry, setNewDemCountry] = useState('RDC');
  const [newDemCity, setNewDemCity] = useState('Kinshasa');
  const [newDemProgram, setNewDemProgram] = useState(
    'MyDigitalSchool Lyon — Dév. Web & UX/UI'
  );
  const [newDemPole, setNewDemPole] = useState('PREPA / MyDigitalSchool Lyon');
  const [newDemBudget, setNewDemBudget] = useState('8 500 € – 10 000 € / an');

  // New Student Application and Parent Linking Fields
  const [newDemParentName, setNewDemParentName] = useState('');
  const [newDemParentPhone, setNewDemParentPhone] = useState('');
  const [newDemGraduationYear, setNewDemGraduationYear] = useState('2024');
  const [newDemApplicationYear, setNewDemApplicationYear] = useState('2027–2028');
  const [newDemCurrentActivity, setNewDemCurrentActivity] = useState('');
  const [newDemFinalYearUni, setNewDemFinalYearUni] = useState('');
  const [parentStudentLinks, setParentStudentLinks] = useState<any[]>([]);

  const isEn = lang === 'en';
  const tabLabels = isEn ? TAB_LABELS_EN : TAB_LABELS_FR;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  const isNavVisible = useCallback(
    (tab: NavTab, targetRole?: 'admin' | 'secretary' | 'avi') => {
      const role = targetRole || rolePreview;
      if (role === 'admin') return true;
      if (role === 'secretary') {
        return [
          'overview',
          'demandes',
          'prospects',
          'candidats',
          'prepa',
          'services',
          'accommodation',
          'programme_reports',
          'contenus',
          'notifications',
          'aide',
        ].includes(tab);
      }
      if (role === 'avi') {
        return ['overview', 'services', 'rapports', 'notifications', 'parametres', 'aide'].includes(
          tab
        );
      }
      return true;
    },
    [rolePreview]
  );

  const fetchReadNotifications = useCallback(async (email: string) => {
    if (!email) return;
    try {
      const res = await fetch(`/api/notifications?email=${encodeURIComponent(email)}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.readIds)) {
          setReadNotificationIds(data.readIds);
        }
      }
      const pRes = await fetch('/api/payments/notifications');
      if (pRes.ok) {
        const pData = await pRes.json();
        if (Array.isArray(pData.notifications)) {
          setPaymentNotifications(pData.notifications);
        }
      }
    } catch (e) {
      console.error('Failed to load notification reads:', e);
    }
  }, []);

  const checkTourStatus = useCallback(async (email: string) => {
    if (!email) return;
    try {
      if (typeof window !== 'undefined' && localStorage.getItem('liec_tour_completed') === 'true') {
        return;
      }
      const res = await fetch(`/api/users/tour?email=${encodeURIComponent(email)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.tour_completed === false) {
          setShowGuidedTour(true);
        } else if (typeof window !== 'undefined') {
          localStorage.setItem('liec_tour_completed', 'true');
        }
      }
    } catch (e) {
      console.warn('Could not check tour status:', e);
    }
  }, []);

  // Presence Heartbeat & Polling Loop
  useEffect(() => {
    if (!isAuthenticated) return;

    let idleTimer: NodeJS.Timeout;
    const resetIdle = () => {
      setIsUserIdle(false);
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        setIsUserIdle(true);
      }, 5 * 60 * 1000); // 5 minutes idle
    };

    const handleUserInteraction = () => resetIdle();
    window.addEventListener('mousemove', handleUserInteraction);
    window.addEventListener('keydown', handleUserInteraction);
    window.addEventListener('scroll', handleUserInteraction);
    window.addEventListener('click', handleUserInteraction);
    resetIdle();

    const sendHeartbeat = async () => {
      try {
        await fetch('/api/presence/heartbeat', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            is_idle: isUserIdle,
            current_activity: isEn ? `Viewing ${tabLabels[activeTab] || activeTab}` : `Consulte ${tabLabels[activeTab] || activeTab}`,
            active_record_type: activeTab === 'candidats' ? 'candidat' : activeTab === 'demandes' ? 'demande' : null,
            active_record_ref: activeTab === 'candidats' ? selectedCandidatRef : activeTab === 'demandes' ? selectedDemandeRef : null,
            is_editing: isRecordEditing && !isUserIdle,
          }),
        });
      } catch {}
    };

    const fetchPresence = async () => {
      try {
        const res = await fetch('/api/presence/users', { credentials: 'include', cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.users)) setConnectedUsers(data.users);
          if (data.collaborators) setActiveCollaborators(data.collaborators);
        }
      } catch {}
    };

    (async () => {
      await sendHeartbeat();
      await fetchPresence();
    })();

    const heartbeatInterval = setInterval(sendHeartbeat, 20000);
    const presenceInterval = setInterval(fetchPresence, 15000);

    return () => {
      clearTimeout(idleTimer);
      clearInterval(heartbeatInterval);
      clearInterval(presenceInterval);
      window.removeEventListener('mousemove', handleUserInteraction);
      window.removeEventListener('keydown', handleUserInteraction);
      window.removeEventListener('scroll', handleUserInteraction);
      window.removeEventListener('click', handleUserInteraction);
    };
  }, [isAuthenticated, isUserIdle, isRecordEditing, activeTab, selectedCandidatRef, selectedDemandeRef, isEn, tabLabels]);

  // Clear editing state on navigation away from record or tab switch
  useEffect(() => {
    setIsRecordEditing(false);
  }, [activeTab]);

  // HF-01: Broadcast helper for immediate cross-tab synchronization
  const broadcastWorkspaceSync = useCallback((recordRef?: string) => {
    try {
      if (typeof window !== 'undefined') {
        if ('BroadcastChannel' in window) {
          const bc = new BroadcastChannel('liec_workspace_sync');
          bc.postMessage({ type: 'workspace_updated', recordRef: recordRef || null, ts: Date.now() });
          bc.close();
        }
        localStorage.setItem('liec_workspace_sync_ts', String(Date.now()));
      }
    } catch {}
  }, []);

  const workspaceFetchGuardRef = useRef(createLatestRequestGuard());

  const fetchWorkspace = useCallback(async (overrideEmail?: string) => {
    const seq = workspaceFetchGuardRef.current.next();
    try {
      const activeEmail =
        overrideEmail ||
        (currentUser?.email || 'bmapwabantoro@liecconsulting.com');

      const res = await fetch(`/api/workspace?user_email=${encodeURIComponent(activeEmail)}`, {
        cache: 'no-store',
        headers: { 'x-user-email': activeEmail },
      });
      if (!workspaceFetchGuardRef.current.isLatest(seq)) return;
      if (!res.ok) {
        if (res.status === 403) {
          const errData = await res.json().catch(() => null);
          if (!workspaceFetchGuardRef.current.isLatest(seq)) return;
          if (errData?.requirePasswordChange) {
            router.replace('/login?status=password_change_required');
            return;
          }
          showToast(isEn ? 'Access restricted by server-side RBAC policy.' : 'Accès restreint par la politique RBAC du serveur.');
        }
        return;
      }
      const data = await res.json();
      if (!workspaceFetchGuardRef.current.isLatest(seq)) return;
      setDbEngine(data.engine || 'postgresql');
      setDemandes(data.demandes || []);
      setDemandeNotes(data.demandeNotes || []);
      setProspects(data.prospects || []);
      setCandidats(data.candidats || []);
      setPriorityTasks(data.priorityTasks || []);
      setAviRequests(data.aviRequests || []);
      setPrepaCohorts(data.prepaCohorts || []);
      setInvoices(data.invoices || []);
      setAuditLogs(data.auditLogs || []);
      if (data.users) setUsers(data.users);
      if (data.roles) setRoles(data.roles);
      if (data.parentStudentLinks) setParentStudentLinks(data.parentStudentLinks);
      if (data.accommodationRequests) setAccommodationRequests(data.accommodationRequests);
      if (data.prepaPayments) setPrepaPayments(data.prepaPayments);
      if (data.prepaReceipts) setPrepaReceipts(data.prepaReceipts);
      if (data.moduleCounters) setServerModuleCounters(data.moduleCounters);
      if (activeEmail) {
        fetchReadNotifications(activeEmail);
        checkTourStatus(activeEmail);
      }
      if (data.sessionTimeouts && Array.isArray(data.sessionTimeouts)) {
        setSessionTimeouts(data.sessionTimeouts);
        const activeRole = (currentUser?.role || rolePreview || userRole || 'admin').toLowerCase();
        const activeProfile = (currentUser?.business_profile || '').toLowerCase();
        const match = data.sessionTimeouts.find(
          (t: any) =>
            t.role_id?.toLowerCase() === activeRole ||
            t.business_profile?.toLowerCase() === activeProfile
        );
        if (match?.timeout_minutes) {
          const clamped = Math.min(30, Math.max(10, match.timeout_minutes));
          setSessionTimeoutMinutes(clamped);
          try {
            localStorage.setItem('liec_session_timeout', String(clamped));
          } catch {}
        }
      }
    } catch (err) {
      console.error('Failed to fetch workspace:', err);
    } finally {
      setLoading(false);
    }
  }, [rolePreview, isEn, showToast]);

  const performLogout = useCallback((reason?: string) => {
    try {
      localStorage.removeItem('liec_user');
      localStorage.removeItem('liec_role');
      localStorage.removeItem('liec_last_activity');
      sessionStorage.clear();
      document.cookie = 'liec_user_email=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
      fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    } catch {}
    setIsAuthenticated(false);
    const targetUrl = reason ? `/login?${reason}` : '/login';
    window.location.replace(targetUrl);
  }, []);

  // Defeat Back-Forward Cache (bfcache): re-verify session when restored from browser cache
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        const savedUser = localStorage.getItem('liec_user');
        const cookiePresent = document.cookie.includes('liec_user_email=');
        if (!savedUser || !cookiePresent) {
          performLogout();
        }
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, [performLogout]);

  // HF-02: Restore module & record state on browser Back/Forward navigation
  useEffect(() => {
    if (!isAuthenticated) return;

    const handlePopState = () => {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const requestedTab = urlParams.get('tab') as NavTab | null;
        const validTabs: NavTab[] = [
          'overview', 'demandes', 'prospects', 'candidats', 'prepa',
          'services', 'accommodation', 'programme_reports', 'contenus', 'rapports',
          'notifications', 'parametres', 'aide'
        ];
        if (requestedTab && validTabs.includes(requestedTab) && isNavVisible(requestedTab)) {
          setActiveTab(requestedTab);
        }
        const candRef = urlParams.get('ref') || urlParams.get('candidat') || '';
        if (candRef) setSelectedCandidatRef(candRef);
        const demRef = urlParams.get('demande') || '';
        if (demRef) setSelectedDemandeRef(demRef);
      } catch {}
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isAuthenticated, isNavVisible]);

  // Initial authentication enforcement & load ONCE on mount
  useEffect(() => {
    const savedUserStr = localStorage.getItem('liec_user');
    const cookiePresent = typeof document !== 'undefined' && document.cookie.includes('liec_user_email=');
    if (!savedUserStr || !cookiePresent) {
      setCheckingAuth(false);
      setIsAuthenticated(false);
      performLogout();
      return;
    }

    try {
      const u = JSON.parse(savedUserStr);
      if (!u || !u.email || !['admin', 'secretary', 'avi'].includes(u.role) || u.must_change_password) {
        if (u?.must_change_password) {
          router.replace('/login?status=password_change_required');
          return;
        }
        localStorage.removeItem('liec_user');
        localStorage.removeItem('liec_role');
        setCheckingAuth(false);
        setIsAuthenticated(false);
        performLogout();
        return;
      }

      setCurrentUser(u);
      setUserRole(u.role);
      setRolePreview(u.role);
      setIsAuthenticated(true);
      setCheckingAuth(false);
      const freshNow = Date.now();
      lastActivityRef.current = freshNow;
      setLastActivity(freshNow);
      try {
        localStorage.setItem('liec_last_activity', String(freshNow));
      } catch {}

      let initialTab: NavTab = u.role === 'avi' ? 'services' : 'overview';
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        const requestedTab = (urlParams.get('tab') || sessionStorage.getItem('liec_active_tab')) as NavTab | null;
        const validTabs: NavTab[] = [
          'overview', 'demandes', 'prospects', 'candidats', 'prepa',
          'services', 'accommodation', 'programme_reports', 'contenus', 'rapports',
          'notifications', 'parametres', 'aide'
        ];
        if (requestedTab && validTabs.includes(requestedTab)) {
          if (isNavVisible(requestedTab, u.role)) {
            initialTab = requestedTab;
          } else {
            showToast(
              lang === 'en'
                ? `Access denied: your role does not have permission to view "${requestedTab}".`
                : `Accès refusé : votre rôle ne permet pas d'accéder à « ${requestedTab} ».`
            );
          }
        }
        const urlCandRef = urlParams.get('ref') || urlParams.get('candidat') || sessionStorage.getItem('liec_selected_candidat_ref');
        if (urlCandRef) setSelectedCandidatRef(urlCandRef);
        const urlDemRef = urlParams.get('demande') || sessionStorage.getItem('liec_selected_demande_ref');
        if (urlDemRef) setSelectedDemandeRef(urlDemRef);
      }
      setActiveTab(initialTab);

      const savedLang = localStorage.getItem('liec_lang') as Lang | null;
      if (savedLang === 'fr' || savedLang === 'en') {
        setLang(savedLang);
      } else {
        setLang('en');
      }

      const savedTheme = localStorage.getItem('liec_theme');
      if (savedTheme === 'dark') {
        setDarkMode(true);
        document.documentElement.classList.add('dark');
      }

      const savedNavPinned = localStorage.getItem('liec_nav_pinned');
      if (savedNavPinned === 'false') {
        setNavPinned(false);
      }

      fetchWorkspace(u.email);
    } catch (e) {
      console.warn('Could not parse user:', e);
      localStorage.removeItem('liec_user');
      localStorage.removeItem('liec_role');
      setCheckingAuth(false);
      setIsAuthenticated(false);
      performLogout();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // HF-02: Persist active module & selected record ref in URL + sessionStorage so F5/Ctrl+R preserves exact page
  useEffect(() => {
    if (!isAuthenticated || checkingAuth || typeof window === 'undefined') return;
    try {
      sessionStorage.setItem('liec_active_tab', activeTab);
      if (selectedCandidatRef) {
        sessionStorage.setItem('liec_selected_candidat_ref', selectedCandidatRef);
      } else {
        sessionStorage.removeItem('liec_selected_candidat_ref');
      }
      if (selectedDemandeRef) {
        sessionStorage.setItem('liec_selected_demande_ref', selectedDemandeRef);
      } else {
        sessionStorage.removeItem('liec_selected_demande_ref');
      }

      const url = new URL(window.location.href);
      url.searchParams.set('tab', activeTab);
      if (activeTab === 'candidats' && selectedCandidatRef) {
        url.searchParams.set('ref', selectedCandidatRef);
      } else {
        url.searchParams.delete('ref');
      }
      if (activeTab === 'demandes' && selectedDemandeRef) {
        url.searchParams.set('demande', selectedDemandeRef);
      } else {
        url.searchParams.delete('demande');
      }
      const nextUrl = `${url.pathname}?${url.searchParams.toString()}${url.hash}`;
      if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) {
        window.history.replaceState({ liecWorkspaceSession: true }, '', nextUrl);
      }
    } catch {}
  }, [isAuthenticated, checkingAuth, activeTab, selectedCandidatRef, selectedDemandeRef]);

  // Load authenticated user's profile avatar metadata
  useEffect(() => {
    if (!isAuthenticated || !currentUser?.id) return;
    let cancelled = false;
    fetch('/api/profile/avatar', { credentials: 'include', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.ok) {
          setUserAvatarState({
            has_avatar: Boolean(data.has_avatar),
            avatar_updated_at: data.avatar_updated_at ?? null,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, currentUser?.id]);

  // Event-driven workspace sync (visibility/focus recovery + cross-tab BroadcastChannel/storage; 10s polling removed)
  useEffect(() => {
    if (!isAuthenticated || !currentUser?.email) return;

    const triggerSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchWorkspace(currentUser.email);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') triggerSync();
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'liec_workspace_sync_ts') triggerSync();
    };

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('liec_workspace_sync');
        bc.onmessage = (ev) => {
          if (ev.data?.type === 'workspace_updated') triggerSync();
        };
      }
    } catch {}

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', triggerSync);
    window.addEventListener('storage', handleStorage);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', triggerSync);
      window.removeEventListener('storage', handleStorage);
      try { bc?.close(); } catch {}
    };
  }, [isAuthenticated, currentUser?.email, fetchWorkspace]);

  const handleRoleChange = (nextRole: 'admin' | 'secretary' | 'avi') => {
    setRolePreview(nextRole);
    const simEmail =
      nextRole === 'secretary'
        ? 'marc.kouassi@liec-education.com'
        : nextRole === 'avi'
        ? 'alain.kanza@liec-education.com'
        : 'bmapwabantoro@liecconsulting.com';
    fetchWorkspace(simEmail);
    if (!isNavVisible(activeTab, nextRole)) {
      setActiveTab(nextRole === 'avi' ? 'services' : 'overview');
    }
    showToast(
      isEn
        ? `Role switched to: ${
            nextRole === 'admin'
              ? 'Administrator / Senior Advisor'
              : nextRole === 'secretary'
              ? 'Secretary'
              : 'AVI Officer'
          }`
        : `Aperçu du rôle changé : ${
            nextRole === 'admin'
              ? 'Administrateur / Conseillère Senior'
              : nextRole === 'secretary'
              ? 'Secrétaire'
              : 'Officier AVI'
          }`
    );
  };

  const toggleLanguage = (targetLang: Lang) => {
    setLang(targetLang);
    localStorage.setItem('liec_lang', targetLang);
    showToast(
      targetLang === 'en'
        ? 'Language switched to English (Primary).'
        : 'Langue modifiée en Français.'
    );
  };

  const toggleNavPinned = () => {
    setNavPinned((prev) => {
      const next = !prev;
      localStorage.setItem('liec_nav_pinned', String(next));
      return next;
    });
  };

  const toggleDarkMode = () => {
    setDarkMode((prev) => {
      const next = !prev;
      if (next) {
        document.documentElement.classList.add('dark');
        localStorage.setItem('liec_theme', 'dark');
        showToast(isEn ? 'Dark mode enabled.' : 'Mode sombre activé.');
      } else {
        document.documentElement.classList.remove('dark');
        localStorage.setItem('liec_theme', 'light');
        showToast(isEn ? 'Light mode enabled.' : 'Mode clair activé.');
      }
      return next;
    });
  };

  // Sync session timeout whenever role preview or user role changes
  useEffect(() => {
    if (sessionTimeouts.length > 0) {
      const targetRole = (rolePreview || userRole || '').toLowerCase();
      const match = sessionTimeouts.find(
        (t: any) => t.role_id?.toLowerCase() === targetRole
      );
      if (match?.timeout_minutes) {
        const minutes = Math.min(30, Math.max(10, match.timeout_minutes));
        setSessionTimeoutMinutes(minutes);
      }
    }
  }, [rolePreview, userRole, sessionTimeouts]);

  // Session Inactivity Tracking (across window events and synchronized across browser tabs)
  useEffect(() => {
    if (!isAuthenticated) return;

    const initialNow = Date.now();
    lastActivityRef.current = initialNow;
    setLastActivity(initialNow);
    try {
      localStorage.setItem('liec_last_activity', String(initialNow));
    } catch {}

    const onUserActivity = () => {
      const now = Date.now();
      // Throttle activity updates to at most once every 2 seconds
      if (now - lastActivityRef.current > 2000) {
        lastActivityRef.current = now;
        setLastActivity(now);
        try {
          localStorage.setItem('liec_last_activity', String(now));
        } catch {}
      }
    };

    const trackedEvents = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click'];
    trackedEvents.forEach((evt) => window.addEventListener(evt, onUserActivity, { passive: true }));

    return () => {
      trackedEvents.forEach((evt) => window.removeEventListener(evt, onUserActivity));
    };
  }, [isAuthenticated]);

  const handleSessionTimeoutLogout = useCallback(() => {
    setShowSessionWarning(false);
    performLogout(`reason=session_timeout&role=${encodeURIComponent(userRole || 'staff')}&timeout=${sessionTimeoutMinutes}`);
  }, [performLogout, userRole, sessionTimeoutMinutes]);

  const handleExtendSession = () => {
    const now = Date.now();
    lastActivityRef.current = now;
    setLastActivity(now);
    setShowSessionWarning(false);
    setSecondsRemaining(sessionTimeoutMinutes * 60);
    try {
      localStorage.setItem('liec_last_activity', String(now));
    } catch {}
    showToast(isEn ? 'Session extended successfully.' : 'Session prolongée avec succès.');
  };

  // Countdown ticker and timeout logout enforcement
  useEffect(() => {
    if (!isAuthenticated) return;

    const timer = setInterval(() => {
      let storedLast = lastActivityRef.current;
      try {
        const fromStorage = Number(localStorage.getItem('liec_last_activity'));
        if (fromStorage && fromStorage > storedLast) {
          storedLast = fromStorage;
          lastActivityRef.current = fromStorage;
        }
      } catch {}

      const elapsedMs = Date.now() - storedLast;
      const totalTimeoutMs = sessionTimeoutMinutes * 60 * 1000;
      const remaining = Math.max(0, Math.round((totalTimeoutMs - elapsedMs) / 1000));
      setSecondsRemaining(remaining);

      // Warning prompt when <= 60 seconds remain
      if (remaining <= 60 && remaining > 0) {
        setShowSessionWarning(true);
      } else if (remaining > 60) {
        setShowSessionWarning(false);
      }

      // Session expired: logout and redirect to login page
      if (remaining <= 0) {
        clearInterval(timer);
        handleSessionTimeoutLogout();
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [isAuthenticated, sessionTimeoutMinutes, handleSessionTimeoutLogout]);

  // Keyboard shortcut ⌘K / Ctrl+K for search
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.getElementById('global-search-input')?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // API Handlers
  const handleCreateDemande = async (payload: any): Promise<string | undefined> => {
    try {
      const activeEmail =
        currentUser?.email ||
        (currentUser?.email || 'bmapwabantoro@liecconsulting.com');

      const res = await fetch('/api/demandes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-email': activeEmail,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        await fetchWorkspace(activeEmail);
        if (json.ref) setSelectedDemandeRef(json.ref);
        showToast(
          isEn
            ? `New student applicant ${json.ref} saved in PostgreSQL.`
            : `Nouvelle demande candidat ${json.ref} créée dans PostgreSQL.`
        );
        return json.ref;
      }
      showToast(
        json.error ||
          json.message ||
          (isEn ? 'Error while creating application.' : 'Erreur lors de la création de la demande.')
      );
      return undefined;
    } catch (err: any) {
      showToast(
        err?.message ||
          (isEn ? 'Error while creating application.' : 'Erreur lors de la création de la demande.')
      );
      return undefined;
    }
  };

  const handleNewDemandeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDemName.trim() || isSubmittingDemande) return;

    // Validate Candidate Phone / WhatsApp (max 14 digits)
    const candPhoneDigits = newDemPhone.replace(/\D/g, '');
    if (candPhoneDigits.length > 14) {
      showToast(
        isEn
          ? 'Phone / WhatsApp must be limited to a maximum of 14 digits.'
          : 'Le numéro de téléphone / WhatsApp ne peut pas dépasser 14 chiffres.'
      );
      return;
    }

    // Validate Parent Phone (max 14 digits)
    const phoneDigits = newDemParentPhone.replace(/\D/g, '');
    if (phoneDigits.length > 14) {
      showToast(
        isEn
          ? 'Parent Phone Number must be limited to a maximum of 14 digits.'
          : 'Le numéro de téléphone du parent ne peut pas dépasser 14 chiffres.'
      );
      return;
    }

    // Validate Current Activity (max 25 characters)
    if (newDemCurrentActivity.trim().length > 25) {
      showToast(
        isEn
          ? 'Current Activity cannot exceed 25 characters.'
          : 'L’activité actuelle ne peut pas dépasser 25 caractères.'
      );
      return;
    }

    // Validate Final Year University (max 4 digits)
    if (newDemFinalYearUni.trim().length > 4) {
      showToast(
        isEn
          ? 'Final Year of University cannot exceed 4 digits.'
          : 'La dernière année universitaire ne peut pas dépasser 4 chiffres.'
      );
      return;
    }

    setIsSubmittingDemande(true);
    try {
      const createdRef = await handleCreateDemande({
        full_name: newDemName.trim(),
        sexe: newDemSexe,
        email: newDemEmail.trim() || `${newDemName.trim().toLowerCase().replace(/\s+/g, '.')}@gmail.com`,
        phone: newDemPhone.trim(),
        country_name: newDemCountry,
        city: `${newDemCity}, ${newDemCountry}`,
        program: newDemProgram,
        service_pole: newDemPole,
        budget_range: newDemBudget,
        parent_full_name: newDemParentName.trim(),
        parent_phone: newDemParentPhone.trim(),
        graduation_year: newDemGraduationYear,
        application_year: newDemApplicationYear,
        current_activity: newDemCurrentActivity.trim(),
        final_year_university: newDemFinalYearUni.trim(),
      });

      if (createdRef) {
        setNewDemName('');
        setNewDemSexe('Male');
        setNewDemEmail('');
        setNewDemPhone(newDemCountry === 'RDC' ? '+243 ' : '+242 ');
        setNewDemParentName('');
        setNewDemParentPhone('');
        setNewDemGraduationYear('2024');
        setNewDemApplicationYear('2027–2028');
        setNewDemCurrentActivity('');
        setNewDemFinalYearUni('');
        setShowNewDemandeModal(false);
        // Immediately navigate to demandes tab so the new applicant is shown at the top
        setActiveTab('demandes');
      }
    } finally {
      setIsSubmittingDemande(false);
    }
  };

  const handleAddDemandeNote = async (ref: string, content: string) => {
    await fetch('/api/demandes', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref, action: 'add_note', content }),
    });
    await fetchWorkspace();
    showToast(
      isEn
        ? `Internal follow-up note added to ${ref}.`
        : `Note de suivi interne ajoutée sur ${ref}.`
    );
  };

  const handleUpdateDemandeStatus = async (ref: string, status: string, adviser?: string) => {
    await fetch('/api/demandes', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref, action: 'update_status', status, adviser }),
    });
    await fetchWorkspace();
    showToast(
      isEn
        ? `Status of ${ref} updated to: ${status}.`
        : `Statut de ${ref} mis à jour : ${status}.`
    );
  };

  const handleConvertDemandeToCandidat = async (ref: string) => {
    const res = await fetch('/api/demandes', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref, action: 'convert_to_candidat' }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      await fetchWorkspace();
      if (json.candidatRef) {
        setSelectedCandidatRef(json.candidatRef);
      }
      showToast(
        isEn
          ? `Application ${ref} qualified and converted to Candidate (${json.candidatRef})!`
          : `Demande ${ref} qualifiée et convertie en Candidat (${json.candidatRef}) !`
      );
      setActiveTab('candidats');
    } else {
      if (res.status === 409) {
        await fetchWorkspace();
        if (json.candidateRef) {
          setSelectedCandidatRef(json.candidateRef);
          setActiveTab('candidats');
        }
        showToast(
          isEn
            ? `Already converted to candidate (${json.candidateRef || 'existing'}). Opening candidate file.`
            : `Déjà convertie en candidat (${json.candidateRef || 'existant'}). Ouverture du dossier.`
        );
      } else {
        const missing = json.missingConditions ? ` Missing requirements: ${json.missingConditions.join(', ')}` : '';
        showToast((json.error || 'Conversion failed.') + missing);
      }
    }
  };

  const handleArchiveDemande = async (refs: string | string[]) => {
    const list = Array.isArray(refs) ? refs : [refs];
    if (list.length === 0) return;
    try {
      await fetch(`/api/demandes?refs=${encodeURIComponent(list.join(','))}&mode=archive`, { method: 'DELETE' });
      await fetchWorkspace();
      showToast(isEn ? `${list.length} application(s) archived.` : `${list.length} demande(s) archivée(s).`);
    } catch (e: any) {
      showToast(isEn ? 'Failed to archive application.' : 'Échec de l\'archivage.');
    }
  };

  const handleDeleteDemandePermanent = async (refs: string | string[]) => {
    const list = Array.isArray(refs) ? refs : [refs];
    if (list.length === 0) return;
    try {
      await fetch(`/api/demandes?refs=${encodeURIComponent(list.join(','))}&mode=permanent`, { method: 'DELETE' });
      await fetchWorkspace();
      showToast(isEn ? `${list.length} application(s) permanently deleted.` : `${list.length} demande(s) supprimée(s) définitivement.`);
    } catch (e: any) {
      showToast(isEn ? 'Failed to delete application.' : 'Échec de la suppression.');
    }
  };

  const handleAssignAdvisorBulk = async (refs: string[], adviserName: string, adviserEmail: string, notes?: string) => {
    const res = await fetch('/api/demandes', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-user-email': currentUser?.email || 'bmapwabantoro@liecconsulting.com',
      },
      body: JSON.stringify({
        action: 'assign_advisor',
        refs,
        adviserName,
        adviserEmail,
        notes,
        actor: currentUser?.name || 'Barthelemy MAPWABA NTORO',
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to assign advisor');
    await fetchWorkspace();
    showToast(
      isEn
        ? `Successfully assigned ${data.assignedCount} prospect(s) to ${adviserName}.`
        : `${data.assignedCount} dossier(s) attribué(s) à ${adviserName}.`
    );
    return data;
  };

  const handleManualStatusOverrideBulk = async (refs: string[], newStatus: string, reason: string, notes?: string) => {
    const res = await fetch('/api/demandes', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-user-email': currentUser?.email || 'bmapwabantoro@liecconsulting.com',
      },
      body: JSON.stringify({
        action: 'manual_status_override',
        refs,
        newStatus,
        reason,
        notes,
        actor: currentUser?.name || 'Barthelemy MAPWABA NTORO',
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to apply manual status override');
    await fetchWorkspace();
    showToast(
      isEn
        ? `Manual status override applied to ${data.count} prospect(s) -> ${newStatus}.`
        : `Dérogation manuelle appliquée à ${data.count} dossier(s) -> ${newStatus}.`
    );
    return data;
  };

  const handleReleaseManualOverride = async (ref: string) => {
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
    await fetchWorkspace();
    showToast(
      isEn
        ? `Automated workflow resumed for ${ref}.`
        : `Workflow automatisé repris pour ${ref}.`
    );
    return data;
  };

  const handleToggleTask = async (id: number) => {
    await fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'toggle', id }),
    });
    await fetchWorkspace();
  };

  const handleResetTasks = async () => {
    await fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reset_all' }),
    });
    await fetchWorkspace();
    showToast(
      isEn
        ? 'All priority tasks have been reset.'
        : 'Toutes les tâches prioritaires ont été réinitialisées.'
    );
  };

  const handleAddProspect = async (data: any) => {
    await fetch('/api/prospects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    await fetchWorkspace();
    showToast(
      isEn
        ? `Prospect ${data.full_name} added to pipeline.`
        : `Prospect ${data.full_name} ajouté au pipeline.`
    );
  };

  const handleMoveProspect = async (id: number, stage: string) => {
    const res = await fetch('/api/prospects', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, stage }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const missing = json.missingConditions ? ` Missing: ${json.missingConditions.join(', ')}` : '';
      showToast((json.error || 'Failed to update prospect stage.') + missing);
      return;
    }
    await fetchWorkspace();
    showToast(
      isEn
        ? 'Prospect stage updated in Kanban pipeline.'
        : 'Stade du prospect mis à jour dans le pipeline Kanban.'
    );
  };

  const handleCreateCandidat = async (data: any) => {
    try {
      const activeEmail =
        currentUser?.email ||
        (currentUser?.email || 'bmapwabantoro@liecconsulting.com');

      const res = await fetch('/api/candidats', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-email': activeEmail,
        },
        body: JSON.stringify(data),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        await fetchWorkspace(activeEmail);
        if (json.ref) setSelectedCandidatRef(json.ref);
        showToast(
          isEn
            ? `New candidate file ${json.ref} created.`
            : `Nouveau dossier candidat ${json.ref} créé.`
        );
      } else {
        showToast(
          json.error ||
            json.message ||
            (isEn ? 'Error creating candidate file.' : 'Erreur création dossier candidat.')
        );
      }
    } catch (err: any) {
      showToast(
        err?.message ||
          (isEn ? 'Error creating candidate file.' : 'Erreur création dossier candidat.')
      );
    }
  };

  const handleAddCandidatNote = async (ref: string, text: string) => {
    await fetch('/api/candidats', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref, action: 'add_note', text }),
    });
    await fetchWorkspace();
    showToast(
      isEn
        ? 'Observation recorded in pedagogical journal.'
        : 'Observation enregistrée dans le journal pédagogique.'
    );
  };

  const handleAddCandidatVoeu = async (ref: string, data: any) => {
    await fetch('/api/candidats', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref, action: 'add_voeu', ...data }),
    });
    await fetchWorkspace();
    showToast(
      isEn
        ? `New academic choice added for ${ref}.`
        : `Nouveau vœu académique ajouté pour ${ref}.`
    );
  };

  const handleAdvanceCandidatJalon = async (ref: string, jalonNum: number) => {
    await fetch('/api/candidats', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref, action: 'advance_jalon', jalonNum }),
    });
    await fetchWorkspace();
    showToast(
      isEn
        ? `Milestone ${jalonNum} updated for file ${ref}.`
        : `Jalon ${jalonNum} mis à jour pour le dossier ${ref}.`
    );
  };

  const handleToggleCandidatPiece = async (ref: string, index: number) => {
    await fetch('/api/candidats', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref, action: 'toggle_piece', index }),
    });
    await fetchWorkspace();
    showToast(
      isEn
        ? 'Supporting document status updated.'
        : 'Statut de la pièce justificative mis à jour.'
    );
  };

  const handleCreateAvi = async (data: any) => {
    const activeEmail =
      currentUser?.email || 'bmapwabantoro@liecconsulting.com';

    const res = await fetch('/api/avi', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-email': activeEmail,
      },
      body: JSON.stringify(data),
    });
    if (res.ok) {
      const json = await res.json();
      await fetchWorkspace();
      showToast(
        isEn
          ? `Parent AVI application ${json.ref} successfully registered.`
          : `Demande AVI ${json.ref} enregistrée avec succès (150 € d'intérêt récupérés).`
      );
    } else {
      const err = await res.json();
      showToast(err.message || err.error || 'Erreur soumission AVI (403)');
    }
  };


  // Cross-session & background arrival sync: refresh workspace counters on tab focus / visibility return
  useEffect(() => {
    if (!isAuthenticated || !currentUser?.email) return;
    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        fetchWorkspace(currentUser.email);
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    const syncInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        fetchWorkspace(currentUser.email);
      }
    }, 60000);
    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      clearInterval(syncInterval);
    };
  }, [isAuthenticated, currentUser?.email, fetchWorkspace]);

  const moduleCounters = useMemo<ModuleCounters>(() => {
    if (serverModuleCounters) return serverModuleCounters;
    return computeModuleCounters({
      demandes,
      prospects,
      candidats,
      accommodationRequests,
    });
  }, [serverModuleCounters, demandes, prospects, candidats, accommodationRequests]);

  const activeStaffList = useMemo(() => {
    return (users || [])
      .filter((u) => u.active !== false && (u.name || u.email))
      .map((u) => ({
        name: u.name || u.email,
        email: u.email,
        role: u.role || 'staff',
        title: u.title || `${u.business_profile || 'Secretary'} Staff`,
      }));
  }, [users]);

  const notificationsList = useMemo(() => {
    const list: {
      id: string;
      title: string;
      desc: string;
      time: string;
      tab: NavTab;
      moduleLabel: string;
      recordRef?: string;
    }[] = [];

    // 0. From W3 Centralized Payment Evidence & Validation events
    (paymentNotifications || []).forEach((pn) => {
      list.push({
        id: pn.id,
        title: pn.title,
        desc: pn.description,
        time: pn.timestamp ? new Date(pn.timestamp).toLocaleString() : (isEn ? 'Recent' : 'Récent'),
        tab: 'services',
        moduleLabel: isEn ? 'Payment Validation' : 'Validation Paiement',
        recordRef: pn.entity_ref,
      });
    });

    // 1. From recent incoming applications
    (demandes || []).slice(0, 8).forEach((d) => {
      const refStr = d.ref || `DEM-${d.id}`;
      list.push({
        id: `demande-${d.id || refStr}`,
        title: isEn
          ? `Application Received (#${refStr})`
          : `Demande reçue (#${refStr})`,
        desc: isEn
          ? `${d.full_name || 'Candidate'} submitted application for ${d.program || 'partner school'}. Intended intake: ${d.expected_start || 'September 2026'}. Status: ${d.status || 'new'}.`
          : `${d.full_name || 'Candidat'} a soumis une candidature pour ${d.program || 'école partenaire'}. Rentrée visée : ${d.expected_start || 'Septembre 2026'}. Statut : ${d.status || 'nouvelle'}.`,
        time: d.created_at ? new Date(d.created_at).toLocaleString() : (isEn ? 'Recent' : 'Récent'),
        tab: 'demandes',
        moduleLabel: isEn ? 'Received Applications' : 'Demandes reçues',
        recordRef: refStr,
      });
    });

    // 2. From candidate procedures
    (candidats || []).slice(0, 6).forEach((c) => {
      const refStr = c.ref || `CAN-${c.id}`;
      list.push({
        id: `candidat-${c.id || refStr}`,
        title: isEn
          ? `Candidate Milestone: ${c.full_name || 'Candidate'} (#${refStr})`
          : `Jalon Candidat : ${c.full_name || 'Candidat'} (#${refStr})`,
        desc: isEn
          ? `Procedure status: ${c.procedure_status || c.admission_status || 'In Progress'}. Campus France file tracked. Academic year: ${c.academic_year || '2026-2027'}.`
          : `Statut de procédure : ${c.procedure_status || c.admission_status || 'En cours'}. Dossier Campus France suivi. Année académique : ${c.academic_year || '2026-2027'}.`,
        time: c.created_at ? new Date(c.created_at).toLocaleString() : (isEn ? 'Recent' : 'Récent'),
        tab: 'candidats',
        moduleLabel: isEn ? 'Candidate Files' : 'Dossiers Candidats',
        recordRef: refStr,
      });
    });

    // 3. From AVI requests
    (aviRequests || []).slice(0, 5).forEach((a) => {
      const refStr = a.ref || `AVI-${a.id}`;
      list.push({
        id: `avi-${a.id || refStr}`,
        title: isEn
          ? `AVI Desk: ${a.student_name || 'Student'} (#${refStr})`
          : `Guichet AVI : ${a.student_name || 'Étudiant'} (#${refStr})`,
        desc: isEn
          ? `Tier: ${a.tier || 'YIMMILINE Classique'}. Amount: €${a.amount || '7500'}. Status: ${a.status || 'pending'}.`
          : `Formule : ${a.tier || 'YIMMILINE Classique'}. Montant : €${a.amount || '7500'}. Statut : ${a.status || 'en attente'}.`,
        time: a.created_at ? new Date(a.created_at).toLocaleString() : (isEn ? 'Recent' : 'Récent'),
        tab: 'services',
        moduleLabel: isEn ? 'AVI Financing Desk' : 'Guichet Financement AVI',
        recordRef: refStr,
      });
    });

    // 4. From system audit logs
    (auditLogs || []).slice(0, 5).forEach((l, idx) => {
      list.push({
        id: `audit-${l.id || idx}`,
        title: translateAuditAction(l.action, isEn) || (isEn ? 'Security Audit Log' : 'Journal de sécurité'),
        desc: `${l.actor ? l.actor + ' — ' : ''}${l.details || l.entity_ref || ''}`,
        time: l.created_at ? new Date(l.created_at).toLocaleString() : (isEn ? 'Recent' : 'Récent'),
        tab: 'parametres',
        moduleLabel: isEn ? 'Security Audit' : 'Sécurité & Audit',
      });
    });

    return list;
  }, [demandes, candidats, aviRequests, auditLogs, paymentNotifications, isEn]);

  const unreadNotificationsCount = useMemo(() => {
    return notificationsList.filter((n) => !readNotificationIds.includes(n.id)).length;
  }, [notificationsList, readNotificationIds]);

  const handleOpenNotification = async (n: any) => {
    setSelectedNotificationModal(n);
    if (!readNotificationIds.includes(n.id)) {
      setReadNotificationIds((prev) => [...prev, n.id]);
      try {
        const activeEmail = currentUser?.email || 'bmapwabantoro@liecconsulting.com';
        await fetch('/api/notifications', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: activeEmail,
            user_email: activeEmail,
            notification_id: n.id,
          }),
        });
      } catch (e) {
        console.error('Failed to save notification read status:', e);
      }
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    const allIds = notificationsList.map((n) => n.id);
    setReadNotificationIds(allIds);
    try {
      const activeEmail = currentUser?.email || 'bmapwabantoro@liecconsulting.com';
      await fetch('/api/notifications', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: activeEmail,
          user_email: activeEmail,
          notification_ids: allIds,
        }),
      });
      showToast(isEn ? 'All notifications marked as read' : 'Toutes les notifications sont marquées comme lues');
    } catch (e) {
      console.error('Failed to mark all read:', e);
    }
  };

  const platformItems: {
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: 'mint' | 'gold';
  }[] = [
    { id: 'overview', label: tabLabels.overview, icon: LayoutGrid },
    {
      id: 'demandes',
      label: tabLabels.demandes,
      icon: Inbox,
      badge: moduleCounters.demandes > 0 ? moduleCounters.demandes : undefined,
      badgeTone: 'mint',
    },
    {
      id: 'prospects',
      label: tabLabels.prospects,
      icon: Contact,
      badge: moduleCounters.prospects > 0 ? moduleCounters.prospects : undefined,
      badgeTone: 'mint',
    },
    {
      id: 'candidats',
      label: tabLabels.candidats,
      icon: GraduationCap,
      badge: moduleCounters.candidats > 0 ? moduleCounters.candidats : undefined,
      badgeTone: 'mint',
    },
    {
      id: 'prepa',
      label: tabLabels.prepa,
      icon: CheckSquare,
      badge: prepaCohorts.length > 0 ? prepaCohorts.length : undefined,
      badgeTone: 'gold',
    },
    { id: 'services', label: tabLabels.services, icon: Share2 },
    {
      id: 'accommodation',
      label: tabLabels.accommodation,
      icon: Home,
      badge: moduleCounters.accommodation > 0 ? moduleCounters.accommodation : undefined,
      badgeTone: 'mint',
    },
    { id: 'programme_reports', label: tabLabels.programme_reports, icon: TrendingUp },
    {
      id: 'contenus',
      label: tabLabels.contenus,
      icon: FileText,
      badge: moduleCounters.contenus > 0 ? moduleCounters.contenus : undefined,
      badgeTone: 'mint',
    },
    { id: 'rapports', label: tabLabels.rapports, icon: BarChart3 },
  ];

  const configItems: {
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    {
      id: 'notifications',
      label: tabLabels.notifications,
      icon: Bell,
      badge: unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined,
    },
    { id: 'parametres', label: tabLabels.parametres, icon: SlidersHorizontal },
    { id: 'aide', label: tabLabels.aide, icon: HelpCircle },
  ];

  if (checkingAuth || !isAuthenticated) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#f6f9fc] p-6 text-center">
        <div className="flex items-center gap-3 mb-6">
          <img
            src="/logo_LIEC.jpeg"
            alt="LIEC Logo"
            className="h-12 w-12 rounded-2xl object-contain shadow-md bg-white p-1 border border-slate-200"
          />
          <div className="text-left">
            <div className="text-xl font-extrabold tracking-tight text-[#092342]">LIEC Heav’n</div>
            <div className="text-xs font-semibold text-slate-500">Education Management Workspace</div>
          </div>
        </div>
        <div className="h-8 w-8 rounded-full border-3 border-[#0c685a] border-t-transparent animate-spin mb-4" />
        <p className="text-xs font-extrabold text-slate-600">
          {isEn
            ? 'Enforcing staff security session & permissions...'
            : 'Vérification de la session sécurisée et des permissions...'}
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#f6f9fc] text-[#092342]">
      {/* Left Sidebar (Desktop + Mobile Drawer) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[242px] ${
          navPinned ? 'lg:w-[242px]' : 'lg:w-[72px]'
        } bg-white border-r border-[#e6eef6] flex flex-col justify-between transition-all duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className={`${navPinned ? 'p-4' : 'p-4 lg:px-2 lg:py-4'} space-y-6 overflow-y-auto`}>
          {/* Top Brand Logo, Role Pill & Pin/Unpin Control */}
          <div className={`flex items-center ${navPinned ? 'justify-between px-1' : 'justify-between lg:flex-col lg:gap-2 lg:px-0'} pt-0.5`}>
            <button
              onClick={() => {
                setActiveTab('overview');
                setMobileMenuOpen(false);
              }}
              title="LIEC Heav'n Workspace"
              className="flex items-center gap-2.5 text-left group"
            >
              <img
                src="/logo_LIEC.jpeg"
                alt="LIEC Logo"
                className="h-9 w-9 rounded-xl object-contain shadow-xs bg-white p-0.5 border border-slate-200 dark:border-slate-700 group-hover:opacity-90 transition shrink-0"
              />
              <div className={`leading-tight ${!navPinned ? 'lg:hidden' : ''}`} title="LIEC Heav'n Workspace">
                <div className="text-[13px] font-extrabold tracking-tight text-[#092342] dark:text-white">
                  LIEC Heav’n
                </div>
                <div className="text-[10px] font-medium text-slate-500 mt-0.5">
                  Workspace
                </div>
                <span className="sr-only">LIEC Heav'n Worskpace</span>
              </div>
            </button>

            <div className="flex items-center gap-1.5">
              <span className={`rounded-full bg-[#d8f6ea] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#0c685a] ${!navPinned ? 'lg:hidden' : ''}`}>
                {rolePreview === 'avi' ? 'AVI OFF.' : rolePreview === 'secretary' ? 'SECRETARY' : 'ADMIN'}
              </span>
              <button
                type="button"
                onClick={toggleNavPinned}
                title={
                  navPinned
                    ? isEn ? 'Unpin navigator (collapse to icon rail)' : 'Détacher le menu (réduire en icônes)'
                    : isEn ? 'Pin navigator (expand)' : 'Épingler le menu (déplier)'
                }
                aria-label={navPinned ? 'Unpin navigator' : 'Pin navigator'}
                aria-pressed={navPinned}
                data-testid="nav-pin-toggle"
                className="hidden lg:inline-flex items-center justify-center h-7 w-7 rounded-lg text-slate-500 hover:bg-slate-100/80 hover:text-[#092342] transition cursor-pointer shrink-0"
              >
                {navPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* PLATFORM Section */}
          <div>
            <div className={`px-2.5 mb-2 text-[10px] font-extrabold uppercase tracking-widest text-slate-500 ${!navPinned ? 'lg:hidden' : ''}`}>
              {isEn ? 'PLATFORM' : 'PLATEFORME'}
            </div>
            <nav className="space-y-1">
              {platformItems.filter((item) => isNavVisible(item.id)).map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    title={item.label}
                    className={`relative w-full rounded-xl ${
                      navPinned ? 'px-3 justify-between' : 'px-3 lg:px-0 justify-between lg:justify-center'
                    } py-2.5 text-xs font-bold flex items-center transition ${
                      active
                        ? 'bg-[#d5f0e8] text-[#0c685a] font-extrabold'
                        : 'text-[#092342] hover:bg-slate-100/80'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#0c685a]' : 'text-slate-600'
                        }`}
                      />
                      <span className={!navPinned ? 'lg:hidden' : ''}>{item.label}</span>
                    </div>

                    {item.badge !== undefined && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold leading-none ${
                          !navPinned ? 'lg:hidden' : ''
                        } ${
                          item.badgeTone === 'gold'
                            ? 'bg-[#fde6b8] text-[#784e06]'
                            : 'bg-[#6ee7b7] text-[#064e3b]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <hr className="border-[#eef3f8]" />

          {/* CONFIGURATION Section */}
          <div>
            <div className={`px-2.5 mb-2 text-[10px] font-extrabold uppercase tracking-widest text-slate-500 ${!navPinned ? 'lg:hidden' : ''}`}>
              {isEn ? 'CONFIGURATION' : 'CONFIGURATION'}
            </div>
            <nav className="space-y-1">
              {configItems.filter((item) => isNavVisible(item.id)).map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    title={item.label}
                    className={`relative w-full rounded-xl ${
                      navPinned ? 'px-3 justify-between' : 'px-3 lg:px-0 justify-between lg:justify-center'
                    } py-2.5 text-xs font-bold flex items-center transition ${
                      active
                        ? 'bg-[#d5f0e8] text-[#0c685a] font-extrabold'
                        : 'text-[#092342] hover:bg-slate-100/80'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#0c685a]' : 'text-slate-600'
                        }`}
                      />
                      <span className={!navPinned ? 'lg:hidden' : ''}>{item.label}</span>
                    </div>
                    {item.badge !== undefined && (
                      <span className={`rounded-full bg-[#ccf5e5] px-2 py-0.5 text-[10px] font-extrabold text-[#0c685a] leading-none ${!navPinned ? 'lg:hidden' : ''}`}>
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* LIVE USER PRESENCE Section (Directly below Help, Support & Knowledge Base) */}
          <div className={`pt-2 ${!navPinned ? 'lg:hidden' : ''}`}>
            <div className="px-2.5 mb-2.5 flex items-center justify-between text-[10px] font-extrabold uppercase tracking-widest text-slate-500">
              <span className="flex items-center gap-1.5">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <span>{isEn ? 'LIVE PRESENCE' : 'PRÉSENCE EN DIRECT'}</span>
              </span>
              <span className="text-[9px] text-slate-400 font-bold">
                {connectedUsers.length} {isEn ? 'active' : 'actif(s)'}
              </span>
            </div>

            <div className="space-y-1.5 px-1">
              {connectedUsers.length > 0 ? (
                connectedUsers.map((u, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="relative shrink-0">
                        <UserAvatar
                          userId={u.id ?? u.user_id}
                          name={u.name}
                          initials={u.initials}
                          hasAvatar={Boolean(u.has_avatar)}
                          avatarVersion={u.avatar_updated_at}
                          size="sm"
                        />
                        {u.status === 'online' ? (
                          <span
                            className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5"
                            title="Active"
                          >
                            <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500 border border-white" />
                          </span>
                        ) : (
                          <span
                            className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-white bg-amber-400"
                            title="Idle / Away"
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-extrabold text-[#092342] text-[11px] truncate" title={u.name}>
                          {u.name}
                        </div>
                        <div className="text-[9.5px] text-slate-400 truncate">
                          {u.role} {u.activity ? `• ${u.activity}` : ''}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full ${
                        u.status === 'idle'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {u.status === 'idle' ? (isEn ? 'Idle' : 'Inactif') : (isEn ? 'Online' : 'En ligne')}
                    </span>
                  </div>
                ))
              ) : (
                <div className="p-2 rounded-xl bg-slate-50 text-[10.5px] text-slate-400 text-center">
                  {isEn ? 'No other active users' : 'Aucun autre utilisateur'}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom User Profile Box */}
        <div className={`${navPinned ? 'p-3' : 'p-3 lg:p-2'} border-t border-[#eef3f8]`}>
          <div className={`rounded-2xl border border-[#e6eef6] bg-[#f8fbff] ${navPinned ? 'p-2.5 justify-between' : 'p-2.5 lg:p-1.5 lg:flex-col lg:justify-center'} flex items-center gap-2`}>
            <div className="flex items-center gap-2.5 min-w-0">
              <UserAvatar
                userId={currentUser?.id}
                name={currentUser?.name}
                initials={currentUser?.initials}
                hasAvatar={userAvatarState.has_avatar}
                avatarVersion={userAvatarState.avatar_updated_at}
                size="md"
              />
              <div className={`min-w-0 ${!navPinned ? 'lg:hidden' : ''}`}>
                <div className="text-xs font-extrabold text-[#092342] truncate">
                  {currentUser?.name || currentUser?.email || ''}
                </div>
                <div className="text-[10.5px] text-slate-500 truncate">
                  {currentUser?.email ||
                    (rolePreview === 'secretary'
                      ? isEn ? 'Secretary (Orientation)' : 'Secrétaire Orientation'
                      : rolePreview === 'avi'
                      ? isEn ? 'AVI Officer (Financing)' : 'Officier Financement AVI'
                      : isEn ? 'Administrator / Senior Advisor' : 'Administrateur / Conseillère Senior')}
                </div>
              </div>
            </div>

            <button
              onClick={() => performLogout()}
              title={isEn ? 'Log out' : 'Se déconnecter'}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-[#092342] transition shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="h-16 bg-white border-b border-[#e6eef6] px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          {/* Left Breadcrumb & Mobile Menu Toggle */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <div className="flex items-center gap-1.5 text-xs">
              <span
                onClick={() => setActiveTab('overview')}
                className="text-slate-500 font-medium cursor-pointer hover:text-[#092342]"
              >
                LIEC Admin
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-extrabold text-[#092342]">
                {tabLabels[activeTab]}
              </span>
            </div>
          </div>

          {/* Center Global Search Bar */}
          <div className="hidden md:flex items-center flex-1 max-w-md mx-4">
            <div className="relative w-full">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="global-search-input"
                type="text"
                value={globalSearch}
                onChange={(e) => {
                  setGlobalSearch(e.target.value);
                  if (e.target.value.trim().length > 1 && activeTab === 'overview') {
                    setActiveTab('demandes');
                  }
                }}
                placeholder={isEn ? 'Search candidate, file reference, school...' : 'Rechercher un candidat, un dossier, un...'}
                className="w-full rounded-xl bg-[#f1f6fb] pl-9 pr-12 py-2 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0c685a]/20"
              />
              <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-600">
                ⌘K
              </kbd>
            </div>
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-2.5">


            {/* Role Management Dropdown / Tab - EXCLUSIVELY for Administrator */}
            {userRole === 'admin' && (
              <div className="flex items-center gap-1.5 rounded-xl border border-[#bbf0df] bg-[#eefaf6] px-2.5 py-1 shadow-xs">
                <span className="text-[11px] font-extrabold text-[#0c685a] flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#0c685a]" />
                  <span className="hidden sm:inline">{isEn ? 'Role Mode:' : 'Gestion de rôles :'}</span>
                </span>
                <select
                  value={rolePreview}
                  onChange={(e) => handleRoleChange(e.target.value as 'admin' | 'secretary' | 'avi')}
                  aria-label="Gestion de rôles"
                  className="rounded-lg border border-[#ccece2] bg-white px-2 py-1 text-xs font-extrabold text-[#092342] focus:outline-none cursor-pointer"
                >
                  <option value="admin">{isEn ? '👑 Administrator (All Roles)' : '👑 Administrateur (Tous les rôles)'}</option>
                  <option value="secretary">{isEn ? '📋 Secretary (Restricted)' : '📋 Secrétaire (Accès Restreint)'}</option>
                  <option value="avi">{isEn ? '✈️ AVI Officer (Desk & Stats)' : '✈️ Officier AVI (Guichet & Stats)'}</option>
                </select>
              </div>
            )}

            {/* Cohort Pill Selector */}
            <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-[#f1f6fb] px-3 py-1.5 text-xs font-bold text-[#092342] border border-[#e6eef6]">
              <Calendar className="w-3.5 h-3.5 text-[#0c685a]" />
              <select
                value={selectedIntakeHeader}
                onChange={(e) => setSelectedIntakeHeader(e.target.value)}
                className="bg-transparent font-extrabold text-[#092342] focus:outline-none cursor-pointer"
                aria-label="Academic Intake Selector"
              >
                {ACADEMIC_INTAKE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {isEn ? opt.labelEn : opt.labelFr}
                  </option>
                ))}
              </select>
            </div>

            {/* Light / Dark Mode Toggle */}
            <button
              onClick={toggleDarkMode}
              title={
                darkMode
                  ? isEn ? 'Switch to Light mode' : 'Passer en mode clair'
                  : isEn ? 'Switch to Dark mode' : 'Passer en mode sombre'
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6eef6] bg-[#f1f6fb] hover:bg-slate-200/70 px-3 py-2 text-xs font-extrabold text-[#092342] transition cursor-pointer"
            >
              {darkMode ? (
                <>
                  <Sun className="w-4 h-4 text-[#f4be37]" />
                  <span className="hidden md:inline">{isEn ? 'Light' : 'Clair'}</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-[#092342]" />
                  <span className="hidden md:inline">{isEn ? 'Dark' : 'Sombre'}</span>
                </>
              )}
            </button>

            {/* Notification Bell */}
            <button
              onClick={() => setActiveTab('notifications')}
              title={isEn ? 'Notifications' : 'Notifications'}
              className="relative h-9 w-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-[#092342] transition cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-black text-white">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            {/* Public Portal Button */}
            <button
              onClick={() => setActiveTab('contenus')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#092342] hover:bg-[#12365a] text-white px-3.5 py-2 text-xs font-bold shadow-xs transition cursor-pointer"
            >
              <span>{isEn ? 'View Public Site' : 'Voir le site public'}</span>
              <ExternalLink className="w-3 h-3" />
            </button>

            {/* User Avatar Circle */}
            <button
              onClick={() => setShowProfileModal(true)}
              title={isEn ? 'View Profile & Session' : 'Voir mon profil'}
              data-testid="top-right-profile-button"
              className="rounded-full hover:opacity-90 transition shrink-0 cursor-pointer shadow-xs"
            >
              <UserAvatar
                userId={currentUser?.id}
                name={currentUser?.name}
                initials={currentUser?.initials}
                hasAvatar={userAvatarState.has_avatar}
                avatarVersion={userAvatarState.avatar_updated_at}
                size="md"
              />
            </button>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 px-4 sm:px-6 pt-3 pb-8 max-w-[1540px] w-full mx-auto">
          {loading ? (
            <div className="rounded-2xl border border-[#e6eef6] bg-white p-12 text-center space-y-3">
              <div className="h-8 w-8 rounded-full border-2 border-[#0c685a] border-t-transparent animate-spin mx-auto" />
              <p className="text-xs font-bold text-slate-500">
                {isEn
                  ? 'Loading LIEC Education PostgreSQL database...'
                  : 'Chargement des données PostgreSQL LIEC Education...'}
              </p>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewScreen
                  demandes={demandes}
                  priorityTasks={priorityTasks}
                  candidats={candidats}
                  prospects={prospects}
                  prepaCohorts={prepaCohorts}
                  aviRequests={aviRequests}
                  accommodationRequests={accommodationRequests}
                  selectedIntake={selectedIntakeHeader}
                  onSelectIntake={(intakeId) => setSelectedIntakeHeader(intakeId)}
                  userName={currentUser?.name || currentUser?.email || ''}
                  currentUser={currentUser}
                  onNavigate={(tab) => setActiveTab(tab as NavTab)}
                  onOpenNewDemande={() => {
                    if (rolePreview === 'avi') return;
                    setShowNewDemandeModal(true);
                  }}
                  onSelectDemande={(ref) => setSelectedDemandeRef(ref)}
                  onToggleTask={handleToggleTask}
                  onResetTasks={handleResetTasks}
                  onNotify={showToast}
                  onRefresh={fetchWorkspace}
                  lang={lang}
                  userRole={rolePreview}
                />
              )}

              {activeTab === 'demandes' && (
                <ErrorBoundary fallbackTitle={isEn ? 'Error loading Received Applications' : "Erreur d'affichage des Demandes reçues"} onReset={fetchWorkspace}>
                  <DemandesScreen
                    demandes={demandes}
                    demandeNotes={demandeNotes}
                    selectedRef={selectedDemandeRef}
                    onSelectRef={setSelectedDemandeRef}
                    onOpenNewDemande={() => setShowNewDemandeModal(true)}
                    onAddNote={handleAddDemandeNote}
                    onUpdateStatus={handleUpdateDemandeStatus}
                    onConvertCandidat={handleConvertDemandeToCandidat}
                    onArchiveDemande={handleArchiveDemande}
                    onDeleteDemande={handleDeleteDemandePermanent}
                    onOpenStudentDossier={async (dem: any) => {
                      if (!dem) return;
                      const match = (candidats || []).find((c: any) =>
                        (c.ref && dem.candidat_ref && c.ref === dem.candidat_ref) ||
                        (c.email && dem.email && c.email.trim().toLowerCase() === dem.email.trim().toLowerCase()) ||
                        (c.full_name && dem.full_name && c.full_name.trim().toLowerCase() === dem.full_name.trim().toLowerCase())
                      );
                      if (match) {
                        setSelectedCandidatRef(match.ref);
                        setActiveTab('candidats');
                        showToast(isEn ? `Opening student record for ${match.full_name}...` : `Ouverture du dossier étudiant pour ${match.full_name}...`);
                      } else {
                        await handleConvertDemandeToCandidat(dem.ref);
                      }
                    }}
                    staffList={activeStaffList}
                    currentUser={currentUser}
                    userRole={rolePreview}
                    onAssignAdvisorBulk={handleAssignAdvisorBulk}
                    onManualStatusOverrideBulk={handleManualStatusOverrideBulk}
                    onResumeAutomatedWorkflow={handleReleaseManualOverride}
                    onRefresh={fetchWorkspace}
                    onNotify={showToast}
                    lang={lang}
                  />
                </ErrorBoundary>
              )}

              {activeTab === 'prospects' && (
                <ErrorBoundary
                  fallbackTitle={isEn ? 'Error loading Prospects CRM' : "Erreur d'affichage du CRM Prospects"}
                  onReset={fetchWorkspace}
                >
                  <ProspectsScreen
                    prospects={prospects}
                    staffList={activeStaffList}
                    currentUser={currentUser}
                    userRole={rolePreview}
                    onAddProspect={handleAddProspect}
                    onMoveProspect={handleMoveProspect}
                    onRefresh={fetchWorkspace}
                    onNotify={showToast}
                    lang={lang}
                  />
                </ErrorBoundary>
              )}

              {activeTab === 'candidats' && (
                <ErrorBoundary
                  fallbackTitle={isEn ? 'Error loading Candidate Files' : "Erreur d'affichage des Dossiers Candidats"}
                  onReset={fetchWorkspace}
                >
                  <CandidatsScreen
                    candidats={candidats}
                    selectedRef={selectedCandidatRef}
                    onSelectRef={(r) => {
                      setSelectedCandidatRef(r);
                      setIsRecordEditing(false);
                    }}
                    onCreateCandidat={handleCreateCandidat}
                    onAddNote={handleAddCandidatNote}
                    onAddVoeu={handleAddCandidatVoeu}
                    onAdvanceJalon={handleAdvanceCandidatJalon}
                    onTogglePiece={handleToggleCandidatPiece}
                    onNotify={showToast}
                    lang={lang}
                    aviRequests={aviRequests}
                    accommodationRequests={accommodationRequests}
                    currentRole={rolePreview}
                    currentUser={currentUser}
                    onRefresh={fetchWorkspace}
                    onOpenAviCreation={(studentRef) => {
                      setSelectedCandidatRef(studentRef);
                      setIsRecordEditing(false);
                      setActiveTab('services');
                    }}
                    onOpenAccommodationCreation={(studentRef) => {
                      setSelectedCandidatRef(studentRef);
                      setIsRecordEditing(false);
                      setActiveTab('accommodation');
                    }}
                    activeCollaborators={activeCollaborators}
                    onEditingChange={setIsRecordEditing}
                  />
                </ErrorBoundary>
              )}

              {activeTab === 'prepa' && (
                <PrepaScreen
                  cohorts={prepaCohorts}
                  onOpenNewDemande={() => setShowNewDemandeModal(true)}
                  onNotify={showToast}
                  lang={lang}
                />
              )}

              {activeTab === 'services' && (
                <ServicesAviScreen
                  aviRequests={aviRequests}
                  onCreateAvi={handleCreateAvi}
                  onNotify={showToast}
                  lang={lang}
                  currentRole={rolePreview}
                  parentStudentLinks={parentStudentLinks}
                  demandes={demandes}
                  candidats={candidats}
                />
              )}

              {activeTab === 'accommodation' && (
                <AccommodationScreen
                  accommodationRequests={accommodationRequests}
                  candidats={candidats}
                  currentRole={rolePreview}
                  currentUser={currentUser}
                  onRefresh={fetchWorkspace}
                  onSelectStudentRef={(ref) => {
                    setSelectedCandidatRef(ref);
                    setActiveTab('candidats');
                  }}
                  onNotify={showToast}
                  lang={lang}
                />
              )}

              {activeTab === 'programme_reports' && (
                <ProgrammeReportsScreen
                  currentUser={currentUser}
                  lang={lang}
                />
              )}

              {activeTab === 'contenus' && (
                <PublicPortalIntakeScreen
                  onOpenDemande={(ref) => {
                    setSelectedDemandeRef(ref);
                    setActiveTab('demandes');
                  }}
                  onNavigate={(tab) => setActiveTab(tab as NavTab)}
                  lang={lang}
                />
              )}

              {activeTab === 'rapports' && (
                <RapportsFinanceScreen
                  invoices={invoices}
                  candidats={candidats}
                  prepaPayments={prepaPayments}
                  prepaReceipts={prepaReceipts}
                  currentRole={rolePreview}
                  currentUser={currentUser}
                  onRefreshWorkspace={fetchWorkspace}
                  onNotify={showToast}
                  lang={lang}
                />
              )}

              {activeTab === 'parametres' && (
                <ParametresGovernanceScreen
                  auditLogs={auditLogs}
                  dbEngine={dbEngine}
                  lang={lang}
                  currentUser={currentUser}
                  rolePreview={rolePreview}
                  users={users}
                  roles={roles}
                  sessionTimeouts={sessionTimeouts}
                  onRefreshWorkspace={fetchWorkspace}
                  onToggleLanguage={toggleLanguage}
                />
              )}

              {activeTab === 'notifications' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h1 className="text-[28px] font-extrabold text-[#092342]">
                        {isEn
                          ? `Notification Center (${notificationsList.length})`
                          : `Centre de Notifications (${notificationsList.length})`}
                      </h1>
                      <p className="text-xs text-slate-500">
                        {unreadNotificationsCount > 0
                          ? (isEn ? `${unreadNotificationsCount} unread notification(s)` : `${unreadNotificationsCount} notification(s) non lue(s)`)
                          : (isEn ? 'All notifications read' : 'Toutes les notifications sont lues')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {unreadNotificationsCount > 0 && (
                        <button
                          onClick={handleMarkAllNotificationsRead}
                          className="rounded-xl border border-[#ccece2] bg-[#f0faf7] px-3.5 py-2 text-xs font-bold text-[#0c685a] hover:bg-[#e1f5ee] flex items-center gap-1.5 cursor-pointer shadow-xs transition"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Mark all as read' : 'Tout marquer comme lu'}</span>
                        </button>
                      )}
                      <button
                        onClick={() => fetchWorkspace()}
                        className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer shadow-xs transition"
                      >
                        <RotateCw className="w-3.5 h-3.5 text-slate-500" />
                        <span>{isEn ? 'Refresh' : 'Actualiser'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[#e6eef6] bg-white divide-y divide-slate-100 shadow-card">
                    {notificationsList.length === 0 ? (
                      <div className="p-12 text-center text-xs text-slate-400 space-y-2">
                        <Bell className="w-8 h-8 text-slate-300 mx-auto" />
                        <div className="font-bold text-slate-600">
                          {isEn ? 'No notifications yet' : 'Aucune notification pour le moment'}
                        </div>
                        <p className="max-w-md mx-auto text-slate-400">
                          {isEn
                            ? 'New incoming applications, student milestone progressions, and AVI transactions will be dynamically published here.'
                            : 'Les nouvelles candidatures, jalons étudiants et dossiers AVI apparaîtront ici en temps réel.'}
                        </p>
                      </div>
                    ) : (
                      notificationsList.map((n: any, idx: number) => {
                        const isRead = readNotificationIds.includes(n.id);
                        return (
                          <div
                            key={idx}
                            onClick={() => handleOpenNotification(n)}
                            className={`p-4 hover:bg-slate-50 cursor-pointer flex items-center justify-between gap-4 transition ${
                              isRead ? 'opacity-70 bg-white' : 'bg-[#f8fbfa]'
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${isRead ? 'bg-slate-300' : 'bg-[#0c685a]'}`} />
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-2">
                                  <span className={`text-xs ${isRead ? 'font-semibold text-slate-700' : 'font-extrabold text-[#092342]'}`}>
                                    {n.title}
                                  </span>
                                  {!isRead && (
                                    <span className="rounded-full bg-[#0c685a]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#0c685a]">
                                      {isEn ? 'New' : 'Nouveau'}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500">{n.desc}</div>
                              </div>
                            </div>
                            <span className="text-[11px] font-bold text-[#0c685a] shrink-0">
                              {n.time} →
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'aide' && (
                <KnowledgeBaseScreen
                  lang={lang}
                  currentRole={rolePreview}
                  onNavigate={(tab) => setActiveTab(tab as NavTab)}
                  onStartTour={() => setShowGuidedTour(true)}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Modal: New Application - Accessible only by Admin & Secretary */}
      {showNewDemandeModal && (rolePreview === 'admin' || rolePreview === 'secretary' || userRole === 'admin' || userRole === 'secretary') && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-elevated border border-slate-100 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-[#092342]">
                  {isEn ? 'Record a New Student Application' : 'Enregistrer une Nouvelle Demande'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isEn
                    ? 'Direct lead creation into the LIEC Education PostgreSQL database with parent linkage.'
                    : 'Création directe d’un lead dans la base PostgreSQL LIEC Education avec rattachement parent.'}
                </p>
              </div>
              <button
                onClick={() => setShowNewDemandeModal(false)}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleNewDemandeSubmit} className="space-y-4 text-xs">
              {/* Candidate Personal Details */}
              <div className="space-y-2.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0c685a] block">
                  {isEn ? '1. Candidate Information' : '1. Informations du Candidat'}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Candidate Full Name *' : 'Nom complet du candidat *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={newDemName}
                      onChange={(e) => setNewDemName(e.target.value)}
                      placeholder="Ex: Cédric Ilunga"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Email Address *' : 'Adresse e-mail *'}
                    </label>
                    <input
                      type="email"
                      required
                      value={newDemEmail}
                      onChange={(e) => setNewDemEmail(e.target.value)}
                      placeholder="cedric.ilunga@gmail.com"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span>{isEn ? 'Phone / WhatsApp *' : 'Téléphone / WhatsApp *'}</span>
                      <span className="text-[10px] text-slate-400 font-normal">
                        {newDemPhone.replace(/\D/g, '').length}/14 {isEn ? 'digits max' : 'chiffres max'}
                      </span>
                    </label>
                    <input
                      type="tel"
                      required
                      value={newDemPhone}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val.replace(/\D/g, '').length <= 14) {
                          setNewDemPhone(val);
                        }
                      }}
                      maxLength={18}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Gender *' : 'Sexe *'}
                    </label>
                    <select
                      value={newDemSexe}
                      onChange={(e) => setNewDemSexe(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 bg-white font-semibold"
                    >
                      <option value="Male">{isEn ? 'Male' : 'Masculin'}</option>
                      <option value="Female">{isEn ? 'Female' : 'Féminin'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Recruitment Country *' : 'Pays de recrutement *'}
                    </label>
                    <select
                      value={newDemCountry}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewDemCountry(val);
                        setNewDemCity(val === 'RDC' ? 'Kinshasa' : 'Brazzaville');
                        setNewDemPhone(val === 'RDC' ? '+243 ' : '+242 ');
                      }}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 bg-white font-semibold"
                    >
                      <option value="RDC">🇨🇩 RDC (Kinshasa / Lubumbashi / Goma)</option>
                      <option value="Congo-Brazzaville">
                        🇨🇬 Congo-Brazzaville (Brazzaville / Pointe-Noire)
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'City of Origin' : "Ville d'origine"}
                    </label>
                    <select
                      value={newDemCity}
                      onChange={(e) => setNewDemCity(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 bg-white"
                    >
                      {newDemCountry === 'RDC' ? (
                        <>
                          <option value="Kinshasa">Kinshasa</option>
                          <option value="Lubumbashi">Lubumbashi</option>
                          <option value="Goma">Goma</option>
                        </>
                      ) : (
                        <>
                          <option value="Brazzaville">Brazzaville</option>
                          <option value="Pointe-Noire">Pointe-Noire</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Study Destination' : "Destination d'études"}
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={isEn ? 'Lyon (Exclusive Destination)' : 'Lyon (Exclusivement)'}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-extrabold text-[#0c685a]"
                    />
                  </div>
                </div>
              </div>

              {/* Parent & Family Information Section (Requirements 1 & 2) */}
              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0c685a] block">
                  {isEn ? '2. Parent & Family Information' : '2. Informations du Parent & Famille'}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Parent Full Name' : 'Nom complet du parent'}
                    </label>
                    <input
                      type="text"
                      list="existing-parents-new-demande"
                      value={newDemParentName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewDemParentName(val);
                        const matched = parentStudentLinks.filter(
                          (l) => l.parent_name.toLowerCase().trim() === val.toLowerCase().trim()
                        );
                        if (matched.length === 1) {
                          if (!newDemName || newDemName === '') {
                            setNewDemName(matched[0].student_name);
                          }
                          if (matched[0].parent_phone && (!newDemParentPhone || newDemParentPhone === '')) {
                            setNewDemParentPhone(matched[0].parent_phone);
                          }
                        }
                      }}
                      placeholder={isEn ? 'e.g. Jean-Pierre Kabangele' : 'Ex: Jean-Pierre Kabangele'}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-semibold"
                    />
                    <datalist id="existing-parents-new-demande">
                      {Array.from(new Set(parentStudentLinks.map((l) => l.parent_name))).map((pName) => (
                        <option key={pName} value={pName} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span>{isEn ? 'Parent Phone Number' : 'Téléphone du parent'}</span>
                      <span className="text-[10px] text-slate-400 font-normal">
                        {newDemParentPhone.replace(/\D/g, '').length}/14 {isEn ? 'digits max' : 'chiffres max'}
                      </span>
                    </label>
                    <input
                      type="tel"
                      value={newDemParentPhone}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val.replace(/\D/g, '').length <= 14) {
                          setNewDemParentPhone(val);
                        }
                      }}
                      placeholder="+243 81 900 1234"
                      maxLength={18}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5"
                    />
                  </div>
                </div>
                {/* Multiple linked students selector */}
                {newDemParentName.trim() &&
                  parentStudentLinks.filter(
                    (l) => l.parent_name.toLowerCase().trim() === newDemParentName.toLowerCase().trim()
                  ).length > 1 && (
                    <div className="rounded-xl bg-teal-50 border border-teal-200 p-2.5 text-xs text-[#064e3b] space-y-1.5">
                      <span className="font-bold block">
                        {isEn
                          ? `Select applicant linked to ${newDemParentName}:`
                          : `Sélectionner le candidat lié à ${newDemParentName} :`}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {parentStudentLinks
                          .filter(
                            (l) =>
                              l.parent_name.toLowerCase().trim() === newDemParentName.toLowerCase().trim()
                          )
                          .map((l, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => {
                                setNewDemName(l.student_name);
                                if (l.parent_phone) setNewDemParentPhone(l.parent_phone);
                              }}
                              className={`px-2.5 py-1 rounded-lg border font-bold text-[11px] transition ${
                                newDemName === l.student_name
                                  ? 'bg-[#0c6358] text-white border-[#0c6358]'
                                  : 'bg-white text-[#092342] border-teal-200 hover:bg-teal-100'
                              }`}
                            >
                              ✓ {l.student_name} ({l.student_program || 'Dossier'})
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
              </div>

              {/* Academic Background & Activity Section (Requirements 1 & 2) */}
              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0c685a] block">
                  {isEn ? '3. Academic Background & Activity' : '3. Parcours Académique & Activité'}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Year of Graduation' : 'Année d’obtention diplôme'}
                    </label>
                    <select
                      value={newDemGraduationYear}
                      onChange={(e) => setNewDemGraduationYear(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 bg-white font-semibold"
                    >
                      {[2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015, 2014, 2013, 2012, 2011, 2010].map((yr) => (
                        <option key={yr} value={String(yr)}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span>{isEn ? 'Current Activity' : 'Activité actuelle'}</span>
                      <span className="text-[10px] text-slate-400 font-normal">{newDemCurrentActivity.length}/25</span>
                    </label>
                    <input
                      type="text"
                      maxLength={25}
                      value={newDemCurrentActivity}
                      onChange={(e) => setNewDemCurrentActivity(e.target.value.slice(0, 25))}
                      placeholder={isEn ? 'e.g. Student / Intern' : 'Ex: Étudiant / Stagiaire'}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span>{isEn ? 'Final Year Univ.' : 'Dernière année univ.'}</span>
                      <span className="text-[10px] text-slate-400 font-normal">max 4 {isEn ? 'digits' : 'chiffres'}</span>
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      value={newDemFinalYearUni}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, '').slice(0, 4);
                        setNewDemFinalYearUni(val);
                      }}
                      placeholder="2024"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-semibold"
                    />
                  </div>
                </div>
              </div>

              {/* Program & Budget */}
              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0c685a] block">
                  {isEn ? '4. Partner School & Budget' : '4. École Partenaire & Budget'}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Partner School in Lyon *' : 'École Partenaire à Lyon *'}
                    </label>
                    <select
                      value={newDemProgram}
                      onChange={(e) => {
                        setNewDemProgram(e.target.value);
                        setNewDemPole(`PREPA / ${e.target.value.split('—')[0]?.trim()}`);
                      }}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 bg-white font-semibold"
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
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Application Year *' : 'Année Académique *'}
                    </label>
                    <select
                      required
                      name="application_year"
                      value={newDemApplicationYear}
                      onChange={(e) => setNewDemApplicationYear(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 bg-white font-bold text-[#092342] focus:outline-none focus:ring-2 focus:ring-[#0c685a]/20 cursor-pointer"
                    >
                      {ACADEMIC_YEAR_OPTIONS.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isEn ? 'Guaranteed Annual Budget' : 'Budget annuel garanti'}
                    </label>
                    <input
                      type="text"
                      value={newDemBudget}
                      onChange={(e) => setNewDemBudget(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewDemandeModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-slate-600 hover:bg-slate-50 transition"
                >
                  {isEn ? 'Cancel' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDemande}
                  className="rounded-xl bg-[#0c6358] hover:bg-[#094e45] text-white px-5 py-2 font-extrabold shadow-sm transition disabled:opacity-50"
                >
                  {isSubmittingDemande
                    ? (isEn ? 'Creating...' : 'Création...')
                    : (isEn ? 'Create Application' : 'Créer la demande')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Authenticated User Profile */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-elevated border border-slate-100 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <UserAvatar
                  userId={currentUser?.id}
                  name={currentUser?.name}
                  initials={currentUser?.initials}
                  hasAvatar={userAvatarState.has_avatar}
                  avatarVersion={userAvatarState.avatar_updated_at}
                  size="md"
                />
                <div>
                  <h3 className="text-sm font-extrabold text-[#092342]">
                    {currentUser?.name || 'Barthelemy MAPWABA NTORO'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {currentUser?.email || 'bmapwabantoro@liecconsulting.com'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="edit-profile-photo-button"
                  onClick={() => {
                    setShowProfileModal(false);
                    setShowProfilePhotoModal(true);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-[#ccece2] bg-[#eefaf6] hover:bg-[#ddf5ec] text-[#0c685a] text-[11px] font-extrabold transition cursor-pointer"
                >
                  {isEn ? 'Edit Profile' : 'Modifier le profil'}
                </button>
                <button
                  onClick={() => setShowProfileModal(false)}
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-slate-200 bg-[#f8fbff] p-3 space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {isEn ? 'ACTIVE ROLE & PRIVILEGES' : 'RÔLE ACTIF & PRIVILÈGES'}
                </span>
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-[#092342]">
                    {userRole === 'admin'
                      ? isEn
                        ? '👑 Super Administrator (Full Matrix)'
                        : '👑 Super Administrateur (Matrice Complète)'
                      : userRole === 'secretary'
                      ? isEn
                        ? '📋 Orientation Secretary'
                        : '📋 Secrétaire Orientation'
                      : isEn
                      ? '✈️ AVI Officer'
                      : '✈️ Officier AVI'}
                  </span>
                  <span className="rounded-full bg-[#ccf5e5] px-2 py-0.5 text-[10px] font-extrabold text-[#0c685a]">
                    Active Session
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {isEn ? 'TECHNICAL ROLES & SCOPES' : 'RÔLES TECHNIQUES & PÉRIMÈTRE'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {['lh_admin', 'lh_intake', 'lh_finance', 'lh_governance'].map((roleKey) => (
                    <span
                      key={roleKey}
                      className="rounded-md bg-slate-100 px-2 py-0.5 text-[10.5px] font-mono font-semibold text-slate-700"
                    >
                      {roleKey}
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3 flex items-center justify-between text-slate-600">
                <span className="font-semibold">{isEn ? 'Database Engine' : 'Moteur de base de données'}</span>
                <span className="font-bold text-[#0c685a] flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#10b981]" />
                  Neon PostgreSQL
                </span>
              </div>

              {/* Password Expiry Policy A Status Card */}
              <div className="rounded-xl border border-slate-200 p-3 space-y-1.5 bg-[#fbfcfe]">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {isEn ? 'PASSWORD VALIDITY (POLICY A)' : 'VALIDITÉ DU MOT DE PASSE (POLITIQUE A)'}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                    currentUser?.passwordExpiryStatus === 'expired'
                      ? 'bg-red-100 text-red-700'
                      : currentUser?.passwordExpiryStatus === 'expiring_soon'
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}>
                    {currentUser?.passwordExpiryStatus === 'expired'
                      ? (isEn ? 'Expired' : 'Expiré')
                      : isEn
                      ? `${currentUser?.passwordDaysRemaining ?? 90}d remaining`
                      : `${currentUser?.passwordDaysRemaining ?? 90}j restants`}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 flex items-center justify-between">
                  <span>{isEn ? 'Policy Window:' : 'Cycle de validité :'} <strong>90 {isEn ? 'days' : 'jours'}</strong></span>
                  {currentUser?.passwordExpiresAt && (
                    <span className="text-slate-500 font-mono text-[10px]">
                      {new Date(currentUser.passwordExpiresAt).toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3 flex items-center justify-between gap-3">
              <button
                onClick={() => {
                  setShowProfileModal(false);
                  performLogout();
                }}
                className="rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 px-4 py-2 text-xs font-extrabold flex items-center gap-1.5 transition cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{isEn ? 'Sign Out' : 'Se déconnecter'}</span>
              </button>

              <button
                onClick={() => setShowProfileModal(false)}
                className="rounded-xl bg-[#092342] hover:bg-[#12365a] text-white px-5 py-2 text-xs font-extrabold transition cursor-pointer"
              >
                {isEn ? 'Done' : 'Terminer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showProfilePhotoModal && (
        <ProfilePhotoModal
          open={showProfilePhotoModal}
          onClose={() => setShowProfilePhotoModal(false)}
          user={
            currentUser
              ? {
                  id: currentUser.id,
                  name: currentUser.name,
                  email: currentUser.email,
                  initials: currentUser.initials,
                  has_avatar: userAvatarState.has_avatar,
                  avatar_updated_at: userAvatarState.avatar_updated_at,
                }
              : null
          }
          lang={lang}
          onAvatarUpdated={(next) => {
            setUserAvatarState(next);
            showToast(
              next.has_avatar
                ? isEn
                  ? 'Profile photo updated.'
                  : 'Photo de profil mise à jour.'
                : isEn
                ? 'Profile photo removed.'
                : 'Photo de profil supprimée.'
            );
          }}
        />
      )}

      {/* Session Inactivity Warning Modal (60s countdown) */}
      {showSessionWarning && isAuthenticated && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl space-y-5 border-2 border-amber-300 text-center animate-scaleUp">
            <div className="mx-auto h-16 w-16 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 animate-pulse">
              <Clock className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <span className="inline-block px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800">
                {isEn ? 'Security Notice • Session Timeout' : 'Alerte de Sécurité • Délai d’Inactivité'}
              </span>
              <h3 className="text-lg font-extrabold text-[#092342]">
                {isEn ? 'Session Expiring Soon' : 'Votre session va expirer'}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isEn
                  ? `No activity detected. In accordance with administrator security policy (${sessionTimeoutMinutes} min for your role), you will be logged out in:`
                  : `Aucune activité détectée. Conformément à la politique de sécurité fixée par l’administrateur (${sessionTimeoutMinutes} min pour votre rôle), vous serez déconnecté dans :`}
              </p>
            </div>

            {/* Countdown Display */}
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200">
              <div className="text-3xl font-black font-mono text-amber-700">
                00:{String(secondsRemaining).padStart(2, '0')}
              </div>
              <div className="text-[11px] font-bold text-amber-600 mt-1">
                {isEn ? 'seconds remaining' : 'secondes restantes'}
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleSessionTimeoutLogout}
                className="flex-1 py-3 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-extrabold transition cursor-pointer"
              >
                {isEn ? 'Log Out Now' : 'Se déconnecter'}
              </button>
              <button
                type="button"
                onClick={handleExtendSession}
                className="flex-1 py-3 px-4 rounded-xl bg-[#0c685a] hover:bg-[#094e45] text-white text-xs font-extrabold shadow-sm transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{isEn ? "I'm Still Here" : 'Rester connecté'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Notification Detail Modal */}
      {selectedNotificationModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold bg-[#e6f4f1] text-[#0c685a]">
                  {selectedNotificationModal.moduleLabel || 'LIEC Heav’n'}
                </div>
                <h3 className="text-base font-extrabold text-[#092342] leading-snug">
                  {selectedNotificationModal.title}
                </h3>
              </div>
              <button
                onClick={() => setSelectedNotificationModal(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 py-2">
              <div className="text-xs text-slate-400 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                <span>{selectedNotificationModal.time}</span>
              </div>
              <div className="text-sm text-slate-700 leading-relaxed bg-slate-50 p-4 rounded-xl border border-slate-100 break-words [overflow-wrap:anywhere] max-h-64 overflow-y-auto">
                {selectedNotificationModal.desc}
              </div>
              {selectedNotificationModal.recordRef && (
                <div className="text-xs font-mono font-bold text-slate-500 bg-white px-3 py-1.5 rounded-lg border border-slate-200 inline-block">
                  Ref: {selectedNotificationModal.recordRef}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <button
                onClick={() => setSelectedNotificationModal(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              >
                {isEn ? 'Close' : 'Fermer'}
              </button>
              <button
                onClick={() => {
                  const targetTab = selectedNotificationModal.tab;
                  setSelectedNotificationModal(null);
                  if (targetTab) {
                    setActiveTab(targetTab);
                  }
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-[#0c685a] hover:bg-[#095247] rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <span>{isEn ? 'Go to Record / Module' : 'Accéder au Dossier / Module'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Guided Tour Component */}
      <GuidedTour
        isOpen={showGuidedTour}
        onClose={() => setShowGuidedTour(false)}
        onNavigate={(tab) => setActiveTab(tab as NavTab)}
        lang={lang}
        userRole={rolePreview}
        userEmail={currentUser?.email}
      />

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-2xl bg-[#092342] text-white px-4 py-3 text-xs font-bold shadow-elevated border border-white/10 flex items-center gap-2.5">
          <span className="h-2 w-2 rounded-full bg-[#2dd4bf] shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
