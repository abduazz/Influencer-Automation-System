/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Sidebar from './components/Sidebar';
import DashboardView from './components/DashboardView';
import ExecutiveDashboardView from './components/ExecutiveDashboardView';
import TimelineView, { SlotScheduleUpdatePayload } from './components/TimelineView';
import BloggersView from './components/BloggersView';
import ReportsView from './components/ReportsView';
import ReportsFeedView from './components/ReportsFeedView';
import BloggerCabinetView from './components/BloggerCabinetView';
import AccessManagementView from './components/AccessManagementView';
import LogsView from './components/LogsView';
import LoginView from './components/LoginView';
import CodeViewer from './components/CodeViewer';
import KanbanView from './components/KanbanView';
import BloggerRequisitesView from './components/BloggerRequisitesView';
import BloggerRequisitesDirectoryView from './components/BloggerRequisitesDirectoryView';
import OneTimePaymentView from './components/OneTimePaymentView';
import OtherPaymentOrdersView from './components/OtherPaymentOrdersView';
import FinancierWorkspaceView from './components/FinancierWorkspaceView';
import { KanbanStage, BloggerRequisites, KanbanColumn, INITIAL_KANBAN_COLUMNS, OneTimePayment, OtherPaymentOrder } from './data/mockData';
import { Language, translations } from './translations';
import {
  fetchAllowedUsers,
  createAllowedUser,
  deleteAllowedUser,
  updateAllowedUser,
  fetchProjects,
  createProject,
  updateProject,
  deleteProject,
  fetchIntegrations,
  createIntegration,
  updateIntegration,
  deleteIntegration,
  updateIntegrationSlotSchedule,
  fetchReports,
  createReport,
  updateReport,
  deleteReport,
  fetchSubmissions,
  createSubmission,
  fetchKanbanColumns,
  saveKanbanColumns,
  clearKanbanStageApi,
  refreshIntegrationSubscribers,
  resetIntegrationSubscribersHistory,
  addIntegrationSubscriberHistory,
  submitBloggerRequisites,
  fetchBloggerRequisites,
  fetchBootstrapData,
  getInitialBootstrapData,
  saveBootstrapCache,
  clearBootstrapCache,
  BootstrapData,
  fetchSubdomains,
  createSubdomain,
  updateSubdomain,
  deleteSubdomain,
  moveProjectSubdomain,
  fetchAuthMe,
  LocalDevUser,
  migrateLegacySession,
  logoutApi,
  loginWithTelegramWebApp,
  setStoredAuthToken,
  setUnauthorizedHandler,
  fetchOneTimePayments,
  createOneTimePayment,
  updateOneTimePaymentStatus,
  fetchOtherPaymentOrders,
  createOtherPaymentOrder,
  updateOtherPaymentOrder,
  deleteOtherPaymentOrder,
  payOtherPaymentOrder,
} from './services/api';

import {
  Project,
  Integration,
  Report,
  BloggerSubmission,
  AllowedUser,
  SubdomainItem,
  INITIAL_ALLOWED_USERS
} from './data/mockData';

import { Info, HelpCircle, RefreshCw, FolderKanban, Kanban, FilePlus, FileText, UserSquare2, Shield, Terminal, LogOut, Users, Receipt, CheckCircle2, AlertCircle, X, ScrollText, CalendarClock, Loader2, Banknote, Wallet } from 'lucide-react';

function extractTelegramWebAppInitData(): string | null {
  if (typeof window === 'undefined') return null;
  const sdkInitData = (window as any).Telegram?.WebApp?.initData;
  if (typeof sdkInitData === 'string' && sdkInitData.trim() !== '') {
    return sdkInitData.trim();
  }
  const hash = window.location.hash ? window.location.hash.replace(/^#/, '') : '';
  if (hash) {
    const hashParams = new URLSearchParams(hash);
    const data = hashParams.get('tgWebAppData');
    if (data && data.trim() !== '') {
      return data.trim();
    }
  }
  const searchParams = new URLSearchParams(window.location.search);
  const queryData = searchParams.get('tgWebAppData');
  return queryData && queryData.trim() !== '' ? queryData.trim() : null;
}

function detectTelegramWebApp(): boolean {
  if (typeof window === 'undefined') return false;
  const searchParams = new URLSearchParams(window.location.search);
  const hash = window.location.hash ? window.location.hash.replace(/^#/, '') : '';
  const hashParams = hash ? new URLSearchParams(hash) : null;
  const tgWebApp = (window as any).Telegram?.WebApp;
  const sdkPlatform = tgWebApp?.platform;

  return (
    searchParams.has('tgWebAppPlatform') ||
    searchParams.has('tgWebAppVersion') ||
    searchParams.has('tgWebAppData') ||
    Boolean(hashParams?.has('tgWebAppPlatform')) ||
    Boolean(hashParams?.has('tgWebAppVersion')) ||
    Boolean(hashParams?.has('tgWebAppData')) ||
    (typeof sdkPlatform === 'string' && sdkPlatform !== '' && sdkPlatform !== 'unknown') ||
    Boolean(extractTelegramWebAppInitData())
  );
}

export default function App() {
  // Synchronous instant bootstrap cache (HTML preload or localStorage)
  const initialBootstrap = useMemo(() => getInitialBootstrapData(), []);

  // Language state (Uzbek by default)
  const [lang, setLang] = useState<Language>(() => {
    const cached = localStorage.getItem('ff_lang');
    return (cached as Language) || 'uz';
  });

  const t = translations[lang] || translations['ru'];

  const handleSetLang = (newLang: Language) => {
    setLang(newLang);
    localStorage.setItem('ff_lang', newLang);
  };

  // Whitelisted Users & Role State (server-verified session)
  const [allowedUsers, setAllowedUsers] = useState<AllowedUser[]>(() => initialBootstrap?.users || INITIAL_ALLOWED_USERS);
  const [allowedUsersLoading, setAllowedUsersLoading] = useState(() => !initialBootstrap?.users);
  const [loading, setLoading] = useState(() => !initialBootstrap?.integrations);

  const [currentUser, setCurrentUser] = useState<AllowedUser | null>(() => initialBootstrap?.currentUser || null);
  const [authChecked, setAuthChecked] = useState<boolean>(() => Boolean(initialBootstrap?.currentUser));
  const [authError, setAuthError] = useState<string | null>(null);
  const [localLoginEnabled, setLocalLoginEnabled] = useState<boolean | null>(null);
  const [localUsers, setLocalUsers] = useState<LocalDevUser[]>([]);

  const currentUserEmail = currentUser?.email ?? null;
  const currentUserRole = currentUser?.role ?? null;

  const activeUser = useMemo(() => {
    if (!currentUserEmail) return undefined;
    return (allowedUsers || []).find(u => u && u.email && u.email.toLowerCase() === currentUserEmail.toLowerCase()) || currentUser || undefined;
  }, [allowedUsers, currentUserEmail, currentUser]);

  const currentUserName = useMemo(() => {
    return activeUser?.name || (currentUserEmail ? (currentUserEmail.includes('@') ? currentUserEmail.split('@')[0] : currentUserEmail) : 'Super Admin');
  }, [activeUser, currentUserEmail]);

  // Global Toast Notification State
  const [toastNotification, setToastNotification] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToastNotification({ type, message });
    setTimeout(() => {
      setToastNotification((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  // Navigation Tabs State & Types
  type AppTab = 'projects' | 'timeline' | 'kanban' | 'requisites_directory' | 'bloggers' | 'reports' | 'reports_feed' | 'other_expenses' | 'other_payment_orders' | 'financier_workspace' | 'blogger' | 'code' | 'access' | 'logs' | 'requisites';

  const ALL_VALID_TABS: AppTab[] = [
    'projects',
    'timeline',
    'kanban',
    'requisites_directory',
    'bloggers',
    'reports',
    'reports_feed',
    'other_expenses',
    'other_payment_orders',
    'financier_workspace',
    'blogger',
    'code',
    'access',
    'logs',
    'requisites'
  ];

  const isTimelineSubdomainHost = (): boolean => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return (
      params.get('page') === 'timeline' ||
      window.location.pathname.startsWith('/timeline') ||
      window.location.hostname.startsWith('timeline.') ||
      params.get('subdomain') === 'timeline'
    );
  };

  const timelineExternalUrl = (() => {
    if (typeof window === 'undefined') return '/?page=timeline';
    const sub = new URLSearchParams(window.location.search).get('subdomain');
    return sub && sub !== 'timeline'
      ? `/?subdomain=${encodeURIComponent(sub)}&page=timeline`
      : '/?page=timeline';
  })();

  const getInitialActiveTab = (): AppTab => {
    if (typeof window === 'undefined') return 'projects';
    if (isTimelineSubdomainHost()) return 'timeline';
    const params = new URLSearchParams(window.location.search);
    const hasCabinetParam = params.get('cabinet') === 'true' || window.location.pathname.startsWith('/c/');
    if (hasCabinetParam) return 'blogger';
    if (params.get('view') === 'requisites' || window.location.pathname.startsWith('/requisites')) {
      return 'requisites';
    }
    const pageParam = params.get('page');
    if (pageParam === 'logs') {
      window.open('/log-viewer', '_blank');
      return 'projects';
    }
    if (pageParam === 'timeline') {
      return 'timeline';
    }
    if (pageParam === 'one_time_payment' || pageParam === 'payment_orders') {
      return 'other_payment_orders';
    }
    if (pageParam && ALL_VALID_TABS.includes(pageParam as AppTab)) {
      return pageParam as AppTab;
    }
    const cachedTab = localStorage.getItem('tezi_active_tab') as AppTab;
    if (cachedTab === 'logs' || cachedTab === 'timeline') {
      localStorage.setItem('tezi_active_tab', 'projects');
      return 'projects';
    }
    if (cachedTab && ALL_VALID_TABS.includes(cachedTab)) {
      return cachedTab;
    }
    if (initialBootstrap?.currentUser?.role === 'financier') {
      return 'financier_workspace';
    }
    return 'projects';
  };

  const [activeTab, setActiveTab] = useState<AppTab>(getInitialActiveTab);
  const isTimelineSubdomain = activeTab === 'timeline' || isTimelineSubdomainHost();
  const [bloggerRequisitesList, setBloggerRequisitesList] = useState<BloggerRequisites[]>(() => initialBootstrap?.bloggerRequisites || []);
  const [oneTimePayments, setOneTimePayments] = useState<OneTimePayment[]>(() => initialBootstrap?.oneTimePayments || []);
  const [otherPaymentOrders, setOtherPaymentOrders] = useState<OtherPaymentOrder[]>(() => initialBootstrap?.otherPaymentOrders || []);
  const [activeRequisitesToken, setActiveRequisitesToken] = useState<string | undefined>(undefined);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isTelegramWebApp, setIsTelegramWebApp] = useState<boolean>(() => detectTelegramWebApp());
  const [pendingOrderIdForReport, setPendingOrderIdForReport] = useState<string | null>(null);
  const [reportsInitialState, setReportsInitialState] = useState<{
    projectId?: string;
    bloggerName?: string;
    paymentType?: 'prepaid' | 'full' | 'other' | 'remaining';
    platform?: 'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok';
    pricePerSlot?: number | '';
    slotsCount?: number;
    paidSlotsCount?: number;
    bloggerPageLink?: string;
    destination?: string;
    totalAmount?: number | '';
    paidAmount?: number | '';
    comments?: string;
    integrationId?: string;
    receipts?: string[];
  } | null>(null);

  // Check if current URL route is for external Blogger Requisites form
  const isRequisitesRoute = (new URLSearchParams(window.location.search).get('view') === 'requisites' ||
    window.location.pathname.startsWith('/requisites'));
  const requisitesToken =
    new URLSearchParams(window.location.search).get('token') ||
    (window.location.pathname.startsWith('/requisites/')
      ? window.location.pathname.substring('/requisites/'.length).replace(/\/+$/, '') || undefined
      : undefined);

  // Check if current URL route is for standalone One-Time Payment form
  const isOneTimePaymentRoute = typeof window !== 'undefined' && (
    new URLSearchParams(window.location.search).get('view') === 'one-time-payment' ||
    new URLSearchParams(window.location.search).get('view') === 'one_time_payment' ||
    window.location.pathname.startsWith('/one-time-payment')
  );


  const handleAddUser = async (
    name: string,
    email: string,
    role: AllowedUser['role'],
    allowedMetrics?: string[],
    allowedPages?: string[],
    allowedProjects?: string[],
    password?: string,
    allowedSubdomains?: string[],
    overwrite?: boolean,
    telegramUsername?: string
  ) => {
    const newUser = await createAllowedUser(name, email, role, allowedMetrics, allowedPages, allowedProjects, password, allowedSubdomains, overwrite, telegramUsername);
    setAllowedUsers((prev) => {
      const idx = prev.findIndex((u) => u.id === newUser.id || u.email.toLowerCase() === newUser.email.toLowerCase());
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = newUser;
        return copy;
      }
      return [...prev, newUser];
    });
    return newUser;
  };

  const handleEditUser = async (
    id: string,
    name: string,
    role: AllowedUser['role'],
    allowedMetrics?: string[],
    allowedPages?: string[],
    allowedProjects?: string[],
    allowedSubdomains?: string[],
    telegramUsername?: string
  ) => {
    const updatedUser = await updateAllowedUser(id, name, role, allowedMetrics, allowedPages, allowedProjects, allowedSubdomains, telegramUsername);
    setAllowedUsers((prev) => prev.map((u) => u.id === id ? updatedUser : u));
  };

  const handleRemoveUser = async (id: string) => {
    await deleteAllowedUser(id);
    setAllowedUsers((prev) => prev.filter((u) => u.id !== id));
  };

  const handleLoginSuccess = async (user: AllowedUser, token?: string) => {
    if (token) {
      setStoredAuthToken(token);
    }
    setCurrentUser(user);
    setAuthChecked(true);
    setAuthError(null);
    const initialTabForUser =
      isTimelineSubdomainHost()
        ? 'timeline'
        : isTelegramWebApp
          ? 'reports'
          : user.role === 'financier'
            ? (user.allowedPages?.includes('financier_workspace') || !user.allowedPages ? 'financier_workspace' : (user.allowedPages[0] as AppTab))
            : 'projects';
    setActiveTab(initialTabForUser);

    // Immediately fetch full dataset for the authenticated user session
    try {
      setLoading(true);
      const data = await fetchBootstrapData();
      if (data.users) setAllowedUsers(data.users);
      if (data.projects) setProjects(data.projects);
      if (data.allProjects) setAllProjects(data.allProjects);
      if (data.subdomains) setSubdomains(data.subdomains);
      if (data.integrations) setIntegrations(data.integrations);
      if (data.reports) setReports(data.reports);
      if (data.submissions) setSubmissions(data.submissions);
      if (data.kanbanColumns && data.kanbanColumns.length > 0) setKanbanColumns(data.kanbanColumns);
      if (data.bloggerRequisites) setBloggerRequisitesList(data.bloggerRequisites);
      if (data.oneTimePayments) setOneTimePayments(data.oneTimePayments);
      if (data.otherPaymentOrders) setOtherPaymentOrders(data.otherPaymentOrders);
      if (data.currentUser) setCurrentUser(data.currentUser);
      saveBootstrapCache(data);
    } catch (err) {
      console.warn("Post-login data refresh failed, falling back to parallel fetch:", err);
      handleRefreshAllData();
    } finally {
      setAllowedUsersLoading(false);
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logoutApi();
    } catch {
      // Ignore network errors on logout; clear client state regardless
    }
    setStoredAuthToken(null);
    setCurrentUser(null);
    setAuthChecked(true);
    localStorage.removeItem('ff_user_email');
    localStorage.removeItem('ff_user_role');
    clearBootstrapCache();
  };

  // Register global 401 handler so expired/revoked sessions exit cleanly
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setStoredAuthToken(null);
      setCurrentUser(null);
      setAuthChecked(true);
      clearBootstrapCache();
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  // Mapped URL simulated routing parameters state
  const [simulatedUrlParams, setSimulatedUrlParams] = useState<{
    platform?: string;
    slotsCount?: string;
    integrationId?: string;
  }>(() => {
    if (typeof window === 'undefined') return {};
    const params = new URLSearchParams(window.location.search);
    let integrationId = params.get('integrationId') || params.get('id') || undefined;
    if (window.location.pathname.startsWith('/c/')) {
      integrationId = window.location.pathname.substring(3).replace(/\/+$/, '') || undefined;
    }
    return {
      platform: params.get('platform') || undefined,
      slotsCount: params.get('slots_count') || undefined,
      integrationId
    };
  });

  // Check if current URL route matches a blogger cabinet guest access pattern (and user is not logged in)
  const isBloggerCabinetRoute = (new URLSearchParams(window.location.search).get('cabinet') === 'true' ||
    window.location.pathname.startsWith('/c/')) &&
    !currentUserRole;

  // Core Persistent State Hook (Hydrated synchronously from instant cache / preload)
  const [projects, setProjects] = useState<Project[]>(() => initialBootstrap?.projects || []);
  const [allProjects, setAllProjects] = useState<Project[]>(() => initialBootstrap?.allProjects || initialBootstrap?.projects || []);
  const [subdomains, setSubdomains] = useState<SubdomainItem[]>(() => initialBootstrap?.subdomains || []);
  const [integrations, setIntegrations] = useState<Integration[]>(() => initialBootstrap?.integrations || []);
  const [reports, setReports] = useState<Report[]>(() => initialBootstrap?.reports || []);
  const [submissions, setSubmissions] = useState<BloggerSubmission[]>(() => initialBootstrap?.submissions || []);
  const [kanbanColumns, setKanbanColumns] = useState<KanbanColumn[]>(() =>
    initialBootstrap?.kanbanColumns && initialBootstrap.kanbanColumns.length > 0
      ? initialBootstrap.kanbanColumns
      : INITIAL_KANBAN_COLUMNS
  );

  // Subdomain manipulation handlers
  const handleAddSubdomain = async (data: { slug: string; name: string; description?: string; projectIds?: (number | string)[] }) => {
    const created = await createSubdomain(data);
    setSubdomains((prev) => [...prev, created]);
    const pRes = await fetchProjects();
    setProjects(pRes);
    setAllProjects(pRes);
  };

  const handleUpdateSubdomain = async (id: string, data: { slug?: string; name: string; description?: string; projectIds?: (number | string)[] }) => {
    const updated = await updateSubdomain(id, data);
    setSubdomains((prev) => prev.map((s) => s.id === id ? updated : s));
    const pRes = await fetchProjects();
    setProjects(pRes);
    setAllProjects(pRes);
  };

  const handleDeleteSubdomain = async (id: string) => {
    await deleteSubdomain(id);
    setSubdomains((prev) => prev.filter((s) => s.id !== id));
    const pRes = await fetchProjects();
    setProjects(pRes);
    setAllProjects(pRes);
  };

  const handleMoveProjectSubdomain = async (projectId: number | string, targetSubdomain: string) => {
    await moveProjectSubdomain(projectId, targetSubdomain);
    setProjects((prev) => prev.map((p) => p.id === String(projectId) ? { ...p, subdomain: targetSubdomain } : p));
    setAllProjects((prev) => prev.map((p) => p.id === String(projectId) ? { ...p, subdomain: targetSubdomain } : p));
    const subs = await fetchSubdomains();
    setSubdomains(subs);
  };

  const handleCreateProjectInSubdomain = async (name: string, description: string, subdomain: string, monthlyLimit?: number | null) => {
    const project = await createProject(name, description, undefined, monthlyLimit, subdomain);
    setProjects((prev) => [...prev, project]);
    setAllProjects((prev) => [...prev, project]);
    const subs = await fetchSubdomains();
    setSubdomains(subs);
  };

  const handleRefreshAllData = async () => {
    try {
      const data = await fetchBootstrapData();
      if (data.projects) setProjects(data.projects);
      if (data.allProjects) setAllProjects(data.allProjects);
      if (data.subdomains) setSubdomains(data.subdomains);
      if (data.integrations) setIntegrations(data.integrations);
      if (data.reports) setReports(data.reports);
      if (data.kanbanColumns && data.kanbanColumns.length > 0) setKanbanColumns(data.kanbanColumns);
      if (data.bloggerRequisites) setBloggerRequisitesList(data.bloggerRequisites);
      if (data.oneTimePayments) setOneTimePayments(data.oneTimePayments);
      if (data.otherPaymentOrders) setOtherPaymentOrders(data.otherPaymentOrders);
      saveBootstrapCache(data);
    } catch (err) {
      console.warn("Bootstrap refresh failed, falling back to parallel fetch:", err);
      try {
        const [projs, ints, reps, cols, reqs, otps, opOrders] = await Promise.all([
          fetchProjects(),
          fetchIntegrations(),
          fetchReports(),
          fetchKanbanColumns(),
          fetchBloggerRequisites(),
          fetchOneTimePayments().catch(() => []),
          fetchOtherPaymentOrders().catch(() => []),
        ]);
        setProjects(projs);
        setIntegrations(ints);
        setReports(reps);
        if (cols && cols.length > 0) setKanbanColumns(cols);
        if (reqs) setBloggerRequisitesList(reqs);
        if (otps) setOneTimePayments(otps);
        if (opOrders) setOtherPaymentOrders(opOrders);
      } catch (fallbackErr) {
        console.error("Failed to refresh data", fallbackErr);
      }
    }
  };

  // Resolve server authentication on startup (invite token, Telegram Mini App initData, or /api/auth/me)
  useEffect(() => {
    let cancelled = false;

    async function verifyAuthOnMount() {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const isDirectCabinet = window.location.pathname.startsWith('/c/') || params.get('cabinet') === 'true';

      // 1. Skip auth check for guest blogger cabinet / requisites / one-time payment routes
      if (isDirectCabinet || isRequisitesRoute || isOneTimePaymentRoute) {
        if (!cancelled) setAuthChecked(true);
        return;
      }

      // 2. If SSR already verified the session, no extra auth call needed
      if (initialBootstrap?.currentUser) {
        if (!cancelled) setAuthChecked(true);
        return;
      }

      // 3. Telegram Mini App cryptographic initData authentication (silent)
      let tgAuthError: string | null = null;
      const tgInitData = extractTelegramWebAppInitData();
      if (tgInitData) {
        try {
          const res = await loginWithTelegramWebApp(tgInitData);
          if (!cancelled) {
            setStoredAuthToken(res.token);
            setCurrentUser(res.user);
            setAuthChecked(true);
          }
          return;
        } catch (err: any) {
          if (err?.status === 403 && err?.message) {
            tgAuthError = err.message;
          }
          // Fall through to standard session check (/api/auth/me) before showing OTP login
        }
      }

      // 4. Standard session / Bearer token check (with seamless legacy session upgrade)
      try {
        const me = await fetchAuthMe();
        if (!cancelled) {
          if (me.authenticated && me.user) {
            if (me.token) {
              setStoredAuthToken(me.token);
            }
            localStorage.removeItem('ff_user_email');
            localStorage.removeItem('ff_user_role');
            setCurrentUser(me.user);
            return;
          }

          setLocalLoginEnabled(Boolean(me.localLoginEnabled));
          setLocalUsers(me.localUsers || []);

          // Fallback: if browser only had localStorage ff_user_email from before deploy, migrate seamlessly
          const legacyEmail = localStorage.getItem('ff_user_email');
          if (legacyEmail) {
            try {
              const migrated = await migrateLegacySession(legacyEmail);
              if (!cancelled) {
                setStoredAuthToken(migrated.token);
                localStorage.removeItem('ff_user_email');
                localStorage.removeItem('ff_user_role');
                setCurrentUser(migrated.user);
                return;
              }
            } catch {
              localStorage.removeItem('ff_user_email');
              localStorage.removeItem('ff_user_role');
            }
          }

          if (tgAuthError) {
            setAuthError(tgAuthError);
          }
          setCurrentUser(null);
        }
      } catch {
        // Keep current state if transient error
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    }

    verifyAuthOnMount();
    return () => {
      cancelled = true;
    };
  }, []);

  // Refresh local-dev quick-login metadata if user logs out after an SSR-preloaded session
  useEffect(() => {
    if (!authChecked || currentUser || isBloggerCabinetRoute || isRequisitesRoute || isOneTimePaymentRoute || localLoginEnabled !== null) {
      return;
    }
    let cancelled = false;
    fetchAuthMe()
      .then((me) => {
        if (!cancelled && !me.authenticated) {
          setLocalLoginEnabled(Boolean(me.localLoginEnabled));
          setLocalUsers(me.localUsers || []);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authChecked, currentUser, isBloggerCabinetRoute, isRequisitesRoute, isOneTimePaymentRoute, localLoginEnabled]);

  // Load all data from server ONLY when authenticated or on guest token routes
  useEffect(() => {
    let cancelled = false;

    async function loadData() {
      if (isOneTimePaymentRoute) {
        if (!cancelled) {
          setAllowedUsersLoading(false);
          setLoading(false);
        }
        return;
      }
      const isDirectCabinetTokenRoute = typeof window !== 'undefined' && window.location.pathname.startsWith('/c/');
      if ((isBloggerCabinetRoute || isDirectCabinetTokenRoute || isRequisitesRoute) && (integrations.length > 0 || (initialBootstrap as any)?.cabinetNotFound)) {
        if (!cancelled) {
          setAllowedUsersLoading(false);
          setLoading(false);
        }
        return;
      }

      if (!authChecked || (!currentUser && !isBloggerCabinetRoute && !isRequisitesRoute)) {
        return;
      }

      try {
        // Fast path: Load all core data in a single unified HTTP request
        const data = await fetchBootstrapData();

        if (!cancelled) {
          if (data.users) setAllowedUsers(data.users);
          if (data.projects) setProjects(data.projects);
          if (data.allProjects) setAllProjects(data.allProjects);
          if (data.subdomains) setSubdomains(data.subdomains);
          if (data.integrations) setIntegrations(data.integrations);
          if (data.reports) setReports(data.reports);
          if (data.submissions) setSubmissions(data.submissions);
          if (data.kanbanColumns && data.kanbanColumns.length > 0) setKanbanColumns(data.kanbanColumns);
          if (data.bloggerRequisites) setBloggerRequisitesList(data.bloggerRequisites);
          if (data.oneTimePayments) setOneTimePayments(data.oneTimePayments);
          if (data.otherPaymentOrders) setOtherPaymentOrders(data.otherPaymentOrders);
          if (data.currentUser) setCurrentUser(data.currentUser);
          saveBootstrapCache(data);
        }
      } catch (bootstrapErr) {
        console.warn("Bootstrap endpoint failed, falling back to parallel fetch:", bootstrapErr);
        try {
          const [users, projs, ints, reps, subs, cols, reqs, sdomains, otps, opOrders] = await Promise.all([
            fetchAllowedUsers(),
            fetchProjects(),
            fetchIntegrations(),
            fetchReports(),
            fetchSubmissions(),
            fetchKanbanColumns(),
            fetchBloggerRequisites(),
            fetchSubdomains(),
            fetchOneTimePayments().catch(() => []),
            fetchOtherPaymentOrders().catch(() => []),
          ]);

          if (!cancelled) {
            setAllowedUsers(users);
            setProjects(projs);
            setAllProjects(projs);
            if (sdomains) setSubdomains(sdomains);
            setIntegrations(ints);
            setReports(reps);
            setSubmissions(subs);
            if (cols && cols.length > 0) setKanbanColumns(cols);
            if (reqs) setBloggerRequisitesList(reqs);
            if (otps) setOneTimePayments(otps);
            if (opOrders) setOtherPaymentOrders(opOrders);
          }
        } catch (err) {
          console.error("Failed to load backend data", err);
        }
      } finally {
        if (!cancelled) {
          setAllowedUsersLoading(false);
          setLoading(false);
        }
      }
    }

    loadData();

    return () => {
      cancelled = true;
    };
  }, [authChecked, currentUser?.id, isBloggerCabinetRoute, isRequisitesRoute]);

  const prevActiveTabRef = useRef<AppTab | null>(null);
  useEffect(() => {
    const prevTab = prevActiveTabRef.current;
    prevActiveTabRef.current = activeTab;
    if (!prevTab || prevTab === activeTab) return;
    if (!authChecked || !currentUser || isBloggerCabinetRoute || isRequisitesRoute || isOneTimePaymentRoute) return;
    if (activeTab === 'financier_workspace' || activeTab === 'kanban' || activeTab === 'requisites_directory') {
      handleRefreshAllData();
    }
  }, [activeTab, authChecked, currentUser?.id, isBloggerCabinetRoute, isRequisitesRoute, isOneTimePaymentRoute]);

  // Synchronize state mutations and real-time updates to localStorage cache (authenticated only)
  useEffect(() => {
    if (currentUser && (projects.length > 0 || integrations.length > 0)) {
      saveBootstrapCache({
        users: allowedUsers,
        projects,
        integrations,
        reports,
        submissions,
        kanbanColumns,
        bloggerRequisites: bloggerRequisitesList,
        oneTimePayments,
        otherPaymentOrders,
        currentUser,
      });
    }
  }, [currentUser, projects, integrations, reports, submissions, kanbanColumns, bloggerRequisitesList, oneTimePayments, otherPaymentOrders, allowedUsers]);

  // State manipulation handlers
  const handleAddProject = async (newProj: Omit<Project, 'id' | 'createdAt'>) => {
    const project = await createProject(
      newProj.name,
      newProj.description,
      newProj.telegramThreadId,
      newProj.monthlyLimit,
      newProj.subdomain,
      newProj.prefix,
      newProj.telegramChatId,
      newProj.telegramTopicId,
      newProj.telegramSubmissionsThreadId,
      newProj.telegramSubmissionsTopicId
    );
    setProjects((prev) => [...prev, project]);
  };

  const handleEditProject = async (
    id: string,
    name: string,
    description: string,
    telegramThreadId?: string,
    monthlyLimit?: number | null,
    subdomain?: string,
    prefix?: string,
    telegramChatId?: string,
    telegramTopicId?: string,
    telegramSubmissionsThreadId?: string,
    telegramSubmissionsTopicId?: string
  ) => {
    const updated = await updateProject(
      id,
      name,
      description,
      telegramThreadId,
      monthlyLimit,
      currentUserEmail || undefined,
      subdomain,
      prefix,
      telegramChatId,
      telegramTopicId,
      telegramSubmissionsThreadId,
      telegramSubmissionsTopicId
    );
    setProjects((prev) => prev.map(p => p.id === id ? updated : p));
  };

  const handleDeleteProject = async (projectId: string) => {
    await deleteProject(projectId, currentUserEmail || undefined);
    const projs = await fetchProjects();
    const ints = await fetchIntegrations();
    setProjects(projs);
    setIntegrations(ints);
  };

  const handleAddIntegration = async (newInt: Omit<Integration, 'id' | 'totalAmount' | 'paidAmount' | 'bloggerCabinetToken'> & { totalAmount?: number; paidAmount?: number }) => {
    try {
      const integration = await createIntegration({
        ...newInt,
        createdBy: newInt.createdBy || currentUserName || currentUserEmail || undefined,
      }, currentUserEmail || undefined);
      setIntegrations((prev) => [integration, ...prev]);
    } catch (err: any) {
      console.error('Failed to create integration in Dashboard:', err);
      alert(err?.message || (lang === 'ru' ? 'Не удалось создать интеграцию' : 'Failed to create integration'));
    }
  };

  const handleEditIntegration = async (id: string, updatedFields: Partial<Integration>) => {
    const nowIso = new Date().toISOString();
    setIntegrations((prev) => prev.map(item => item.id === id ? { ...item, ...updatedFields, updatedAt: nowIso } : item));
    const integration = await updateIntegration(id, updatedFields, currentUserEmail || undefined);
    setIntegrations((prev) => prev.map(item => item.id === id ? { ...item, ...integration } : item));
    const [freshReports, freshIntegrations] = await Promise.all([
      fetchReports(),
      fetchIntegrations()
    ]);
    setReports(freshReports);
    setIntegrations(freshIntegrations);
  };

  const handleDeleteIntegration = async (id: string) => {
    await deleteIntegration(id);
    setIntegrations((prev) => prev.filter(i => i.id !== id));
    const [freshReports, freshIntegrations] = await Promise.all([
      fetchReports(),
      fetchIntegrations()
    ]);
    setReports(freshReports);
    setIntegrations(freshIntegrations);
  };

  const handleUpdateSlotSchedule = async (
    integrationId: string,
    slotNumber: number,
    payload: SlotScheduleUpdatePayload
  ) => {
    try {
      const res = await updateIntegrationSlotSchedule(integrationId, slotNumber, payload);
      if (res.integration) {
        setIntegrations((prev) =>
          prev.map((item) => (String(item.id) === String(integrationId) ? { ...item, ...res.integration } : item))
        );
      }
      if (res.submission) {
        setSubmissions((prev) => {
          const exists = prev.some((s) => String(s.integrationId) === String(integrationId));
          if (exists) {
            return prev.map((s) => (String(s.integrationId) === String(integrationId) ? res.submission! : s));
          }
          return [res.submission!, ...prev];
        });
      }
      showToast('График выхода слота успешно обновлен', 'success');
    } catch (err: any) {
      console.error('Failed to update slot schedule:', err);
      showToast(err?.message || 'Ошибка при сохранении графика слота', 'error');
      throw err;
    }
  };

  const handleEditReport = async (id: string, updatedFields: Partial<Report> & { amount?: number }) => {
    const updated = await updateReport(id, updatedFields, currentUserEmail || undefined);
    setReports((prev) => prev.map(r => r.id === id ? { ...r, ...updated } : r));
    const freshIntegrations = await fetchIntegrations();
    setIntegrations(freshIntegrations);
  };

  const handleAddReport = async (newRep: Omit<Report, 'id' | 'totalAmount' | 'paidAmount' | 'projectName'> & { integrationId?: string; createdBy?: string }) => {
    // Optimistically update integration deal stage if it was in ready_for_payment
    const nowIso = new Date().toISOString();
    setIntegrations((prev) => prev.map((item) => {
      const isTarget =
        (newRep.integrationId &&
          String(item.id) === String(newRep.integrationId) &&
          (!newRep.projectId || String(item.projectId) === String(newRep.projectId))) ||
        (!newRep.integrationId &&
          newRep.channelBlogger &&
          item.bloggerName.toLowerCase().trim() === newRep.channelBlogger.toLowerCase().trim() &&
          String(item.projectId) === String(newRep.projectId));

      if (isTarget) {
        return {
          ...item,
          kanbanStage: 'paid_in_progress',
          status: 'active',
          updatedAt: nowIso,
          createdBy: item.createdBy || newRep.createdBy || currentUserName || currentUserEmail || undefined
        };
      }
      return item;
    }));

    const targetOrder =
      pendingOrderIdForReport && newRep.paymentType === 'other'
        ? otherPaymentOrders.find((o) => String(o.id) === String(pendingOrderIdForReport))
        : undefined;

    const report = await createReport({
      ...newRep,
      createdBy: targetOrder?.createdBy || newRep.createdBy || currentUserName || currentUserEmail || undefined,
    }, currentUserEmail || undefined);
    setReports((prev) => [report, ...prev]);

    if (pendingOrderIdForReport && report?.id && newRep.paymentType === 'other') {
      const targetOrderId = pendingOrderIdForReport;
      setPendingOrderIdForReport(null);
      try {
        const updatedOrder = await updateOtherPaymentOrder(targetOrderId, {
          status: 'paid',
          reportId: report.id,
          lang,
        });
        setOtherPaymentOrders((prev) =>
          prev.map((o) => (String(o.id) === String(targetOrderId) ? updatedOrder : o))
        );
      } catch (linkErr) {
        console.warn('Failed to link report to payment order:', linkErr);
      }
    }

    const ints = await fetchIntegrations();
    setIntegrations(ints);
    return report;
  };

  const handleNavigateFromKanbanToReports = (deal: Integration) => {
    let requisitesNote = '';
    if (deal.requisites) {
      const r = deal.requisites;
      const parts: string[] = [];
      if (r.fullName) parts.push(r.fullName);
      if (r.cardNumberOrIban) parts.push(r.cardNumberOrIban);
      if (r.bankName) parts.push(r.bankName);
      if (r.pinflOrTin) parts.push(`ПИНФЛ/ИНН: ${r.pinflOrTin}`);
      if (parts.length > 0) {
        requisitesNote = `Реквизиты: ${parts.join(', ')}`;
      }
    }

    if (!requisitesNote && bloggerRequisitesList && deal.bloggerName) {
      const clean = deal.bloggerName.replace(/^[@#]/, '').trim().toLowerCase();
      const br = bloggerRequisitesList.find(r =>
        (r.integrationId && String(r.integrationId) === String(deal.id)) ||
        (r.bloggerName && r.bloggerName.replace(/^[@#]/, '').trim().toLowerCase() === clean) ||
        (r.channelName && r.channelName.replace(/^[@#]/, '').trim().toLowerCase() === clean)
      );
      if (br) {
        const parts: string[] = [];
        if (br.fullName) parts.push(br.fullName);
        if (br.cardNumberOrIban) parts.push(br.cardNumberOrIban);
        if (br.bankName) parts.push(br.bankName);
        if (br.pinflOrTin) parts.push(`ПИНФЛ/ИНН: ${br.pinflOrTin}`);
        if (parts.length > 0) {
          requisitesNote = `Реквизиты: ${parts.join(', ')}`;
        }
      }
    }

    let bloggerPageLink = deal.bloggerPageLink || '';
    if (!bloggerPageLink && deal.bloggerName) {
      const clean = deal.bloggerName.replace(/^[@#]/, '').trim().toLowerCase();
      const otherInt = integrations.find(i =>
        i.bloggerName && i.bloggerName.replace(/^[@#]/, '').trim().toLowerCase() === clean && i.bloggerPageLink
      );
      if (otherInt?.bloggerPageLink) {
        bloggerPageLink = otherInt.bloggerPageLink;
      } else {
        const rep = (reports || []).slice().reverse().find(r =>
          r.channelBlogger && r.channelBlogger.replace(/^[@#]/, '').trim().toLowerCase() === clean && r.bloggerPageLink
        );
        if (rep?.bloggerPageLink) {
          bloggerPageLink = rep.bloggerPageLink;
        } else if (deal.platform === 'Telegram') {
          bloggerPageLink = `https://t.me/${clean}`;
        } else if (deal.platform === 'Instagram') {
          bloggerPageLink = `https://instagram.com/${clean}`;
        }
      }
    }

    const dealSlots = deal.slotsCount && Number(deal.slotsCount) > 0 ? Number(deal.slotsCount) : 1;
    const dealTotal =
      deal.totalAmount && Number(deal.totalAmount) > 0
        ? Number(deal.totalAmount)
        : (deal.pricePerSlot && Number(deal.pricePerSlot) > 0 ? Number(deal.pricePerSlot) * dealSlots : undefined);
    const dealPrice =
      deal.pricePerSlot && Number(deal.pricePerSlot) > 0
        ? Number(deal.pricePerSlot)
        : (dealTotal ? Math.round(dealTotal / dealSlots) : undefined);

    setReportsInitialState({
      projectId: deal.projectId,
      bloggerName: deal.bloggerName,
      paymentType: 'full',
      platform: deal.platform,
      pricePerSlot: dealPrice,
      slotsCount: dealSlots,
      paidSlotsCount: dealSlots,
      bloggerPageLink,
      destination: deal.referralLink || '',
      comments: requisitesNote || undefined,
      totalAmount: dealTotal,
      paidAmount: dealTotal,
      integrationId: deal.id,
      receipts: deal.pendingReceipt ? [deal.pendingReceipt] : undefined,
    });
    setActiveTab('reports');
  };

  const handleDeleteReport = async (id: string) => {
    if (!window.confirm(lang === 'ru' ? 'Вы уверены, что хотите удалить этот отчет?' : lang === 'uz' ? 'Ushbu hisobotni o\'chirishni xohlaysizmi?' : 'Are you sure you want to delete this report?')) return;
    await deleteReport(id);
    setReports((prev) => prev.filter((r) => r.id !== id));
    const freshIntegrations = await fetchIntegrations();
    setIntegrations(freshIntegrations);
  };

  const handleAddSubmission = async (newSub: Omit<BloggerSubmission, 'id' | 'submittedAt'> & { lang?: string }) => {
    const response = await createSubmission(newSub.integrationId, newSub.data, newSub.lang);
    const { integration: updatedIntegration, ...submission } = response;
    setSubmissions((prev) => {
      const exists = prev.some(s => String(s.integrationId) === String(newSub.integrationId));
      if (exists) {
        return prev.map(s => String(s.integrationId) === String(newSub.integrationId) ? submission : s);
      }
      return [submission, ...prev];
    });
    if (updatedIntegration) {
      setIntegrations((prev) => {
        const exists = prev.some(i => String(i.id) === String(updatedIntegration.id));
        if (exists) {
          return prev.map(i => String(i.id) === String(updatedIntegration.id) ? updatedIntegration : i);
        }
        return [updatedIntegration, ...prev];
      });
    } else if (currentUserRole) {
      try {
        const ints = await fetchIntegrations();
        setIntegrations(ints);
      } catch (refreshErr) {
        console.warn('Background integrations refresh failed after submission:', refreshErr);
      }
    }
  };

  const handleUpdateKanbanColumns = async (newCols: KanbanColumn[]) => {
    setKanbanColumns(newCols);
    try {
      await saveKanbanColumns(newCols);
    } catch (err) {
      console.error('Failed to save kanban columns to backend:', err);
    }
  };

  const handleUpdateIntegrationStage = async (integrationId: string, newStage: KanbanStage) => {
    const nowIso = new Date().toISOString();
    setIntegrations((prev) => prev.map((item) => {
      if (item.id === integrationId) {
        return { ...item, kanbanStage: newStage, updatedAt: nowIso };
      }
      return item;
    }));

    try {
      const updated = await updateIntegration(integrationId, { kanbanStage: newStage }, currentUserEmail || undefined);
      if (updated && updated.id) {
        setIntegrations((prev) => prev.map((item) => String(item.id) === String(updated.id) ? { ...item, ...updated } : item));
      }
    } catch (err) {
      console.error('Failed to persist integration stage to backend:', err);
    }
  };

  const handleClearKanbanStage = async (stage: string, projectId?: string) => {
    setIntegrations((prev) => prev.map((item) => {
      const matchProject = !projectId || projectId === 'all' || String(item.projectId) === String(projectId);
      if (item.kanbanStage === stage && matchProject) {
        return { ...item, kanbanStage: undefined };
      }
      return item;
    }));

    try {
      await clearKanbanStageApi(stage, projectId);
    } catch (err) {
      console.error('Failed to clear kanban stage on backend:', err);
    }
  };

  const handleAddIntegrationToKanban = async (newInt: Omit<Integration, 'id'> & { totalAmount?: number }) => {
    try {
      const created = await createIntegration({
        ...newInt,
        createdBy: newInt.createdBy || currentUserName || currentUserEmail || undefined,
      }, currentUserEmail || undefined);
      setIntegrations((prev) => [created, ...prev]);
      return created;
    } catch (err) {
      console.error('Failed to create integration in Kanban:', err);
      throw err;
    }
  };

  const handleRefreshIntegrationSubscribers = async (
    integrationId: string,
    overrides?: {
      handle?: string;
      platform?: string;
      bloggerName?: string;
      bloggerPageLink?: string;
      telegramUsername?: string;
    }
  ): Promise<Integration | null> => {
    try {
      const res = await refreshIntegrationSubscribers(integrationId, overrides);
      if (res.success && res.integration) {
        const fresh = res.integration;
        const targetClean = (fresh.bloggerName || '').toLowerCase().replace(/^[@#]/, '').trim();
        const targetPlat = (fresh.platform || '').toLowerCase();
        setIntegrations((prev) => prev.map((item) => {
          const itemClean = (item.bloggerName || '').toLowerCase().replace(/^[@#]/, '').trim();
          const itemPlat = (item.platform || '').toLowerCase();
          if (item.id === integrationId || (targetClean && itemClean === targetClean && itemPlat === targetPlat)) {
            return {
              ...item,
              bloggerName: fresh.bloggerName,
              bloggerPageLink: fresh.bloggerPageLink,
              platform: fresh.platform,
              subscribersCount: fresh.subscribersCount,
              subscribersUpdatedAt: fresh.subscribersUpdatedAt,
              subscribersHistory: fresh.subscribersHistory
            };
          }
          return item;
        }));

        const countStr = fresh.subscribersCount !== null && fresh.subscribersCount !== undefined
          ? fresh.subscribersCount.toLocaleString()
          : '0';
        showToast(`${t.audRefreshSuccess || 'Замер выполнен'}: ${fresh.bloggerName || ''} (${countStr} ${t.audSubscribersUnit || 'подписчиков'})`, 'success');

        return fresh;
      }
      return null;
    } catch (err: any) {
      console.error('Failed to refresh subscribers:', err);
      const errMsg = err?.message || (t.audRefreshError || 'Не удалось получить данные подписчиков через API');
      showToast(errMsg, 'error');
      throw err;
    }
  };

  const handleResetIntegrationSubscribersHistory = async (integrationId: string): Promise<Integration | null> => {
    try {
      const res = await resetIntegrationSubscribersHistory(integrationId);
      if (res.success && res.integration) {
        const fresh = res.integration;
        setIntegrations((prev) => prev.map((item) => item.id === integrationId ? { ...item, ...fresh } : item));
        showToast(t.audResetHistorySuccess || 'История замеров успешно очищена', 'info');
        return fresh;
      }
      return null;
    } catch (err: any) {
      console.error('Failed to reset subscriber history:', err);
      showToast(err?.message || 'Ошибка при очистке истории замеров', 'error');
      throw err;
    }
  };

  const handleAddIntegrationSubscriberHistory = async (integrationId: string, date: string, count: number, note?: string) => {
    try {
      const res = await addIntegrationSubscriberHistory(integrationId, { date, count, note });
      if (res.success && res.integration) {
        const targetClean = (res.integration.bloggerName || '').toLowerCase().replace(/^[@#]/, '').trim();
        const targetPlat = (res.integration.platform || '').toLowerCase();
        setIntegrations((prev) => prev.map((item) => {
          const itemClean = (item.bloggerName || '').toLowerCase().replace(/^[@#]/, '').trim();
          const itemPlat = (item.platform || '').toLowerCase();
          if (item.id === integrationId || (targetClean && itemClean === targetClean && itemPlat === targetPlat)) {
            return {
              ...item,
              subscribersCount: res.integration.subscribersCount,
              subscribersUpdatedAt: res.integration.subscribersUpdatedAt,
              subscribersHistory: res.integration.subscribersHistory
            };
          }
          return item;
        }));
      }
    } catch (err) {
      console.error('Failed to add subscriber history:', err);
    }
  };

  const handleSubmitRequisites = async (integrationId: string, requisitesData: any) => {
    try {
      const res = await submitBloggerRequisites({
        integrationId,
        ...requisitesData
      });

      if (res.success && res.integration) {
        setIntegrations((prev) => prev.map((item) => {
          if (String(item.id) === String(res.integration.id)) {
            return res.integration;
          }
          return item;
        }));

        if (res.requisites) {
          setBloggerRequisitesList((prev) => [res.requisites, ...prev.filter(r => r.integrationId !== String(res.integration.id))]);
        }
      }
    } catch (err) {
      console.error('Failed to submit requisites:', err);
      // Fallback local update if offline/error
      const fallbackRecord: BloggerRequisites = {
        id: `req-${Date.now()}`,
        submittedAt: new Date().toISOString(),
        status: 'submitted',
        ...requisitesData
      };
      setBloggerRequisitesList((prev) => [fallbackRecord, ...prev]);
      throw err;
    }
  };

  const handlePayOtherPaymentOrder = async (
    id: string,
    payload: {
      receipt?: string | null;
      date?: string;
      projectId?: string | null;
      comments?: string | null;
      amount?: number;
      createExpenseReport?: boolean;
      lang?: string;
    }
  ) => {
    const res = await payOtherPaymentOrder(id, payload);
    if (res.order) {
      setOtherPaymentOrders((prev) => prev.map((o) => (String(o.id) === String(id) ? res.order : o)));
      if (res.order.oneTimePaymentId) {
        setOneTimePayments((prev) =>
          prev.map((p) =>
            String(p.id) === String(res.order.oneTimePaymentId) ? { ...p, status: 'paid' } : p
          )
        );
      }
    }
    if (res.report) {
      setReports((prev) => [res.report!, ...prev.filter((r) => String(r.id) !== String(res.report!.id))]);
    }
    showToast(
      res.report
        ? (lang === 'ru' ? 'Оплата подтверждена и проведена в расходы!' : 'To‘lov tasdiqlandi va xarajatlarga kiritildi!')
        : (lang === 'ru' ? 'Оплата подтверждена!' : 'To‘lov tasdiqlandi!')
    );
    return res;
  };

  // URL Simulator router check
  // Watcher listening for simulated link-clicks (e.g. "?cabinet=true")
  // Watcher listening for URL search parameters to route between tabs
  useEffect(() => {
    // Detect if we are running in a real Telegram WebApp
    const isTg = detectTelegramWebApp();

    const notifyTelegramReady = (): boolean => {
      const webApp = (window as any).Telegram?.WebApp;
      if (!webApp) return false;
      try {
        webApp.ready?.();
        webApp.expand?.();
      } catch {}
      return true;
    };

    if (isTg) {
      setIsTelegramWebApp(true);
      setActiveTab('reports');
      notifyTelegramReady();
    }

    // If telegram-web-app.js finishes loading slightly after mount, ensure ready()/expand() still run
    let sdkPollTimer: number | null = null;
    if (!(window as any).Telegram?.WebApp) {
      let attempts = 0;
      sdkPollTimer = window.setInterval(() => {
        attempts += 1;
        if (notifyTelegramReady()) {
          if (detectTelegramWebApp()) {
            setIsTelegramWebApp(true);
          }
          if (sdkPollTimer !== null) {
            window.clearInterval(sdkPollTimer);
            sdkPollTimer = null;
          }
        } else if (attempts >= 20 && sdkPollTimer !== null) {
          window.clearInterval(sdkPollTimer);
          sdkPollTimer = null;
        }
      }, 150);
    }

    const parseUrlRoute = () => {
      if (isTimelineSubdomainHost()) {
        setActiveTab('timeline');
        return;
      }
      const params = new URLSearchParams(window.location.search);
      const hasCabinetParam = params.get('cabinet') === 'true' || window.location.pathname.startsWith('/c/');
      const page = params.get('page');

      if (hasCabinetParam) {
        let integrationId = params.get('integrationId') || params.get('id') || undefined;
        if (window.location.pathname.startsWith('/c/')) {
          integrationId = window.location.pathname.substring(3).replace(/\/+$/, '') || undefined; // remove "/c/" and trailing slash
        }
        setSimulatedUrlParams({
          platform: params.get('platform') || undefined,
          slotsCount: params.get('slots_count') || undefined,
          integrationId: integrationId
        });
        setActiveTab('blogger');
      } else if (page === 'logs') {
        window.open('/log-viewer', '_blank');
        setActiveTab('projects');
        return;
      } else if (page === 'timeline') {
        setActiveTab('timeline');
        return;
      } else if (page === 'payment_orders') {
        setActiveTab('other_payment_orders');
      } else if (page && ALL_VALID_TABS.includes(page as any)) {
        setActiveTab(page as any);
      } else if (isTg) {
        setActiveTab('reports');
      } else {
        const cached = localStorage.getItem('tezi_active_tab') as AppTab;
        if (cached === 'logs' || cached === 'timeline') {
          localStorage.setItem('tezi_active_tab', 'projects');
          setActiveTab('projects');
        } else if (cached && ALL_VALID_TABS.includes(cached)) {
          setActiveTab(cached);
        } else {
          setActiveTab('projects');
        }
      }
    };

    // Run on startup
    parseUrlRoute();

    // Listen for custom address mutations
    window.addEventListener('popstate', parseUrlRoute);
    return () => {
      window.removeEventListener('popstate', parseUrlRoute);
      if (sdkPollTimer !== null) {
        window.clearInterval(sdkPollTimer);
      }
    };
  }, []);

  // Update browser URL query string whenever activeTab changes
  useEffect(() => {
    if (!authChecked || !currentUser || isBloggerCabinetRoute || isRequisitesRoute || isOneTimePaymentRoute || isTimelineSubdomain) return;

    // Persist active tab to localStorage for instant restoration on tab refresh
    localStorage.setItem('tezi_active_tab', activeTab);

    const params = new URLSearchParams(window.location.search);
    const hashSuffix = window.location.hash || '';

    if (activeTab === 'blogger') {
      if (params.get('cabinet') !== 'true') {
        params.set('cabinet', 'true');
        params.delete('page');
        window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}${hashSuffix}`);
      }
    } else {
      if (params.get('page') !== activeTab) {
        params.delete('cabinet');
        params.delete('id');
        params.delete('platform');
        params.delete('slots_count');
        params.set('page', activeTab);
        window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}${hashSuffix}`);
      }
    }
  }, [activeTab, authChecked, currentUser, isBloggerCabinetRoute, isRequisitesRoute, isOneTimePaymentRoute, isTimelineSubdomain]);

  // Resolve allowed pages and projects for the active user
  const allowedPages = (activeUser?.allowedPages || ['projects', 'timeline', 'kanban', 'requisites_directory', 'bloggers', 'reports', 'reports_feed', 'other_expenses', 'other_payment_orders', 'financier_workspace']).filter(p => p !== 'bulk_purchases');
  const userAllowedProjects = activeUser?.allowedProjects;

  const accessibleProjects = (currentUserRole === 'super_admin' || !userAllowedProjects || userAllowedProjects.length === 0)
    ? projects
    : projects.filter(p => userAllowedProjects.includes(p.id));

  const hasPageAccess = (pageKey: string) => {
    if (currentUserRole === 'super_admin') return true;
    if (currentUserRole === 'financier') {
      if (pageKey === 'financier_workspace' || pageKey === 'other_payment_orders') return true;
      return (allowedPages || ['financier_workspace', 'other_payment_orders', 'requisites_directory', 'reports', 'reports_feed', 'other_expenses']).includes(pageKey);
    }
    if (pageKey === 'timeline') return true;
    if (currentUserRole === 'executive') {
      const execPages = allowedPages || ['projects', 'timeline', 'reports_feed'];
      return execPages.includes(pageKey);
    }
    if (pageKey === 'other_payment_orders') {
      return allowedPages.includes(pageKey) || allowedPages.includes('reports') || allowedPages.includes('other_expenses') || allowedPages.includes('projects');
    }
    return allowedPages.includes(pageKey);
  };

  // Enforce page-level access control: redirect user to their first allowed page if active tab is forbidden
  useEffect(() => {
    if (isBloggerCabinetRoute || isRequisitesRoute || isOneTimePaymentRoute) return;
    if (allowedUsersLoading) return; // Do not redirect while user permissions are still loading
    if (!currentUserRole || currentUserRole === 'super_admin') return;

    const isAllowedTab = hasPageAccess(activeTab);
    const isSystemTab = ['access', 'logs', 'blogger'].includes(activeTab);

    if (!isAllowedTab && !isSystemTab) {
      if (currentUserRole === 'financier') {
        setActiveTab('financier_workspace');
      } else if (allowedPages.length > 0) {
        setActiveTab(allowedPages[0] as any);
      }
    }
  }, [activeTab, allowedPages, currentUserRole, isBloggerCabinetRoute, isRequisitesRoute, isOneTimePaymentRoute, allowedUsersLoading]);

  // Auth verification splash while resolving invite link / Telegram Mini App / session
  if (!isBloggerCabinetRoute && !isRequisitesRoute && !isOneTimePaymentRoute && !authChecked) {
    return (
      <div className="min-h-screen w-full flex flex-col justify-center items-center bg-neutral-50 text-neutral-700 gap-3 antialiased font-sans">
        <Loader2 className="w-7 h-7 animate-spin text-black" />
        <p className="text-xs font-bold uppercase tracking-widest text-neutral-400">
          {lang === 'ru' ? 'Проверка доступа...' : lang === 'uz' ? 'Kirish tekshirilmoqda...' : 'Checking session...'}
        </p>
      </div>
    );
  }

  // White-list Gate (bypass if it's the guest blogger cabinet, requisites form, or one-time payment form)
  if (!isBloggerCabinetRoute && !isRequisitesRoute && !isOneTimePaymentRoute && (!currentUserEmail || !currentUserRole || !currentUser)) {
    return (
      <LoginView
        onLoginSuccess={handleLoginSuccess}
        lang={lang}
        setLang={handleSetLang}
        initialError={authError}
        localLoginEnabled={Boolean(localLoginEnabled)}
        localUsers={localUsers}
      />
    );
  }

  return (
    <div className={`flex bg-neutral-50 min-h-screen text-neutral-900 antialiased font-sans ${isSidebarCollapsed ? 'sidebar-collapsed' : ''} ${isTelegramWebApp ? 'telegram-webapp-view' : ''}`}>
      {/* Dynamic Navigation Rail Sidebar (Hidden on standalone routes) */}
      {!isTelegramWebApp && !isBloggerCabinetRoute && !isRequisitesRoute && !isOneTimePaymentRoute && !isTimelineSubdomain && (
        <Sidebar
          isCollapsed={isSidebarCollapsed}
          setIsCollapsed={setIsSidebarCollapsed}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          projectsCount={projects.length}
          integrationsCount={integrations.length}
          lang={lang}
          setLang={handleSetLang}
          userEmail={currentUserEmail || ''}
          userRole={currentUserRole}
          currentUser={activeUser || currentUser}
          onLogout={handleLogout}
          allowedPages={allowedPages}
        />
      )}

      {/* Mobile Top Header (Hidden on standalone routes) */}
      {!isBloggerCabinetRoute && !isRequisitesRoute && !isOneTimePaymentRoute && !isTimelineSubdomain && (
        <header className="fixed top-0 left-0 right-0 bg-white/95 border-b border-neutral-200/85 h-14 flex items-center justify-between px-4 z-40 md:hidden shadow-sm backdrop-blur-md">
          <div className="flex items-center gap-2">
            <span className="font-black text-xs tracking-wider uppercase text-neutral-800">
              Tezi.uz
            </span>
          </div>
          <div className="flex items-center gap-3">
            {/* Language switcher */}
            <div className="flex items-center bg-neutral-100 p-0.5 rounded-lg border border-neutral-200">
              {(['ru', 'uz', 'en'] as const).map((l) => (
                <button
                  key={l}
                  onClick={() => handleSetLang(l)}
                  className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase transition-all duration-100 ${lang === l
                    ? 'bg-white text-black shadow-sm'
                    : 'text-neutral-400 hover:text-neutral-600'
                    }`}
                >
                  {l}
                </button>
              ))}
            </div>

            {/* Logout button */}
            <button
              onClick={handleLogout}
              className="text-neutral-400 hover:text-red-500 transition-colors p-1"
              title="Logout"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Main Core View Area */}
      <main className={`flex-1 ${isTimelineSubdomain
        ? 'min-h-screen w-full p-2.5 sm:p-4 lg:px-6 lg:py-4'
        : activeTab === 'kanban'
          ? 'h-dvh overflow-hidden flex flex-col p-2 md:p-3 pt-16 md:pt-2.5 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-2'
          : (activeTab === 'projects' || activeTab === 'reports_feed' || activeTab === 'other_expenses' || activeTab === 'financier_workspace' || activeTab === 'other_payment_orders')
            ? 'overflow-y-auto h-dvh relative pt-16 p-3 sm:p-4 md:p-5 lg:px-6 lg:py-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pt-4 md:pb-5 lg:pb-4'
            : 'overflow-y-auto h-dvh relative pt-16 p-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:p-8 lg:p-12 md:pt-8 md:pb-8 lg:pb-12'
        }`}>
        {/* Dynamic Simulated Query Parameter Info Bar */}
        {!isTimelineSubdomain && simulatedUrlParams.platform && currentUserRole === 'super_admin' && (
          <div className="mb-6 p-4 bg-white border-2 border-black rounded-lg flex items-center justify-between text-left text-xs text-black shadow-sm">
            <div className="flex items-start gap-2.5">
              <Info className="w-4 h-4 text-black mt-0.5 shrink-0" />
              <div>
                <p className="font-bold">Blogger Cabinet Link Loaded</p>
                <p className="text-[11px] text-neutral-600">
                  Simulated route parameter: <code>?platform={simulatedUrlParams.platform}&slots_count={simulatedUrlParams.slotsCount}</code>.
                </p>
              </div>
            </div>
            <button
              onClick={() => setSimulatedUrlParams({})}
              className="text-[10px] font-bold uppercase text-neutral-500 hover:text-black px-2.5 py-1 bg-white border border-neutral-200 rounded-md shrink-0 ml-4"
            >
              Clear Route
            </button>
          </div>
        )}

        {/* Active Tab Router / Standalone Subdomain Gate */}
        {isTimelineSubdomain ? (
          <TimelineView
            projects={accessibleProjects}
            integrations={integrations}
            submissions={submissions}
            reports={reports}
            allowedUsers={allowedUsers}
            currentUserName={currentUserName}
            userEmail={currentUserEmail || ''}
            userRole={currentUserRole}
            lang={lang}
            setLang={handleSetLang}
            onLogout={handleLogout}
            allowedMetrics={
              (allowedUsers || []).find(
                (u) =>
                  u &&
                  u.email &&
                  currentUserEmail &&
                  u.email.toLowerCase() === currentUserEmail.toLowerCase()
              )?.allowedMetrics || [
                'deals',
                'spend',
                'total_slots',
                'slots_published',
                'slots_remaining',
                'financial_metrics',
              ]
            }
            onUpdateSlotSchedule={handleUpdateSlotSchedule}
            onUpdateProject={async (projectId, name, description, monthlyLimit) => {
              const p = projects.find((proj) => String(proj.id) === String(projectId));
              await handleEditProject(
                projectId,
                name,
                description,
                p?.telegramThreadId,
                monthlyLimit,
                p?.subdomain
              );
            }}
          />
        ) : isOneTimePaymentRoute ? (
          <OneTimePaymentView
            lang={lang}
            setLang={handleSetLang}
            isStandalone={true}
            onSubmit={async (payload) => {
              const res = await createOneTimePayment(payload);
              if (res?.payment) {
                setOneTimePayments((prev) => [res.payment, ...prev]);
                return res.payment;
              }
            }}
          />
        ) : isRequisitesRoute || activeTab === 'requisites' ? (
          <BloggerRequisitesView
            integrationToken={requisitesToken || activeRequisitesToken}
            integrations={integrations}
            onSubmitRequisites={async (id, data) => {
              await handleSubmitRequisites(id, data);
              handleRefreshAllData();
            }}
            onBack={activeTab === 'requisites' ? () => {
              setActiveTab('requisites_directory');
              setActiveRequisitesToken(undefined);
            } : undefined}
            lang={lang}
            setLang={handleSetLang}
          />
        ) : isBloggerCabinetRoute ? (
          <BloggerCabinetView
            projects={projects}
            integrations={integrations}
            submissions={submissions}
            onAddSubmission={handleAddSubmission}
            urlParams={simulatedUrlParams}
            lang={lang}
            userRole={currentUserRole}
            setLang={handleSetLang}
            loading={loading}
            cabinetNotFound={Boolean((initialBootstrap as any)?.cabinetNotFound)}
          />
        ) : (
          <>
            {activeTab === 'kanban' && (
              <KanbanView
                projects={accessibleProjects}
                integrations={integrations}
                columns={kanbanColumns}
                onUpdateColumns={handleUpdateKanbanColumns}
                onUpdateIntegrationStage={handleUpdateIntegrationStage}
                onAddIntegration={handleAddIntegrationToKanban}
                onEditIntegration={handleEditIntegration}
                onDeleteIntegration={(currentUserRole === 'super_admin' || currentUserRole === 'pr_manager') ? handleDeleteIntegration : undefined}
                lang={lang}
                userRole={currentUserRole}
                currentUserEmail={currentUserEmail}
                currentUserName={currentUserName}
                bloggerRequisitesList={bloggerRequisitesList}
                onOpenRequisitesDirectory={() => setActiveTab('requisites_directory')}
                onClearStage={currentUserRole === 'super_admin' ? handleClearKanbanStage : undefined}
                onRefreshSubscribers={handleRefreshIntegrationSubscribers}
                onResetSubscribersHistory={handleResetIntegrationSubscribersHistory}
                onAddManualSnapshot={handleAddIntegrationSubscriberHistory}
                onNavigateToReports={handleNavigateFromKanbanToReports}
                loading={loading}
              />
            )}
            {activeTab === 'requisites_directory' && (
              <BloggerRequisitesDirectoryView
                requisitesList={bloggerRequisitesList}
                integrations={integrations}
                projects={accessibleProjects}
                lang={lang}
                onOpenRequisitesPage={(integrationId) => {
                  setActiveRequisitesToken(integrationId);
                  setActiveTab('requisites');
                }}
                onRefresh={handleRefreshAllData}
              />
            )}

            {activeTab === 'projects' && (
              currentUserRole === 'executive' ? (
                <ExecutiveDashboardView
                  projects={accessibleProjects}
                  integrations={integrations}
                  reports={reports}
                  lang={lang}
                />
              ) : (
                <DashboardView
                  projects={accessibleProjects}
                  integrations={integrations}
                  submissions={submissions}
                  reports={reports}
                  onAddProject={handleAddProject}
                  onEditProject={handleEditProject}
                  onDeleteProject={handleDeleteProject}
                  onAddIntegration={handleAddIntegration}
                  onEditIntegration={handleEditIntegration}
                  onDeleteIntegration={handleDeleteIntegration}
                  lang={lang}
                  allowedMetrics={(allowedUsers || []).find(u => u && u.email && currentUserEmail && u.email.toLowerCase() === currentUserEmail.toLowerCase())?.allowedMetrics || ['deals', 'spend', 'total_slots', 'slots_published', 'slots_remaining', 'financial_metrics']}
                  userRole={currentUserRole}
                  currentUserName={currentUserName}
                  currentUserEmail={currentUserEmail}
                  loading={loading}
                  onNavigateToReports={(dealOrProjId: any, maybeBloggerName?: string, maybePaymentType?: any) => {
                    if (dealOrProjId && typeof dealOrProjId === 'object' && dealOrProjId.bloggerName) {
                      handleNavigateFromKanbanToReports(dealOrProjId);
                    } else {
                      const blogger = maybeBloggerName || '';
                      const clean = blogger.replace(/^[@#]/, '').trim().toLowerCase();
                      const matchedInt = integrations.find(i =>
                        String(i.projectId) === String(dealOrProjId) &&
                        i.bloggerName && i.bloggerName.replace(/^[@#]/, '').trim().toLowerCase() === clean
                      );
                      if (matchedInt) {
                        handleNavigateFromKanbanToReports(matchedInt);
                      } else {
                        setReportsInitialState({
                          projectId: dealOrProjId,
                          bloggerName: maybeBloggerName,
                          paymentType: maybePaymentType || undefined
                        });
                        setActiveTab('reports');
                      }
                    }
                  }}
                />
              )
            )}

            {activeTab === 'bloggers' && currentUserRole !== 'executive' && (
              <BloggersView
                projects={accessibleProjects}
                integrations={integrations}
                lang={lang}
                userRole={currentUserRole}
                onRefreshSubscribers={handleRefreshIntegrationSubscribers}
                onResetHistory={handleResetIntegrationSubscribersHistory}
                onAddManualSnapshot={handleAddIntegrationSubscriberHistory}
              />
            )}

            {activeTab === 'reports' && currentUserRole !== 'product_manager' && currentUserRole !== 'executive' && (
              <ReportsView
                projects={accessibleProjects}
                integrations={integrations}
                reports={reports}
                bloggerRequisitesList={bloggerRequisitesList}
                onAddReport={handleAddReport}
                lang={lang}
                userRole={currentUserRole}
                currentUserName={currentUserName}
                currentUserEmail={currentUserEmail}
                isWebApp={isTelegramWebApp}
                initialState={reportsInitialState}
                onClearInitialState={() => setReportsInitialState(null)}
              />
            )}

            {activeTab === 'reports_feed' && currentUserRole !== 'product_manager' && (
              <ReportsFeedView
                projects={accessibleProjects}
                integrations={integrations}
                submissions={submissions}
                reports={reports.filter((r) => r.paymentType !== 'other')}
                otherExpensesReports={reports.filter((r) => r.paymentType === 'other')}
                allReports={reports}
                lang={lang}
                userRole={currentUserRole}
                currentUserName={currentUserName}
                currentUserEmail={currentUserEmail}
                onDeleteReport={currentUserRole === 'super_admin' ? handleDeleteReport : undefined}
                onEditIntegration={handleEditIntegration}
                onDeleteIntegration={(currentUserRole === 'super_admin' || currentUserRole === 'pr_manager') ? handleDeleteIntegration : undefined}
                onEditReport={handleEditReport}
                title={translations[lang].reportsListTab || translations[lang].pageReportsFeed || (lang === 'ru' ? 'Список отчетов' : lang === 'uz' ? 'Hisobotlar ro‘yxati' : 'Reports List')}
                description={
                  lang === 'ru' ? 'Просматривайте все отчеты по блогерам и интеграциям.' :
                    lang === 'uz' ? 'Barcha bloggerlar va integratsiyalar bo‘yicha hisobotlarni ko‘ring.' :
                      'View all reports on bloggers and integrations.'
                }
                onNavigateToOtherExpenses={
                  currentUserRole !== 'product_manager' && currentUserRole !== 'executive' && hasPageAccess('other_expenses')
                    ? () => setActiveTab('other_expenses')
                    : undefined
                }
              />
            )}

            {activeTab === 'other_expenses' && currentUserRole !== 'product_manager' && currentUserRole !== 'executive' && (
              <ReportsFeedView
                projects={accessibleProjects}
                integrations={integrations}
                submissions={submissions}
                reports={reports.filter((r) => r.paymentType === 'other')}
                otherExpensesReports={reports.filter((r) => r.paymentType === 'other')}
                allReports={reports}
                lang={lang}
                userRole={currentUserRole}
                currentUserName={currentUserName}
                currentUserEmail={currentUserEmail}
                onDeleteReport={currentUserRole === 'super_admin' ? handleDeleteReport : undefined}
                onEditIntegration={handleEditIntegration}
                onDeleteIntegration={(currentUserRole === 'super_admin' || currentUserRole === 'pr_manager') ? handleDeleteIntegration : undefined}
                onEditReport={handleEditReport}
                title={translations[lang].otherExpensesTab}
                description={
                  lang === 'ru' ? 'Просматривайте все созданные прочие расходы.' :
                    lang === 'uz' ? 'Barcha yaratilgan boshqa xarajatlarni ko‘ring.' :
                      'View all created other expenses.'
                }
                onNavigateToReportsFeed={() => setActiveTab('reports_feed')}
              />
            )}

            {activeTab === 'blogger' && (
              <BloggerCabinetView
                projects={projects}
                integrations={integrations}
                submissions={submissions}
                onAddSubmission={handleAddSubmission}
                urlParams={simulatedUrlParams}
                lang={lang}
                userRole={currentUserRole}
                setLang={handleSetLang}
                loading={loading}
                cabinetNotFound={Boolean((initialBootstrap as any)?.cabinetNotFound)}
              />
            )}

            {activeTab === 'access' && currentUserRole === 'super_admin' && (
              <AccessManagementView
                allowedUsers={allowedUsers}
                projects={projects}
                allProjects={allProjects}
                subdomains={subdomains}
                onAddUser={handleAddUser}
                onEditUser={handleEditUser}
                onRemoveUser={handleRemoveUser}
                onUserUpdated={(updatedUser) => {
                  setAllowedUsers((prev) => prev.map((u) => (u.id === updatedUser.id ? updatedUser : u)));
                  if (currentUser && currentUser.id === updatedUser.id) {
                    setCurrentUser(updatedUser);
                  }
                }}
                onAddSubdomain={handleAddSubdomain}
                onUpdateSubdomain={handleUpdateSubdomain}
                onDeleteSubdomain={handleDeleteSubdomain}
                onMoveProjectSubdomain={handleMoveProjectSubdomain}
                onCreateProjectInSubdomain={handleCreateProjectInSubdomain}
                currentUserEmail={currentUserEmail}
                lang={lang}
              />
            )}

            {activeTab === 'financier_workspace' && (
              <FinancierWorkspaceView
                orders={otherPaymentOrders}
                oneTimePayments={oneTimePayments}
                integrations={integrations}
                kanbanColumns={kanbanColumns}
                projects={accessibleProjects}
                reports={reports}
                bloggerRequisitesList={bloggerRequisitesList}
                lang={lang}
                onPayOrder={handlePayOtherPaymentOrder}
                onUpdateOrder={async (id, payload) => {
                  const updated = await updateOtherPaymentOrder(id, payload);
                  setOtherPaymentOrders((prev) => prev.map((o) => (String(o.id) === String(id) ? updated : o)));
                  return updated;
                }}
                onCreateOrderFromOneTime={async (payload) => {
                  const created = await createOtherPaymentOrder(payload);
                  setOtherPaymentOrders((prev) => [created, ...prev]);
                  if (payload.oneTimePaymentId) {
                    setOneTimePayments((prev) =>
                      prev.map((p) =>
                        String(p.id) === String(payload.oneTimePaymentId) && p.status === 'new'
                          ? { ...p, status: 'ordered' }
                          : p
                      )
                    );
                  }
                  showToast(lang === 'ru' ? `Заказ #OP-${created.id} создан!` : `Buyurtma #OP-${created.id} yaratildi!`);
                  return created;
                }}
                onMarkOneTimePaid={async (id) => {
                  const updated = await updateOneTimePaymentStatus(id, 'paid');
                  setOneTimePayments((prev) => prev.map((p) => (String(p.id) === String(id) ? updated : p)));
                  showToast(lang === 'ru' ? 'Одноразовый платёж отмечен оплаченным!' : 'To‘langan deb belgilandi!');
                  return updated;
                }}
                onNavigateToBloggerReport={(integration, _paymentType) => {
                  handleNavigateFromKanbanToReports(integration);
                }}
              />
            )}

            {activeTab === 'other_payment_orders' && (
              <OtherPaymentOrdersView
                orders={otherPaymentOrders}
                projects={accessibleProjects}
                lang={lang}
                userRole={currentUserRole}
                currentUserName={currentUserName}
                currentUserEmail={currentUserEmail}
                onCreateOrder={async (payload) => {
                  const created = await createOtherPaymentOrder(payload);
                  setOtherPaymentOrders((prev) => [created, ...prev]);
                  showToast(
                    lang === 'ru'
                      ? `Заказ #OP-${created.id} создан!`
                      : lang === 'uz'
                        ? `Buyurtma #OP-${created.id} yaratildi!`
                        : `Order #OP-${created.id} created!`
                  );
                  return created;
                }}
                onUpdateOrder={async (id, payload) => {
                  const prevOrder = otherPaymentOrders.find((o) => String(o.id) === String(id));
                  const updated = await updateOtherPaymentOrder(id, payload);
                  setOtherPaymentOrders((prev) => prev.map((o) => (String(o.id) === String(id) ? updated : o)));
                  if (updated.status === 'paid' && updated.oneTimePaymentId) {
                    setOneTimePayments((prev) =>
                      prev.map((p) =>
                        String(p.id) === String(updated.oneTimePaymentId)
                          ? { ...p, status: 'paid' }
                          : p
                      )
                    );
                  } else if (prevOrder?.status === 'paid' && updated.status === 'pending') {
                    if (prevOrder.reportId) {
                      setReports((prev) => prev.filter((r) => String(r.id) !== String(prevOrder.reportId)));
                    }
                    if (updated.oneTimePaymentId) {
                      setOneTimePayments((prev) =>
                        prev.map((p) =>
                          String(p.id) === String(updated.oneTimePaymentId)
                            ? { ...p, status: 'ordered' }
                            : p
                        )
                      );
                    }
                  }
                  return updated;
                }}
                onDeleteOrder={async (id) => {
                  await deleteOtherPaymentOrder(id);
                  setOtherPaymentOrders((prev) => prev.filter((o) => String(o.id) !== String(id)));
                }}
                onPayOrder={handlePayOtherPaymentOrder}
                onCreateReportFromOrder={
                  (currentUserRole === 'super_admin' || currentUserRole === 'financier') && hasPageAccess('reports')
                    ? (order) => {
                        setPendingOrderIdForReport(order.id);
                        setReportsInitialState({
                          paymentType: 'other',
                          projectId: order.projectId || undefined,
                          destination: order.purpose,
                          totalAmount: order.amount,
                          comments: `Заказ #OP-${order.id} | Кому: ${order.recipient} | Реквизиты: ${order.cardOrRequisites}${order.comments ? ` | ${order.comments}` : ''}`,
                        });
                        setActiveTab('reports');
                      }
                    : undefined
                }
              />
            )}

            {activeTab === 'logs' && currentUserRole === 'super_admin' && (
              <LogsView
                lang={lang}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (Hidden on standalone routes) */}
      {!isBloggerCabinetRoute && !isRequisitesRoute && !isOneTimePaymentRoute && !isTimelineSubdomain && (
        <nav
          className="fixed bottom-0 left-0 right-0 bg-white/95 border-t border-neutral-200/90 z-40 md:hidden shadow-lg backdrop-blur-md overflow-x-auto"
          style={{ paddingBottom: 'max(0px, env(safe-area-inset-bottom))' }}
        >
          <div className="flex items-center justify-around min-w-full h-16 px-1 gap-1">
            {/* Financier Workspace Tab */}
            {hasPageAccess('financier_workspace') && (
              <button
                onClick={() => setActiveTab('financier_workspace')}
                className={`flex flex-col items-center justify-center flex-1 min-w-[58px] py-1 text-center transition-all duration-150 ${activeTab === 'financier_workspace' ? 'text-black scale-105 font-black' : 'text-neutral-400 hover:text-neutral-600'
                  }`}
              >
                <Wallet className="w-5 h-5" />
                <span className="text-[9px] font-bold mt-1 truncate max-w-[65px]">
                  {lang === 'ru' ? 'Финансист' : lang === 'uz' ? 'Moliyachi' : 'Financier'}
                </span>
              </button>
            )}

            {/* Projects Tab */}
            {hasPageAccess('projects') && (
              <button
                onClick={() => setActiveTab('projects')}
                className={`flex flex-col items-center justify-center flex-1 min-w-[58px] py-1 text-center transition-all duration-150 ${activeTab === 'projects' ? 'text-black scale-105 font-black' : 'text-neutral-400 hover:text-neutral-600'
                  }`}
              >
                <FolderKanban className="w-5 h-5" />
                <span className="text-[9px] font-bold mt-1 truncate max-w-[65px]">
                  {lang === 'ru' ? 'Проекты' : lang === 'uz' ? 'Loyihalar' : 'Projects'}
                </span>
              </button>
            )}

            {/* Timeline External Subdomain Link (Opens in New Tab) */}
            {hasPageAccess('timeline') && (
              <a
                href={timelineExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center justify-center flex-1 min-w-[58px] py-1 text-center transition-all duration-150 text-indigo-600 hover:text-indigo-800"
              >
                <CalendarClock className="w-5 h-5" />
                <span className="text-[9px] font-bold mt-1 truncate max-w-[65px]">
                  {lang === 'ru' ? 'Таймлайн' : lang === 'uz' ? 'Taymlayn' : 'Timeline'}
                </span>
              </a>
            )}

            {/* Kanban Tab */}
            {hasPageAccess('kanban') && (
              <button
                onClick={() => setActiveTab('kanban')}
                className={`flex flex-col items-center justify-center flex-1 min-w-[58px] py-1 text-center transition-all duration-150 ${activeTab === 'kanban' ? 'text-black scale-105 font-black' : 'text-neutral-400 hover:text-neutral-600'
                  }`}
              >
                <Kanban className="w-5 h-5" />
                <span className="text-[9px] font-bold mt-1 truncate max-w-[65px]">
                  {lang === 'ru' ? 'Канбан' : lang === 'uz' ? 'Kanban' : 'Kanban'}
                </span>
              </button>
            )}

            {/* Bloggers Tab */}
            {hasPageAccess('bloggers') && (
              <button
                onClick={() => setActiveTab('bloggers')}
                className={`flex flex-col items-center justify-center flex-1 min-w-[58px] py-1 text-center transition-all duration-150 ${activeTab === 'bloggers' ? 'text-black scale-105 font-black' : 'text-neutral-400 hover:text-neutral-600'
                  }`}
              >
                <Users className="w-5 h-5" />
                <span className="text-[9px] font-bold mt-1 truncate max-w-[65px]">
                  {lang === 'ru' ? 'Блогеры' : lang === 'uz' ? 'Bloggerlar' : 'Bloggers'}
                </span>
              </button>
            )}

            {/* Create Report Tab */}
            {currentUserRole !== 'product_manager' && hasPageAccess('reports') && (
              <button
                onClick={() => setActiveTab('reports')}
                className={`flex flex-col items-center justify-center flex-1 min-w-[58px] py-1 text-center transition-all duration-150 ${activeTab === 'reports' ? 'text-black scale-105 font-black' : 'text-neutral-400 hover:text-neutral-600'
                  }`}
              >
                <FilePlus className="w-5 h-5" />
                <span className="text-[9px] font-bold mt-1 truncate max-w-[65px]">
                  {lang === 'ru' ? 'Отчет' : lang === 'uz' ? 'Hisobot' : 'Report'}
                </span>
              </button>
            )}

            {/* Payment Orders Tab */}
            {hasPageAccess('other_payment_orders') && (
              <button
                onClick={() => setActiveTab('other_payment_orders')}
                className={`flex flex-col items-center justify-center flex-1 min-w-[58px] py-1 text-center transition-all duration-150 ${activeTab === 'other_payment_orders' ? 'text-black scale-105 font-black' : 'text-neutral-400 hover:text-neutral-600'
                  }`}
              >
                <Banknote className="w-5 h-5" />
                <span className="text-[9px] font-bold mt-1 truncate max-w-[65px]">
                  {lang === 'ru' ? 'Платежи' : lang === 'uz' ? 'Buyurtma' : 'Orders'}
                </span>
              </button>
            )}

            {/* Reports Feed Tab */}
            {currentUserRole !== 'product_manager' && hasPageAccess('reports_feed') && (
              <button
                onClick={() => setActiveTab('reports_feed')}
                className={`flex flex-col items-center justify-center flex-1 min-w-[58px] py-1 text-center transition-all duration-150 ${activeTab === 'reports_feed' ? 'text-black scale-105 font-black' : 'text-neutral-400 hover:text-neutral-600'
                  }`}
              >
                <FileText className="w-5 h-5" />
                <span className="text-[9px] font-bold mt-1 truncate max-w-[65px]">
                  {lang === 'ru' ? 'Лента' : lang === 'uz' ? 'Lenta' : 'Feed'}
                </span>
              </button>
            )}

            {/* Blogger Cabinet Tab */}
            {currentUserRole === 'super_admin' && (
              <button
                onClick={() => setActiveTab('blogger')}
                className={`flex flex-col items-center justify-center flex-1 min-w-[58px] py-1 text-center transition-all duration-150 ${activeTab === 'blogger' ? 'text-black scale-105 font-black' : 'text-neutral-400 hover:text-neutral-600'
                  }`}
              >
                <UserSquare2 className="w-5 h-5" />
                <span className="text-[9px] font-bold mt-1 truncate max-w-[65px]">
                  {lang === 'ru' ? 'Кабинет' : lang === 'uz' ? 'Kabinet' : 'Cabinet'}
                </span>
              </button>
            )}

            {/* Access Management Tab */}
            {currentUserRole === 'super_admin' && (
              <button
                onClick={() => setActiveTab('access')}
                className={`flex flex-col items-center justify-center flex-1 min-w-[58px] py-1 text-center transition-all duration-150 ${activeTab === 'access' ? 'text-black scale-105 font-black' : 'text-neutral-400 hover:text-neutral-600'
                  }`}
              >
                <Shield className="w-5 h-5" />
                <span className="text-[9px] font-bold mt-1 truncate max-w-[65px]">
                  {lang === 'ru' ? 'Доступ' : lang === 'uz' ? 'Ruxsat' : 'Access'}
                </span>
              </button>
            )}

            {/* System Logs Tab */}
            {currentUserRole === 'super_admin' && (
              <a
                href="/log-viewer"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center justify-center flex-1 min-w-[58px] py-1 text-center transition-all duration-150 text-neutral-400 hover:text-black"
                title="Log Viewer"
              >
                <ScrollText className="w-5 h-5" />
                <span className="text-[9px] font-bold mt-1 truncate max-w-[65px]">
                  Log Viewer
                </span>
              </a>
            )}
          </div>
        </nav>
      )}

      {/* Global Toast Notification */}
      {toastNotification && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className={`flex items-start gap-3 p-3.5 rounded-2xl shadow-xl border backdrop-blur-md ${toastNotification.type === 'error'
            ? 'bg-rose-900/95 text-white border-rose-700 shadow-rose-900/20'
            : toastNotification.type === 'info'
              ? 'bg-slate-900/95 text-white border-slate-700 shadow-slate-900/20'
              : 'bg-emerald-950/95 text-white border-emerald-700 shadow-emerald-900/20'
            }`}>
            {toastNotification.type === 'error' ? (
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            ) : toastNotification.type === 'info' ? (
              <Info className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            )}
            <div className="flex-1 text-xs font-semibold leading-relaxed">
              {toastNotification.message}
            </div>
            <button
              type="button"
              onClick={() => setToastNotification(null)}
              className="text-white/60 hover:text-white p-1 rounded-lg transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

