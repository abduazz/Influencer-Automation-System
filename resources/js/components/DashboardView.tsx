/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  Project,
  Integration,
  SlotConfig,
  BloggerSubmission,
  Report
} from '../data/mockData';
import { getCabinetUrl } from '../utils/url';
import { copyToClipboard } from '../utils/clipboard';
import { getPlatformBadgeClasses, formatTelegramLink, formatTelegramHandle } from '../utils/platform';
import { cleanAmount, formatPrice } from '../utils/format';
import {
  Plus,
  Trash2,
  Edit3,
  ExternalLink,
  HelpCircle,
  Coins,
  Layers,
  Users,
  Calendar,
  Tv2,
  FileCode,
  Check,
  AlertCircle,
  Sparkles,
  X,
  Link,
  Send,
  User,
  Clock,
  Search
} from 'lucide-react';
import { Language, translations } from '../translations';
import {
  normalizeSearchTokens,
  matchesSearchTokens,
  buildProjectSearchHaystack,
  buildIntegrationSearchHaystack
} from '../utils/search';
import {
  getReportsForIntegration,
  getIntegrationPaymentMeta,
  IntegrationPaymentMeta
} from '../utils/integrationPayments';

interface DashboardViewProps {
  projects: Project[];
  integrations: Integration[];
  submissions: BloggerSubmission[];
  reports?: Report[];
  onAddProject: (project: Omit<Project, 'id' | 'createdAt'>) => void;
  onEditProject?: (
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
  ) => void;
  onDeleteProject: (id: string) => void;
  onAddIntegration: (integration: Omit<Integration, 'id' | 'paidAmount' | 'bloggerCabinetToken'> & { totalAmount?: number; paidAmount?: number }) => void;
  onEditIntegration: (id: string, integration: Partial<Integration>) => void;
  onDeleteIntegration: (id: string) => void;
  lang: Language;
  allowedMetrics?: string[];
  userRole?: string | null;
  currentUserName?: string | null;
  currentUserEmail?: string | null;
  onNavigateToReports?: (projectId: string, bloggerName: string, paymentType: 'remaining') => void;
  loading?: boolean;
}

const cleanTelegramThreadInput = (val: string): string => {
  const trimmed = val.trim();
  if (/^https?:\/\/t\.me\/c\/\d+\/(\d+)/i.test(trimmed)) {
    const m = trimmed.match(/t\.me\/c\/\d+\/(\d+)/i);
    if (m) return m[1];
  }
  if (/^https?:\/\/t\.me\//i.test(trimmed)) {
    const m = trimmed.match(/\/(\d+)\/?$/);
    if (m) return m[1];
  }
  return trimmed;
};

const cleanTelegramChatInput = (val: string): string => {
  let trimmed = val.trim();
  if (/^https?:\/\/t\.me\/c\/(\d+)/i.test(trimmed)) {
    const m = trimmed.match(/t\.me\/c\/(\d+)/i);
    if (m) return '-100' + m[1];
  }
  if (trimmed.startsWith('-100') || trimmed.startsWith('-')) {
    return trimmed;
  }
  if (trimmed.startsWith('100') && trimmed.length >= 11) {
    return '-' + trimmed;
  }
  if (/^\d{8,}$/.test(trimmed)) {
    return '-100' + trimmed;
  }
  return trimmed;
};

export default function DashboardView({
  projects,
  integrations,
  submissions,
  reports = [],
  onAddProject,
  onEditProject,
  onDeleteProject,
  onAddIntegration,
  onEditIntegration,
  onDeleteIntegration,
  lang,
  allowedMetrics = ['deals', 'spend', 'total_slots', 'slots_published', 'slots_remaining', 'financial_metrics'],
  userRole,
  currentUserName,
  currentUserEmail,
  onNavigateToReports,
  loading = false
}: DashboardViewProps) {
  // Current active project selection
  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    const saved = localStorage.getItem('tezi_dashboard_project_id');
    if (saved && projects && projects.some(p => p.id === saved)) return saved;
    return projects[0]?.id || '';
  });

  const handleSelectProject = (id: string) => {
    setSelectedProjectId(id);
    localStorage.setItem('tezi_dashboard_project_id', id);
  };

  useEffect(() => {
    if (projects && projects.length > 0) {
      const saved = localStorage.getItem('tezi_dashboard_project_id');
      if (saved && projects.some(p => p.id === saved)) {
        if (selectedProjectId !== saved) {
          setSelectedProjectId(saved);
        }
      } else if (!selectedProjectId || !projects.some(p => p.id === selectedProjectId)) {
        setSelectedProjectId(projects[0].id);
      }
    }
  }, [projects]);

  const t = translations[lang] || translations['ru'] || {};

  // Modals / forms state
  const [showAddProjectModal, setShowAddProjectModal] = useState(false);
  const [showAddIntegrationModal, setShowAddIntegrationModal] = useState(false);
  const [editingIntegration, setEditingIntegration] = useState<Integration | null>(null);
  const [selectedIntegrationForDetails, setSelectedIntegrationForDetails] = useState<Integration | null>(null);
  const [copiedCabinetLink, setCopiedCabinetLink] = useState(false);
  const [filterStartDate, setFilterStartDate] = useState<string>('');
  const [filterEndDate, setFilterEndDate] = useState<string>('');
  const [projectSearchQuery, setProjectSearchQuery] = useState<string>('');
  const [integrationSearchQuery, setIntegrationSearchQuery] = useState<string>('');

  const datePresets = useMemo(() => {
    const nowDate = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    const todayYmd = toYmd(nowDate);

    const d7 = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 6);
    const sevenDaysYmd = toYmd(d7);

    const d30 = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 29);
    const thirtyDaysYmd = toYmd(d30);

    const curYear = nowDate.getFullYear();
    const curMonth = nowDate.getMonth();
    const curMonthStart = `${curYear}-${pad(curMonth + 1)}-01`;
    const lastDayCurMonth = new Date(curYear, curMonth + 1, 0).getDate();
    const curMonthEnd = `${curYear}-${pad(curMonth + 1)}-${pad(lastDayCurMonth)}`;

    const prevMonthDate = new Date(curYear, curMonth - 1, 1);
    const prevYear = prevMonthDate.getFullYear();
    const prevMonth = prevMonthDate.getMonth();
    const prevMonthStart = `${prevYear}-${pad(prevMonth + 1)}-01`;
    const lastDayPrevMonth = new Date(prevYear, prevMonth + 1, 0).getDate();
    const prevMonthEnd = `${prevYear}-${pad(prevMonth + 1)}-${pad(lastDayPrevMonth)}`;

    return {
      today: { start: todayYmd, end: todayYmd },
      sevenDays: { start: sevenDaysYmd, end: todayYmd },
      thirtyDays: { start: thirtyDaysYmd, end: todayYmd },
      thisMonth: { start: curMonthStart, end: curMonthEnd },
      lastMonth: { start: prevMonthStart, end: prevMonthEnd },
    };
  }, []);

  const toggleDatePreset = (start: string, end: string) => {
    if (filterStartDate === start && filterEndDate === end) {
      setFilterStartDate('');
      setFilterEndDate('');
    } else {
      setFilterStartDate(start);
      setFilterEndDate(end);
    }
  };

  // Accounting mode: 'cash' (by payment date) vs 'published_slots' (by slot delivery date)
  const [accountingMode, setAccountingMode] = useState<'cash' | 'published_slots'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('accounting_view_mode');
      if (saved === 'published_slots' || saved === 'cash') return saved;
    }
    return 'cash';
  });

  const handleAccountingModeChange = (mode: 'cash' | 'published_slots') => {
    setAccountingMode(mode);
    if (typeof window !== 'undefined') {
      localStorage.setItem('accounting_view_mode', mode);
      window.dispatchEvent(new Event('accounting_mode_changed'));
    }
  };

  useEffect(() => {
    const handleSync = () => {
      const saved = localStorage.getItem('accounting_view_mode');
      if (saved === 'cash' || saved === 'published_slots') {
        setAccountingMode(saved);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowAddProjectModal(false);
        setShowEditProjectModal(false);
        setShowAddIntegrationModal(false);
        setEditingIntegration(null);
        setSelectedIntegrationForDetails(null);
      }
    };
    window.addEventListener('storage', handleSync);
    window.addEventListener('accounting_mode_changed', handleSync);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('accounting_mode_changed', handleSync);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // New Project Form state
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectPrefix, setNewProjectPrefix] = useState('');
  const [newProjectDesc, setNewProjectDesc] = useState('');
  const [newProjectThreadId, setNewProjectThreadId] = useState('');
  const [newProjectSubmissionsThreadId, setNewProjectSubmissionsThreadId] = useState('');
  const [newProjectChatId, setNewProjectChatId] = useState('');
  const [newProjectTopicId, setNewProjectTopicId] = useState('');
  const [newProjectSubmissionsTopicId, setNewProjectSubmissionsTopicId] = useState('');
  const [newProjectMonthlyLimit, setNewProjectMonthlyLimit] = useState('');
  const [newProjectSubdomain, setNewProjectSubdomain] = useState('1');

  // Edit Project Form state
  const [showEditProjectModal, setShowEditProjectModal] = useState(false);
  const [editProjectName, setEditProjectName] = useState('');
  const [editProjectPrefix, setEditProjectPrefix] = useState('');
  const [editProjectDesc, setEditProjectDesc] = useState('');
  const [editProjectThreadId, setEditProjectThreadId] = useState('');
  const [editProjectSubmissionsThreadId, setEditProjectSubmissionsThreadId] = useState('');
  const [editProjectChatId, setEditProjectChatId] = useState('');
  const [editProjectTopicId, setEditProjectTopicId] = useState('');
  const [editProjectSubmissionsTopicId, setEditProjectSubmissionsTopicId] = useState('');
  const [editProjectMonthlyLimit, setEditProjectMonthlyLimit] = useState('');
  const [editProjectSubdomain, setEditProjectSubdomain] = useState('1');

  // New / Editing Integration Form state
  const [bloggerName, setBloggerName] = useState('');
  const [bloggerPageLink, setBloggerPageLink] = useState('');
  const [telegramUsername, setTelegramUsername] = useState('');
  const [startDate, setStartDate] = useState('2026-07-10');
  const [endDate, setEndDate] = useState('2026-07-17');
  const [platform, setPlatform] = useState<'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok'>('Telegram');
  const [referralLink, setReferralLink] = useState('');
  const [pricePerSlot, setPricePerSlot] = useState<number>(150);
  const [slotsCount, setSlotsCount] = useState<number>(1);
  const [calculatedTotal, setCalculatedTotal] = useState<number>(150);

  const [customizeSlots, setCustomizeSlots] = useState<boolean>(false);
  const [slotGroups, setSlotGroups] = useState<{ quantity: number; platform: 'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok'; format: string }[]>([]);

  const getDefaultFormat = (plat: 'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok') => {
    if (plat === 'Instagram') return 'Stories';
    if (plat === 'Telegram') return 'Post';
    if (plat === 'YouTube') return 'Shorts';
    if (plat === 'TikTok') return 'VideoPost';
    return 'Post';
  };

  const groupSlots = (flatConfigs: SlotConfig[]): { quantity: number; platform: 'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok'; format: string }[] => {
    const groups: { quantity: number; platform: 'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok'; format: string }[] = [];
    flatConfigs.forEach(slot => {
      const existing = groups.find(g => g.platform === slot.platform && g.format === slot.format);
      if (existing) {
        existing.quantity += 1;
      } else {
        groups.push({ quantity: 1, platform: slot.platform, format: slot.format });
      }
    });
    return groups;
  };

  // Recalculate dynamic total amount on input change
  useEffect(() => {
    setCalculatedTotal(pricePerSlot * slotsCount);
  }, [pricePerSlot, slotsCount]);

  // Reset slots configuration customization if slotsCount changes
  useEffect(() => {
    setCustomizeSlots(false);
    setSlotGroups([]);
  }, [slotsCount]);

  // Helper trigger to reset add modal
  const openAddIntegration = () => {
    setEditingIntegration(null);
    setBloggerName('');
    setBloggerPageLink('');
    setStartDate(new Date().toISOString().split('T')[0]);

    // Set standard 14 days campaign window
    const defaultEnd = new Date();
    defaultEnd.setDate(defaultEnd.getDate() + 14);
    setEndDate(defaultEnd.toISOString().split('T')[0]);

    setPlatform('Telegram');
    setReferralLink('');
    setPricePerSlot(150);
    setSlotsCount(1);
    setCalculatedTotal(150);
    setCustomizeSlots(false);
    setSlotGroups([]);
    setShowAddIntegrationModal(true);
  };

  const handleReorderIntegration = (integration: Integration) => {
    if (onNavigateToReports) {
      onNavigateToReports(integration);
      return;
    }
    setEditingIntegration(null);
    setBloggerName(integration.bloggerName);
    setBloggerPageLink(integration.bloggerPageLink || '');
    setTelegramUsername(integration.telegramUsername || '');
    setStartDate(new Date().toISOString().split('T')[0]);

    const defaultEnd = new Date();
    defaultEnd.setDate(defaultEnd.getDate() + 14);
    setEndDate(defaultEnd.toISOString().split('T')[0]);

    setPlatform(integration.platform);
    setReferralLink(integration.referralLink || '');
    const price = Number(integration.pricePerSlot) || 0;
    const slots = integration.slotsCount && integration.slotsCount > 0 ? integration.slotsCount : 4;
    setPricePerSlot(price);
    setSlotsCount(slots);
    setCalculatedTotal(price * slots);
    setCustomizeSlots(false);
    setSlotGroups([]);
    if (integration.projectId) {
      setSelectedProjectId(integration.projectId);
    }
    setShowAddIntegrationModal(true);
  };

  const openEditIntegration = (integration: Integration) => {
    setEditingIntegration(integration);
    setBloggerName(integration.bloggerName);
    setBloggerPageLink(integration.bloggerPageLink || '');
    setTelegramUsername(integration.telegramUsername || '');
    setStartDate(integration.startDate);
    setEndDate(integration.endDate);
    setPlatform(integration.platform);
    setReferralLink(integration.referralLink);
    setPricePerSlot(integration.pricePerSlot);
    setSlotsCount(integration.slotsCount);
    setCalculatedTotal(integration.totalAmount);
    if (integration.slotsConfig && integration.slotsConfig.length > 0) {
      setCustomizeSlots(true);
      setSlotGroups(groupSlots(integration.slotsConfig));
    } else {
      setCustomizeSlots(false);
      setSlotGroups([]);
    }
  };

  // Submit operations
  const handleSubmitProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    onAddProject({
      name: newProjectName.trim(),
      prefix: newProjectPrefix.trim() ? newProjectPrefix.trim().toUpperCase() : undefined,
      description: newProjectDesc.trim(),
      telegramThreadId: cleanTelegramThreadInput(newProjectThreadId) || undefined,
      telegramSubmissionsThreadId: cleanTelegramThreadInput(newProjectSubmissionsThreadId) || undefined,
      telegramChatId: cleanTelegramChatInput(newProjectChatId) || undefined,
      telegramTopicId: cleanTelegramThreadInput(newProjectTopicId) || undefined,
      telegramSubmissionsTopicId: cleanTelegramThreadInput(newProjectSubmissionsTopicId) || undefined,
      monthlyLimit: newProjectMonthlyLimit ? parseInt(newProjectMonthlyLimit, 10) : null,
      subdomain: newProjectSubdomain || '1',
    });
    setNewProjectName('');
    setNewProjectPrefix('');
    setNewProjectDesc('');
    setNewProjectThreadId('');
    setNewProjectSubmissionsThreadId('');
    setNewProjectChatId('');
    setNewProjectTopicId('');
    setNewProjectSubmissionsTopicId('');
    setNewProjectMonthlyLimit('');
    setNewProjectSubdomain('1');
    setShowAddProjectModal(false);
  };

  const handleSubmitEditProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !editProjectName.trim()) return;
    if (onEditProject) {
      onEditProject(
        selectedProject.id,
        editProjectName.trim(),
        editProjectDesc.trim(),
        cleanTelegramThreadInput(editProjectThreadId) || undefined,
        editProjectMonthlyLimit ? parseInt(editProjectMonthlyLimit, 10) : null,
        editProjectSubdomain || '1',
        editProjectPrefix.trim() ? editProjectPrefix.trim().toUpperCase() : undefined,
        cleanTelegramChatInput(editProjectChatId) || undefined,
        cleanTelegramThreadInput(editProjectTopicId) || undefined,
        cleanTelegramThreadInput(editProjectSubmissionsThreadId) || undefined,
        cleanTelegramThreadInput(editProjectSubmissionsTopicId) || undefined
      );
    }
    setShowEditProjectModal(false);
  };

  const handleSubmitIntegration = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bloggerName.trim() || !startDate) return;

    let finalSlotsConfig: SlotConfig[] = [];
    if (customizeSlots) {
      const currentSum = slotGroups.reduce((acc, g) => acc + g.quantity, 0);
      if (currentSum !== slotsCount) {
        alert(lang === 'ru'
          ? `Пожалуйста, настройте все слоты. Настроено ${currentSum} из ${slotsCount}.`
          : lang === 'uz'
            ? `Iltimos, barcha slotlarni sozlang. Sozlangan: ${currentSum} ta (${slotsCount} tadan).`
            : `Please configure all slots. Configured ${currentSum} out of ${slotsCount}.`
        );
        return;
      }
      slotGroups.forEach(g => {
        for (let i = 0; i < g.quantity; i++) {
          finalSlotsConfig.push({ platform: g.platform, format: g.format });
        }
      });
    } else {
      for (let i = 0; i < slotsCount; i++) {
        finalSlotsConfig.push({
          platform: platform,
          format: getDefaultFormat(platform)
        });
      }
    }

    const calculatedTotalAmount = pricePerSlot * slotsCount;
    const effectiveEndDate = endDate || (startDate ? new Date(new Date(startDate).getTime() + 14 * 86400000).toISOString().split('T')[0] : new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0]);

    if (editingIntegration) {
      let preservedSlotsConfig = finalSlotsConfig;
      if (!customizeSlots && editingIntegration.slotsConfig && editingIntegration.slotsConfig.length > 0) {
        preservedSlotsConfig = [...editingIntegration.slotsConfig];
        if (preservedSlotsConfig.length < slotsCount) {
          for (let i = preservedSlotsConfig.length; i < slotsCount; i++) {
            preservedSlotsConfig.push({
              platform: platform,
              format: getDefaultFormat(platform)
            });
          }
        } else if (preservedSlotsConfig.length > slotsCount) {
          preservedSlotsConfig = preservedSlotsConfig.slice(0, slotsCount);
        }
      }

      onEditIntegration(editingIntegration.id, {
        bloggerName: bloggerName.trim(),
        bloggerPageLink: bloggerPageLink.trim(),
        telegramUsername: telegramUsername.trim() || undefined,
        startDate,
        endDate: effectiveEndDate,
        platform,
        referralLink: referralLink.trim() || undefined,
        pricePerSlot,
        slotsCount,
        totalAmount: calculatedTotalAmount,
        paidSlotsCount: editingIntegration.paidSlotsCount,
        paidAmount: editingIntegration.paidAmount,
        slotsConfig: preservedSlotsConfig
      });
      setEditingIntegration(null);
    } else {
      const targetProjectId = selectedProjectId || (selectedProject ? selectedProject.id : (projects[0]?.id || ''));
      onAddIntegration({
        projectId: targetProjectId,
        bloggerName: bloggerName.trim(),
        bloggerPageLink: bloggerPageLink.trim(),
        telegramUsername: telegramUsername.trim() || undefined,
        startDate,
        endDate: effectiveEndDate,
        platform,
        referralLink: referralLink.trim() || undefined,
        pricePerSlot,
        slotsCount,
        totalAmount: calculatedTotalAmount,
        paidSlotsCount: slotsCount,
        paidAmount: calculatedTotalAmount,
        status: 'active',
        kanbanStage: 'paid_in_progress',
        slotsConfig: finalSlotsConfig,
        createdBy: currentUserName || currentUserEmail || undefined
      });
      setEditingIntegration(null);
      setTelegramUsername('');
      setIntegrationSearchQuery('');
    }
    setShowAddIntegrationModal(false);
  };

  // Resolve project metadata
  const selectedProject = projects.find(p => p.id === selectedProjectId) || projects[0];
  const activeProjectIntegrations = selectedProject
    ? integrations.filter(i => i.projectId === selectedProject.id)
    : [];

  const [integrationFilter, setIntegrationFilter] = useState<'active' | 'all'>(() => {
    return (localStorage.getItem('tezi_dashboard_integration_filter') as 'active' | 'all') || 'active';
  });

  const handleFilterChange = (filter: 'active' | 'all') => {
    setIntegrationFilter(filter);
    localStorage.setItem('tezi_dashboard_integration_filter', filter);
  };

  // Helper to identify pure preliminary pipeline leads (wishlist/negotiation/requisites_pending or deals without agreed budget)
  const isPreliminaryLead = (item: Integration) => {
    const hasNoFinancials = Number(item.totalAmount || 0) === 0 && Number(item.paidAmount || 0) === 0;
    const isPipelineStage = Boolean(item.kanbanStage && ['wishlist', 'negotiation', 'requisites_pending', 'backlog', 'none'].includes(String(item.kanbanStage).toLowerCase()));
    return hasNoFinancials || isPipelineStage;
  };

  // Filtered by stage/active status first
  const displayProjectIntegrations = activeProjectIntegrations.filter((item) => {
    if (integrationFilter === 'active') {
      return !isPreliminaryLead(item);
    }
    return true;
  });

  const getEffectivePricePerSlot = (item: Integration, slotsTotal: number): number => {
    const totalAmt = Number(item.totalAmount) || 0;
    if (totalAmt > 0 && slotsTotal > 0) {
      return totalAmt / slotsTotal;
    }
    return Number(item.pricePerSlot) || 0;
  };

  const paymentMetaByIntegrationId = useMemo(() => {
    const map = new Map<string, IntegrationPaymentMeta>();
    if (!Array.isArray(integrations)) return map;
    for (const item of integrations) {
      if (!item || item.id === undefined || item.id === null) continue;
      const matchingReports = getReportsForIntegration(item, reports);
      map.set(String(item.id), getIntegrationPaymentMeta(item, matchingReports));
    }
    return map;
  }, [integrations, reports]);

  // Helper to check if an integration belongs to the filtered period:
  // 1. Contract startDate in period
  // 2. OR any slot was published in period (delivered output)
  // 3. OR any slot was scheduled in period
  // 4. OR any cash payment was received in period
  const isIntegrationInPeriod = (item: Integration) => {
    if (!filterStartDate && !filterEndDate) return true;

    // 1. Contract startDate
    const startYmd = item.startDate ? String(item.startDate).slice(0, 10) : '';
    if (startYmd && (!filterStartDate || startYmd >= filterStartDate) && (!filterEndDate || startYmd <= filterEndDate)) {
      return true;
    }

    // 2. Deliverables / published or scheduled slots in period
    const sub = (submissions || []).find(s => String(s.integrationId) === String(item.id));
    const configs = item.slotsConfig || [];
    const count = Math.max(Number(item.slotsCount) || 0, 1);
    for (let sIdx = 1; sIdx <= count; sIdx++) {
      const cfg = configs[sIdx - 1] || {};
      const slotKey = `slot_${sIdx}`;
      const subUrl = (sub?.data?.[slotKey] ? String(sub.data[slotKey]) : '').trim();
      const isPub = Boolean(cfg.isPublished || subUrl.length > 0 || cfg.stage === 'published');
      if (isPub) {
        const rawDate = cfg.publishedAt || sub?.data?.[`${slotKey}_submitted_at`] || sub?.submittedAt || item.startDate;
        const sDate = rawDate ? String(rawDate).slice(0, 10) : '';
        if (sDate && (!filterStartDate || sDate >= filterStartDate) && (!filterEndDate || sDate <= filterEndDate)) {
          return true;
        }
      }
      const schedDate = (cfg.scheduledDate || sub?.data?.[`${slotKey}_scheduled_date`] ? String(cfg.scheduledDate || sub?.data?.[`${slotKey}_scheduled_date`]).slice(0, 10) : '');
      if (schedDate && (!filterStartDate || schedDate >= filterStartDate) && (!filterEndDate || schedDate <= filterEndDate)) {
        return true;
      }
    }

    // 3. Payment received in period (from matched reports)
    const paymentReports = paymentMetaByIntegrationId.get(String(item.id))?.reports || [];
    if (paymentReports.length > 0) {
      const hasPayment = paymentReports.some(r => {
        const rDate = (r.date || '').slice(0, 10);
        if (!rDate) return false;
        if (filterStartDate && rDate < filterStartDate) return false;
        if (filterEndDate && rDate > filterEndDate) return false;
        return true;
      });
      if (hasPayment) return true;
    }

    return false;
  };

  // Filter integrations by Date range & sort by latest payment / start date descending (newest first)
  const filteredIntegrations = displayProjectIntegrations
    .filter(isIntegrationInPeriod)
    .sort((a, b) => {
      const dateA = paymentMetaByIntegrationId.get(String(a.id))?.sortDate || a.startDate || '';
      const dateB = paymentMetaByIntegrationId.get(String(b.id))?.sortDate || b.startDate || '';
      const dateCompare = dateB.localeCompare(dateA);
      if (dateCompare !== 0) return dateCompare;
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });

  const hasDateFilter = Boolean(filterStartDate || filterEndDate);

  // Ephemeral search indexes & filtering (intentionally decoupled from KPI metric cards)
  const projectSearchTokens = useMemo(
    () => normalizeSearchTokens(projectSearchQuery),
    [projectSearchQuery]
  );

  const filteredProjectsDirectory = useMemo(() => {
    const safeProjects = Array.isArray(projects) ? projects : [];
    if (projectSearchTokens.length === 0) return safeProjects;
    return safeProjects.filter((proj) =>
      matchesSearchTokens(buildProjectSearchHaystack(proj), projectSearchTokens)
    );
  }, [projects, projectSearchTokens]);

  const submissionByIntegrationId = useMemo(() => {
    const map = new Map<string, BloggerSubmission>();
    if (!Array.isArray(submissions)) return map;
    for (const sub of submissions) {
      if (sub && sub.integrationId !== undefined && sub.integrationId !== null) {
        map.set(String(sub.integrationId), sub);
      }
    }
    return map;
  }, [submissions]);

  const integrationSearchIndex = useMemo(() => {
    const map = new Map<Integration, string>();
    if (!Array.isArray(integrations)) return map;
    for (const item of integrations) {
      if (!item) continue;
      const sub = item.id !== undefined && item.id !== null
        ? submissionByIntegrationId.get(String(item.id))
        : undefined;
      const paymentDates = (paymentMetaByIntegrationId.get(String(item.id))?.reports || [])
        .map((r) => (r.date || '').slice(0, 10))
        .filter(Boolean);
      map.set(item, buildIntegrationSearchHaystack(item, sub, paymentDates));
    }
    return map;
  }, [integrations, submissionByIntegrationId, paymentMetaByIntegrationId]);

  const integrationSearchTokens = useMemo(
    () => normalizeSearchTokens(integrationSearchQuery),
    [integrationSearchQuery]
  );

  const searchedIntegrations = useMemo(() => {
    if (integrationSearchTokens.length === 0) return filteredIntegrations;
    return filteredIntegrations.filter((item) =>
      matchesSearchTokens(integrationSearchIndex.get(item) || '', integrationSearchTokens)
    );
  }, [filteredIntegrations, integrationSearchIndex, integrationSearchTokens]);

  const searchRecoveryHints = useMemo(() => {
    if (integrationSearchTokens.length === 0 || !selectedProject) {
      return {
        hiddenInLeadsCount: 0,
        hiddenOutsidePeriodCount: 0,
        otherProjectsMatches: [] as { id: string; name: string; count: number }[],
      };
    }

    const matchesItem = (item: Integration) =>
      matchesSearchTokens(integrationSearchIndex.get(item) || '', integrationSearchTokens);

    let hiddenInLeadsCount = 0;
    if (integrationFilter === 'active') {
      hiddenInLeadsCount = activeProjectIntegrations.filter(
        (item) => isPreliminaryLead(item) && isIntegrationInPeriod(item) && matchesItem(item)
      ).length;
    }

    let hiddenOutsidePeriodCount = 0;
    if (hasDateFilter) {
      hiddenOutsidePeriodCount = displayProjectIntegrations.filter(
        (item) => !isIntegrationInPeriod(item) && matchesItem(item)
      ).length;
    }

    const safeProjects = Array.isArray(projects) ? projects : [];
    const safeIntegrations = Array.isArray(integrations) ? integrations : [];
    const accessibleIds = new Set(safeProjects.map((p) => String(p.id)));
    const countByProjectId = new Map<string, number>();

    for (const item of safeIntegrations) {
      if (!item) continue;
      const pid = String(item.projectId);
      if (pid === String(selectedProject.id) || !accessibleIds.has(pid)) continue;
      if (matchesItem(item)) {
        countByProjectId.set(pid, (countByProjectId.get(pid) || 0) + 1);
      }
    }

    const otherProjectsMatches = safeProjects
      .filter((p) => countByProjectId.has(String(p.id)))
      .map((p) => ({
        id: p.id,
        name: p.name,
        count: countByProjectId.get(String(p.id)) || 0,
      }))
      .sort((a, b) => b.count - a.count);

    return {
      hiddenInLeadsCount,
      hiddenOutsidePeriodCount,
      otherProjectsMatches,
    };
  }, [
    integrationSearchTokens,
    selectedProject,
    integrationSearchIndex,
    integrationFilter,
    activeProjectIntegrations,
    displayProjectIntegrations,
    hasDateFilter,
    filterStartDate,
    filterEndDate,
    paymentMetaByIntegrationId,
    submissions,
    projects,
    integrations,
  ]);

  const projectSearchIntegrationMatchCount = useMemo(() => {
    if (projectSearchTokens.length === 0 || filteredProjectsDirectory.length > 0) return 0;
    const accessibleIds = new Set((Array.isArray(projects) ? projects : []).map((p) => String(p.id)));
    let count = 0;
    for (const item of Array.isArray(integrations) ? integrations : []) {
      if (!item || !accessibleIds.has(String(item.projectId))) continue;
      if (matchesSearchTokens(integrationSearchIndex.get(item) || '', projectSearchTokens)) {
        count += 1;
      }
    }
    return count;
  }, [projectSearchTokens, filteredProjectsDirectory.length, projects, integrations, integrationSearchIndex]);

  // Single Source of Truth: Reports for selected project (matching Telegram Financial Reports group)
  const projectReports = useMemo(() => {
    if (!reports || reports.length === 0 || !selectedProject) return [];
    return reports.filter(r => String(r.projectId) === String(selectedProject.id));
  }, [reports, selectedProject]);

  // Cash Spend (Касса - По оплате):
  // 1. Чистые выплаты блогерам (Blogger Cash Spend)
  const cashBloggerFilteredSpend = useMemo(() => {
    if (!reports || reports.length === 0) {
      return filteredIntegrations.reduce((acc, curr) => acc + curr.totalAmount, 0);
    }
    return projectReports
      .filter(r => {
        if (r.paymentType === 'other') return false;
        if (!filterStartDate && !filterEndDate) return true;
        const rDate = (r.date || '').slice(0, 10);
        if (!rDate) return false;
        if (filterStartDate && rDate < filterStartDate) return false;
        if (filterEndDate && rDate > filterEndDate) return false;
        return true;
      })
      .reduce((sum, r) => sum + (Number(r.paidAmount) || Number(r.totalAmount) || 0), 0);
  }, [reports, projectReports, filterStartDate, filterEndDate, filteredIntegrations]);

  // 2. Прочие операционные расходы (Other Expenses: командировки, продакшн, такси и т.д.)
  const cashOtherFilteredSpend = useMemo(() => {
    if (!reports || reports.length === 0) return 0;
    return projectReports
      .filter(r => {
        if (r.paymentType !== 'other') return false;
        if (!filterStartDate && !filterEndDate) return true;
        const rDate = (r.date || '').slice(0, 10);
        if (!rDate) return false;
        if (filterStartDate && rDate < filterStartDate) return false;
        if (filterEndDate && rDate > filterEndDate) return false;
        return true;
      })
      .reduce((sum, r) => sum + (Number(r.paidAmount) || Number(r.totalAmount) || 0), 0);
  }, [reports, projectReports, filterStartDate, filterEndDate]);

  // 3. Общая касса со всеми расходами
  const cashTotalFilteredSpendWithOther = cashBloggerFilteredSpend + cashOtherFilteredSpend;
  const cashFilteredSpend = cashBloggerFilteredSpend;

  // Published Slots deliverables calculations (SSOT synchronized with Telegram Submissions channel)
  const { publishedSlotsFilteredSpend, totalPublishedSlots } = useMemo(() => {
    let sum = 0;
    let count = 0;

    activeProjectIntegrations.forEach(item => {
      if (integrationFilter === 'active' && isPreliminaryLead(item)) return;

      const sub = (submissions || []).find(s => String(s.integrationId) === String(item.id));
      const slotsTotal = Math.max(Number(item.slotsCount) || 0, 1);
      const pricePerSlot = getEffectivePricePerSlot(item, slotsTotal);
      const configs = item.slotsConfig || [];

      for (let sIdx = 1; sIdx <= slotsTotal; sIdx++) {
        const cfg = configs[sIdx - 1] || {};
        const slotKey = `slot_${sIdx}`;
        const subUrl = (sub?.data?.[slotKey] ? String(sub.data[slotKey]) : '').trim();
        const isPub = Boolean(cfg.isPublished || subUrl.length > 0 || cfg.stage === 'published');

        if (isPub) {
          const rawDate = cfg.publishedAt || sub?.data?.[`${slotKey}_submitted_at`] || sub?.submittedAt || item.startDate;
          const slotDate = rawDate ? String(rawDate).slice(0, 10) : '';
          const matchesDate = (!filterStartDate || slotDate >= filterStartDate) &&
            (!filterEndDate || slotDate <= filterEndDate);
          if (matchesDate) {
            sum += pricePerSlot;
            count += 1;
          }
        }
      }
    });

    return {
      publishedSlotsFilteredSpend: Math.round(sum * 100) / 100,
      totalPublishedSlots: count
    };
  }, [activeProjectIntegrations, integrationFilter, submissions, filterStartDate, filterEndDate]);

  const totalRemainingToPay = filteredIntegrations.reduce((acc, curr) => acc + Math.max(0, curr.totalAmount - (curr.paidAmount || 0)), 0);

  // Selected Project total spend (all-time spend of the project - invariant across accounting modes)
  const selectedProjectTotalSpend = useMemo(() => {
    return displayProjectIntegrations.reduce((acc, curr) => acc + (Number(curr.totalAmount) || 0), 0);
}, [displayProjectIntegrations]);
const totalSpend = selectedProjectTotalSpend;

const now = new Date();
const currentYearStr = String(now.getFullYear());
const currentMonthStr = String(now.getMonth() + 1).padStart(2, '0');
const currentYMPrefix = `${currentYearStr}-${currentMonthStr}`;

// Current calendar month spend (for monthly limit calculation)
const currentMonthCashSpend = useMemo(() => {
  if (!reports || reports.length === 0) {
    return displayProjectIntegrations.filter(i => {
      if (!i.startDate) return false;
      return i.startDate.substring(0, 7) === currentYMPrefix;
    }).reduce((acc, curr) => acc + (Number(curr.totalAmount) || 0), 0);
  }
  return projectReports
    .filter(r => r.paymentType !== 'other' && (r.date || '').startsWith(currentYMPrefix))
    .reduce((sum, r) => sum + (Number(r.paidAmount) || Number(r.totalAmount) || 0), 0);
}, [reports, projectReports, currentYMPrefix, displayProjectIntegrations]);

const currentMonthOtherCashSpend = useMemo(() => {
  if (!reports || reports.length === 0) return 0;
  return projectReports
    .filter(r => r.paymentType === 'other' && (r.date || '').startsWith(currentYMPrefix))
    .reduce((sum, r) => sum + (Number(r.paidAmount) || Number(r.totalAmount) || 0), 0);
}, [reports, projectReports, currentYMPrefix]);

const currentMonthPublishedSpend = useMemo(() => {
  let sum = 0;
  activeProjectIntegrations.forEach(item => {
    if (integrationFilter === 'active' && isPreliminaryLead(item)) return;

    const sub = (submissions || []).find(s => String(s.integrationId) === String(item.id));
    const slotsTotal = Math.max(Number(item.slotsCount) || 0, 1);
    const pricePerSlot = getEffectivePricePerSlot(item, slotsTotal);
    const configs = item.slotsConfig || [];

    for (let sIdx = 1; sIdx <= slotsTotal; sIdx++) {
      const cfg = configs[sIdx - 1] || {};
      const slotKey = `slot_${sIdx}`;
      const subUrl = (sub?.data?.[slotKey] ? String(sub.data[slotKey]) : '').trim();
      const isPub = Boolean(cfg.isPublished || subUrl.length > 0 || cfg.stage === 'published');
      if (isPub) {
        const rawDate = cfg.publishedAt || sub?.data?.[`${slotKey}_submitted_at`] || sub?.submittedAt || item.startDate;
        if (rawDate && String(rawDate).slice(0, 7) === currentYMPrefix) {
          sum += pricePerSlot;
        }
      }
    }
  });
  return Math.round(sum * 100) / 100;
}, [activeProjectIntegrations, integrationFilter, submissions, currentYMPrefix]);

const currentMonthSpend = accountingMode === 'cash' ? currentMonthCashSpend : currentMonthPublishedSpend;

// Monthly or Filtered Period Spend
const cashMonthlySpend = hasDateFilter
  ? cashBloggerFilteredSpend
  : currentMonthCashSpend;

const otherSpendInPeriod = hasDateFilter
  ? cashOtherFilteredSpend
  : currentMonthOtherCashSpend;

const totalCashSpendWithOtherInPeriod = hasDateFilter
  ? cashTotalFilteredSpendWithOther
  : currentMonthCashSpend + currentMonthOtherCashSpend;

const publishedSlotsMonthlySpend = useMemo(() => {
  if (hasDateFilter) {
    return publishedSlotsFilteredSpend;
  }
  return currentMonthPublishedSpend;
}, [hasDateFilter, publishedSlotsFilteredSpend, currentMonthPublishedSpend]);

const projectPendingSpend = useMemo(() => {
  let pending = 0;
  displayProjectIntegrations.forEach(item => {
    const sub = (submissions || []).find(s => String(s.integrationId) === String(item.id));
    const slotsTotal = Number(item.slotsCount) > 0 ? Number(item.slotsCount) : 1;
    const pricePerSlot = getEffectivePricePerSlot(item, slotsTotal);
    let publishedCount = 0;
    if (sub && sub.data) {
      for (let sIdx = 1; sIdx <= slotsTotal; sIdx++) {
        const slotKey = `slot_${sIdx}`;
        const url = sub.data[slotKey];
        if (typeof url === 'string' && url.trim() !== '') {
          publishedCount++;
        }
      }
    }
    const remainingSlots = Math.max(0, slotsTotal - publishedCount);
    pending += remainingSlots * pricePerSlot;
  });
  return Math.round(pending * 100) / 100;
}, [displayProjectIntegrations, submissions]);

const selectedProjectMonthlySpend = accountingMode === 'cash' ? cashMonthlySpend : publishedSlotsMonthlySpend;

const remainingLimit = selectedProject && (selectedProject.monthlyLimit !== undefined && selectedProject.monthlyLimit !== null)
  ? selectedProject.monthlyLimit - currentMonthSpend
  : null;
const totalSlotsCount = filteredIntegrations.reduce((acc, curr) => acc + curr.slotsCount, 0);
const totalRemainingSlots = Math.max(0, totalSlotsCount - totalPublishedSlots);

// Helper to format metric values into millions with 1 decimal place (e.g. 81.0M, 2.0M)
const formatMetricVal = (val: number | string): string => {
  const num = typeof val === 'number' ? val : Number(val);
  if (isNaN(num)) return String(val);
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  const millions = abs / 1_000_000;
  const formatted = millions >= 1000
    ? millions.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace(/,/g, ' ')
    : millions.toFixed(1);
  return `${sign}${formatted}M`;
};

// Helper for dynamic font size based on number length to prevent overflow on 100% zoom
const getMetricValueClasses = (str: string) => {
  if (str.length >= 13) {
    return 'text-xs sm:text-sm xl:text-[13px] 2xl:text-base';
  }
  if (str.length >= 9) {
    return 'text-sm sm:text-base xl:text-[15px] 2xl:text-lg';
  }
  return 'text-lg xl:text-xl';
};

return (
  <div className="space-y-4 w-full text-neutral-900">
    {/* Project Directory Header */}
    <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 border-b border-neutral-200 pb-5">
      <div className="flex items-center gap-2">
        <h2 className="text-xl font-black text-black tracking-tight">{t.projectDirectory}</h2>
        <span className="text-[10px] text-neutral-400 font-bold uppercase tracking-wider bg-neutral-100 px-2 py-0.5 rounded">
          {projectSearchTokens.length > 0
            ? `${filteredProjectsDirectory.length} / ${projects.length}`
            : `${projects.length} ${t.totalSuffix}`}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 sm:flex-initial sm:w-56">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={projectSearchQuery}
            onChange={(e) => setProjectSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && projectSearchQuery) {
                e.stopPropagation();
                setProjectSearchQuery('');
              }
            }}
            placeholder={lang === 'ru' ? 'Поиск проекта...' : lang === 'uz' ? 'Loyiha qidiruvi...' : 'Search project...'}
            aria-label={lang === 'ru' ? 'Поиск проекта' : lang === 'uz' ? 'Loyiha qidiruvi' : 'Search project'}
            className="w-full pl-8.5 pr-7 py-2 bg-white border border-neutral-200 rounded-lg text-xs font-medium text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-black transition"
          />
          {projectSearchQuery && (
            <button
              type="button"
              onClick={() => setProjectSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-black cursor-pointer"
              title={lang === 'ru' ? 'Очистить поиск' : lang === 'uz' ? 'Qidiruvni tozalash' : 'Clear search'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          id="add-project-btn"
          onClick={() => setShowAddProjectModal(true)}
          className="flex items-center gap-1.5 bg-black hover:bg-neutral-900 text-white font-bold text-xs px-4 py-2.5 rounded-lg transition duration-150 shadow-sm shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4 text-white" />
          <span>{t.newProject}</span>
        </button>
      </div>
    </div>

    {/* Project Directory Grid */}
    <div className="flex flex-wrap gap-2.5">
      {filteredProjectsDirectory.map((proj) => {
        const isSelected = selectedProjectId === proj.id;

        return (
          <button
            key={proj.id}
            onClick={() => handleSelectProject(proj.id)}
            id={`project-btn-${proj.id}`}
            className={`px-4 py-2 text-xs font-extrabold rounded-lg border transition duration-150 text-left flex items-center gap-2 cursor-pointer ${isSelected
              ? 'bg-black border-black text-white shadow-sm'
              : 'bg-white hover:bg-neutral-50 border-neutral-200 text-neutral-800'
              }`}
          >
            <span>{proj.name}</span>
            {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0"></span>}
          </button>
        );
      })}
      {projects.length > 0 && filteredProjectsDirectory.length === 0 && (
        <div className="w-full px-4 py-3 bg-white border border-dashed border-neutral-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-neutral-500">
            {lang === 'ru'
              ? `Проекты по запросу «${projectSearchQuery.trim()}» не найдены`
              : lang === 'uz'
                ? `«${projectSearchQuery.trim()}» bo‘yicha loyihalar topilmadi`
                : `No projects matching "${projectSearchQuery.trim()}"`}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {projectSearchIntegrationMatchCount > 0 && selectedProject && (
              <button
                type="button"
                onClick={() => {
                  setIntegrationSearchQuery(projectSearchQuery.trim());
                  setProjectSearchQuery('');
                }}
                className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold transition cursor-pointer"
              >
                {lang === 'ru'
                  ? `Найдено в интеграциях (${projectSearchIntegrationMatchCount}) — искать там`
                  : lang === 'uz'
                    ? `Integratsiyalarda topildi (${projectSearchIntegrationMatchCount}) — u yerda qidirish`
                    : `Found in integrations (${projectSearchIntegrationMatchCount}) — search there`}
              </button>
            )}
            <button
              type="button"
              onClick={() => setProjectSearchQuery('')}
              className="px-2.5 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-[11px] font-bold transition cursor-pointer"
            >
              {lang === 'ru' ? 'Сбросить' : lang === 'uz' ? 'Tozalash' : 'Reset'}
            </button>
          </div>
        </div>
      )}
      {projects.length === 0 && (
        loading ? (
          <div className="flex items-center gap-2 py-1">
            <div className="h-8 w-24 bg-neutral-200/80 animate-pulse rounded-lg" />
            <div className="h-8 w-28 bg-neutral-200/80 animate-pulse rounded-lg" />
            <div className="h-8 w-20 bg-neutral-200/80 animate-pulse rounded-lg" />
          </div>
        ) : (
          <div className="w-full p-8 text-center bg-white border border-dashed border-neutral-200 rounded-xl">
            <AlertCircle className="w-6 h-6 text-neutral-300 mx-auto mb-2" />
            <p className="text-xs font-bold text-neutral-600">{t.noProjectsFound}</p>
            <p className="text-[11px] text-neutral-400 mt-1">{t.createProjectPrompt}</p>
          </div>
        )
      )}
    </div>

    {/* Unified Project Campaign Header (merged Campaign Details + Inline Date Filter) */}
    {selectedProject && (
      <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 shadow-xs text-left space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Left: Project title, description, actions */}
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">{t.selectedCampaignDetails}</span>
              {userRole === 'super_admin' && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      setEditProjectName(selectedProject.name);
                      setEditProjectPrefix(selectedProject.prefix || '');
                      setEditProjectDesc(selectedProject.description || '');
                      setEditProjectThreadId(selectedProject.telegramThreadId || '');
                      setEditProjectSubmissionsThreadId(selectedProject.telegramSubmissionsThreadId || '');
                      setEditProjectChatId(selectedProject.telegramChatId || '');
                      setEditProjectTopicId(selectedProject.telegramTopicId || '');
                      setEditProjectSubmissionsTopicId(selectedProject.telegramSubmissionsTopicId || '');
                      setEditProjectMonthlyLimit(selectedProject.monthlyLimit ? String(selectedProject.monthlyLimit) : '');
                      setEditProjectSubdomain(selectedProject.subdomain || '1');
                      setShowEditProjectModal(true);
                    }}
                    className="text-neutral-400 hover:text-black p-1 rounded transition duration-150 cursor-pointer"
                    title={lang === 'ru' ? 'Редактировать проект' : lang === 'uz' ? 'Loyihani tahrirlash' : 'Edit Project'}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm(t.confirmDeleteProject)) {
                        onDeleteProject(selectedProject.id);
                        if (projects.length > 1) {
                          const remaining = projects.filter(p => p.id !== selectedProject.id);
                          handleSelectProject(remaining[0].id);
                        } else {
                          handleSelectProject('');
                        }
                      }
                    }}
                    id={`delete-project-${selectedProject.id}`}
                    className="text-neutral-400 hover:text-red-600 p-1 rounded transition duration-150 cursor-pointer"
                    title={t.deleteProjectTooltip}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-black text-black tracking-tight">{selectedProject.name}</h3>
              {selectedProject.subdomain && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-neutral-100 text-neutral-600 border border-neutral-200">
                  {selectedProject.subdomain}.tezi.uz
                </span>
              )}
            </div>
            {selectedProject.description && (
              <p className="text-xs text-neutral-500 max-w-3xl leading-relaxed">
                {selectedProject.description}
              </p>
            )}
          </div>

          {/* Right: Inline compact date filter & Quick Presets */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Quick Period Presets */}
            <div className="flex items-center gap-0.5 bg-neutral-50 border border-neutral-200/80 rounded-xl p-1 shrink-0 text-xs shadow-3xs">
              <button
                type="button"
                onClick={() => toggleDatePreset(datePresets.today.start, datePresets.today.end)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${filterStartDate === datePresets.today.start && filterEndDate === datePresets.today.end
                  ? 'bg-black text-white shadow-2xs'
                  : 'text-neutral-600 hover:text-black hover:bg-neutral-200/60'
                  }`}
                title={t.today || (lang === 'ru' ? 'Сегодня' : lang === 'uz' ? 'Bugun' : 'Today')}
              >
                {lang === 'ru' ? 'Сегодня' : lang === 'uz' ? 'Bugun' : 'Today'}
              </button>
              <button
                type="button"
                onClick={() => toggleDatePreset(datePresets.sevenDays.start, datePresets.sevenDays.end)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${filterStartDate === datePresets.sevenDays.start && filterEndDate === datePresets.sevenDays.end
                  ? 'bg-black text-white shadow-2xs'
                  : 'text-neutral-600 hover:text-black hover:bg-neutral-200/60'
                  }`}
                title={lang === 'ru' ? 'Последние 7 дней' : lang === 'uz' ? 'So‘nggi 7 kun' : 'Last 7 days'}
              >
                {lang === 'ru' ? '7 дней' : lang === 'uz' ? '7 kun' : '7 Days'}
              </button>
              <button
                type="button"
                onClick={() => toggleDatePreset(datePresets.thirtyDays.start, datePresets.thirtyDays.end)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${filterStartDate === datePresets.thirtyDays.start && filterEndDate === datePresets.thirtyDays.end
                  ? 'bg-black text-white shadow-2xs'
                  : 'text-neutral-600 hover:text-black hover:bg-neutral-200/60'
                  }`}
                title={lang === 'ru' ? 'Последние 30 дней' : lang === 'uz' ? 'So‘nggi 30 kun' : 'Last 30 days'}
              >
                {lang === 'ru' ? '30 дней' : lang === 'uz' ? '30 kun' : '30 Days'}
              </button>
              <button
                type="button"
                onClick={() => toggleDatePreset(datePresets.thisMonth.start, datePresets.thisMonth.end)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${filterStartDate === datePresets.thisMonth.start && filterEndDate === datePresets.thisMonth.end
                  ? 'bg-black text-white shadow-2xs'
                  : 'text-neutral-600 hover:text-black hover:bg-neutral-200/60'
                  }`}
                title={t.currentMonthLabel || (lang === 'ru' ? 'Текущий месяц' : lang === 'uz' ? 'Joriy oy' : 'Current Month')}
              >
                {lang === 'ru' ? 'Этот месяц' : lang === 'uz' ? 'Shu oy' : 'This Month'}
              </button>
              <button
                type="button"
                onClick={() => toggleDatePreset(datePresets.lastMonth.start, datePresets.lastMonth.end)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${filterStartDate === datePresets.lastMonth.start && filterEndDate === datePresets.lastMonth.end
                  ? 'bg-black text-white shadow-2xs'
                  : 'text-neutral-600 hover:text-black hover:bg-neutral-200/60'
                  }`}
                title={t.prevMonthLabel || (lang === 'ru' ? 'Прошлый месяц' : lang === 'uz' ? 'O‘tgan oy' : 'Previous Month')}
              >
                {lang === 'ru' ? 'Прошлый' : lang === 'uz' ? 'O‘tgan' : 'Last Month'}
              </button>
            </div>

            {/* Date Inputs Selector */}
            <div className="flex flex-wrap items-center gap-2 bg-neutral-50 border border-neutral-200/80 rounded-xl p-1.5 shrink-0 text-xs shadow-3xs">
              <div className="flex items-center gap-1.5 px-2 text-neutral-500">
                <Calendar className="w-3.5 h-3.5 text-neutral-700" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-600">
                  {lang === 'ru' ? 'Период' : lang === 'uz' ? 'Davr' : 'Period'}:
                </span>
              </div>
              <div className="flex items-center gap-1">
                <span className="text-[9px] font-bold uppercase text-neutral-400">{lang === 'ru' ? 'С' : lang === 'uz' ? 'Dan' : 'From'}</span>
                <input
                  type="date"
                  value={filterStartDate}
                  onChange={(e) => setFilterStartDate(e.target.value)}
                  className="bg-white border border-neutral-200 text-neutral-800 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-black transition font-medium"
                />
              </div>
              <div className="flex items-center gap-1">
                <span className="text-[9px] font-bold uppercase text-neutral-400">{lang === 'ru' ? 'По' : lang === 'uz' ? 'Gacha' : 'To'}</span>
                <input
                  type="date"
                  value={filterEndDate}
                  onChange={(e) => setFilterEndDate(e.target.value)}
                  className="bg-white border border-neutral-200 text-neutral-800 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-black transition font-medium"
                />
              </div>
              {(filterStartDate || filterEndDate) && (
                <button
                  onClick={() => {
                    setFilterStartDate('');
                    setFilterEndDate('');
                  }}
                  className="px-2.5 py-1 bg-white hover:bg-neutral-100 text-neutral-800 font-bold text-[10px] uppercase rounded-lg transition border border-neutral-200 cursor-pointer shadow-2xs"
                >
                  {lang === 'ru' ? 'Сбросить' : lang === 'uz' ? 'Tozalash' : 'Reset'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Row 2: Campaign Quick Spend & Limit Badges */}
        <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-neutral-100 text-[10px] font-bold uppercase tracking-wider">
          <span className="px-2.5 py-1 rounded-lg bg-neutral-100 text-neutral-600 border border-neutral-200/60">
            {activeProjectIntegrations.length} {t.integrationsCount}
          </span>
          {allowedMetrics.includes('set_limit') || userRole === 'super_admin' ? (
            selectedProject.monthlyLimit !== undefined && selectedProject.monthlyLimit !== null ? (
              <button
                onClick={() => {
                  const val = prompt(t.enterMonthlyLimitPrompt, String(selectedProject.monthlyLimit));
                  if (val !== null) {
                    const parsed = val.trim() === '' ? null : parseInt(val, 10);
                    if (parsed === null || !isNaN(parsed)) {
                      if (onEditProject) {
                        onEditProject(
                          selectedProject.id,
                          selectedProject.name,
                          selectedProject.description || '',
                          selectedProject.telegramThreadId,
                          parsed
                        );
                      }
                    }
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 flex items-center gap-1 transition cursor-pointer"
                title={t.setMonthlyLimit}
              >
                <Coins className="w-3.5 h-3.5 text-amber-600" />
                <span>{t.monthlyLimit}: {Math.round(selectedProject.monthlyLimit).toLocaleString('ru-RU')}</span>
              </button>
            ) : (
              <button
                onClick={() => {
                  const val = prompt(t.enterMonthlyLimitPrompt, '');
                  if (val !== null) {
                    const parsed = val.trim() === '' ? null : parseInt(val, 10);
                    if (parsed === null || !isNaN(parsed)) {
                      if (onEditProject) {
                        onEditProject(
                          selectedProject.id,
                          selectedProject.name,
                          selectedProject.description || '',
                          selectedProject.telegramThreadId,
                          parsed
                        );
                      }
                    }
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 text-neutral-600 flex items-center gap-1 transition cursor-pointer"
                title={t.setMonthlyLimit}
              >
                <Coins className="w-3.5 h-3.5 text-neutral-500" />
                <span>{t.setMonthlyLimit}</span>
              </button>
            )
          ) : (
            selectedProject.monthlyLimit !== undefined && selectedProject.monthlyLimit !== null && (
              <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 flex items-center gap-1">
                <Coins className="w-3.5 h-3.5 text-amber-600" />
                <span>{t.monthlyLimit}: {Math.round(selectedProject.monthlyLimit).toLocaleString('ru-RU')}</span>
              </span>
            )
          )}
          {allowedMetrics.includes('financial_metrics') && (
            <span
              className={`px-2.5 py-1 rounded-lg border flex items-center gap-1 font-bold ${remainingLimit !== null && remainingLimit < 0
                ? 'bg-rose-50 border-rose-200 text-rose-700 animate-pulse'
                : remainingLimit !== null
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-neutral-100 border-neutral-200 text-neutral-500'
                }`}
              title={t.remainingLimit}
            >
              <span>{t.remainingLimit}: {remainingLimit !== null ? Math.round(remainingLimit).toLocaleString('ru-RU') : t.limitNotSet}</span>
            </span>
          )}

          {/* Accounting Mode Toggle: Cash (По оплате) vs Accrual (По выходу слотов) */}
          <div className="ml-auto inline-flex items-center p-0.5 rounded-lg bg-neutral-100 border border-neutral-200 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => handleAccountingModeChange('cash')}
              className={`px-2.5 py-1 rounded-md transition cursor-pointer ${accountingMode === 'cash'
                ? 'bg-white text-black shadow-2xs font-extrabold'
                : 'text-neutral-500 hover:text-black'
                }`}
              title={t.accountingCashDesc}
            >
              {t.accountingCashShort || t.accountingCash}
            </button>
            <button
              type="button"
              onClick={() => handleAccountingModeChange('published_slots')}
              className={`px-2.5 py-1 rounded-md transition cursor-pointer flex items-center gap-1 ${accountingMode === 'published_slots'
                ? 'bg-white text-sky-700 shadow-2xs font-extrabold'
                : 'text-neutral-500 hover:text-black'
                }`}
              title={t.accountingAccrualDesc}
            >
              <span>{t.accountingAccrualShort || t.accountingAccrual}</span>
            </button>
          </div>
        </div>
      </div>
    )}

    {/* Analytics Metric Cards Grid */}
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7 gap-2">
      {/* 1. Total Spend (Hero Accent Card) */}
      {allowedMetrics.includes('spend') && (
        <div className="bg-indigo-50/70 border border-indigo-200/90 rounded-xl px-2.5 py-3 shadow-2xs hover:border-indigo-300 transition flex flex-col justify-between min-w-0 overflow-hidden ring-1 ring-indigo-500/10">
          <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider truncate" title={`${t.allocatedSpend} (${lang === 'ru' ? 'За всё время проекта' : lang === 'uz' ? 'Loyiha bo‘yicha jami' : 'All time'})`}>
            {t.allocatedSpend}
          </span>
          <span
            className={`${getMetricValueClasses(formatMetricVal(totalSpend))} font-black text-indigo-950 mt-1 tracking-tight truncate w-full`}
            title={`${Math.round(Number(totalSpend || 0)).toLocaleString('ru-RU')} UZS (${lang === 'ru' ? 'За всё время проекта' : lang === 'uz' ? 'Loyiha bo‘yicha jami' : 'All time'})`}
          >
            {loading && displayProjectIntegrations.length === 0 ? (
              <span className="inline-block w-14 h-5 bg-indigo-200/60 animate-pulse rounded my-0.5" />
            ) : (
              formatMetricVal(totalSpend)
            )}
          </span>
        </div>
      )}
      {/* 2. Blogger Deals */}
      {allowedMetrics.includes('deals') && (
        <div className="bg-white border border-neutral-200/90 rounded-xl px-2.5 py-3 shadow-2xs hover:border-neutral-300 transition flex flex-col justify-between min-w-0 overflow-hidden">
          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider truncate" title={t.bloggerDeals}>
            {t.bloggerDeals}
          </span>
          <span
            className={`${getMetricValueClasses(String(filteredIntegrations.length))} font-black text-black mt-1 tracking-tight truncate w-full`}
            title={String(filteredIntegrations.length)}
          >
            {loading && filteredIntegrations.length === 0 ? (
              <span className="inline-block w-8 h-5 bg-neutral-200 animate-pulse rounded my-0.5" />
            ) : (
              filteredIntegrations.length
            )}
          </span>
        </div>
      )}
      {allowedMetrics.includes('spend') && (
        <div className="bg-white border border-neutral-200/90 rounded-xl px-2.5 py-3 shadow-2xs hover:border-neutral-300 transition flex flex-col justify-between min-w-0 overflow-hidden">
          <div className="flex items-center justify-between gap-1">
            <span
              className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider truncate"
              title={hasDateFilter
                ? (lang === 'ru' ? 'Расход за выбранный период' : lang === 'uz' ? 'Tanlangan davr xarajati' : 'Selected Period Spend')
                : t.monthlySpend
              }
            >
              {hasDateFilter
                ? (lang === 'ru' ? 'Расход за период' : lang === 'uz' ? 'Davr xarajati' : 'Period Spend')
                : t.monthlySpend
              }
            </span>
            <span className={`text-[8px] font-extrabold px-1.5 py-0.2 rounded ${accountingMode === 'published_slots' ? 'bg-sky-100 text-sky-800' : 'bg-neutral-100 text-neutral-600'}`}>
              {accountingMode === 'published_slots' ? (t.accountingAccrualShort || 'Факт') : (t.accountingCashShort || 'Касса')}
            </span>
          </div>
          <span
            className={`${getMetricValueClasses(formatMetricVal(selectedProjectMonthlySpend))} font-black text-black mt-1 tracking-tight truncate w-full`}
            title={`${Math.round(Number(selectedProjectMonthlySpend || 0)).toLocaleString('ru-RU')} UZS (${hasDateFilter ? (lang === 'ru' ? 'За выбранный период' : lang === 'uz' ? 'Tanlangan davr uchun' : 'Selected period') : (accountingMode === 'published_slots' ? t.accountingAccrualDesc : t.accountingCashDesc)})${accountingMode === 'published_slots' && projectPendingSpend > 0 ? ` | ${t.pendingSpend}: ${Math.round(projectPendingSpend).toLocaleString('ru-RU')} UZS` : ''}`}
          >
            {loading && filteredIntegrations.length === 0 ? (
              <span className="inline-block w-14 h-5 bg-neutral-200 animate-pulse rounded my-0.5" />
            ) : (
              formatMetricVal(selectedProjectMonthlySpend)
            )}
          </span>
        </div>
      )}
      {allowedMetrics.includes('financial_metrics') && (
        <div className="bg-white border border-neutral-200/90 rounded-xl px-2.5 py-3 shadow-2xs hover:border-neutral-300 transition flex flex-col justify-between min-w-0 overflow-hidden">
          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider truncate" title={t.metricRemainingToPay}>
            {t.metricRemainingToPay}
          </span>
          <span
            className={`${getMetricValueClasses(formatMetricVal(totalRemainingToPay))} font-black text-rose-600 mt-1 tracking-tight truncate w-full`}
            title={`${Math.round(Number(totalRemainingToPay || 0)).toLocaleString('ru-RU')} UZS`}
          >
            {loading && filteredIntegrations.length === 0 ? (
              <span className="inline-block w-14 h-5 bg-neutral-200 animate-pulse rounded my-0.5" />
            ) : (
              formatMetricVal(totalRemainingToPay)
            )}
          </span>
        </div>
      )}
      {allowedMetrics.includes('total_slots') && (
        <div className="bg-white border border-neutral-200/90 rounded-xl px-2.5 py-3 shadow-2xs hover:border-neutral-300 transition flex flex-col justify-between min-w-0 overflow-hidden">
          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider truncate" title={t.totalSlotsLabel}>
            {t.totalSlotsLabel}
          </span>
          <span
            className={`${getMetricValueClasses(String(totalSlotsCount))} font-black text-black mt-1 tracking-tight truncate w-full`}
            title={String(totalSlotsCount)}
          >
            {loading && filteredIntegrations.length === 0 ? (
              <span className="inline-block w-8 h-5 bg-neutral-200 animate-pulse rounded my-0.5" />
            ) : (
              totalSlotsCount
            )}
          </span>
        </div>
      )}
      {allowedMetrics.includes('slots_published') && (
        <div className="bg-white border border-neutral-200/90 rounded-xl px-2.5 py-3 shadow-2xs hover:border-neutral-300 transition flex flex-col justify-between min-w-0 overflow-hidden">
          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider truncate" title={t.metricSlotsPublished}>
            {t.metricSlotsPublished}
          </span>
          <span
            className={`${getMetricValueClasses(String(totalPublishedSlots))} font-black text-emerald-600 mt-1 tracking-tight truncate w-full`}
            title={String(totalPublishedSlots)}
          >
            {loading && filteredIntegrations.length === 0 ? (
              <span className="inline-block w-8 h-5 bg-neutral-200 animate-pulse rounded my-0.5" />
            ) : (
              totalPublishedSlots
            )}
          </span>
        </div>
      )}
      {allowedMetrics.includes('slots_remaining') && (
        <div className="bg-white border border-neutral-200/90 rounded-xl px-2.5 py-3 shadow-2xs hover:border-neutral-300 transition flex flex-col justify-between min-w-0 overflow-hidden">
          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider truncate" title={t.metricSlotsRemaining}>
            {t.metricSlotsRemaining}
          </span>
          <span
            className={`${getMetricValueClasses(String(totalRemainingSlots))} font-black text-amber-600 mt-1 tracking-tight truncate w-full`}
            title={String(totalRemainingSlots)}
          >
            {loading && filteredIntegrations.length === 0 ? (
              <span className="inline-block w-8 h-5 bg-neutral-200 animate-pulse rounded my-0.5" />
            ) : (
              totalRemainingSlots
            )}
          </span>
        </div>
      )}
    </div>

    {/* Primary Panels Layout */}
    <div className="w-full">
      {/* Selected Project Integrations Manager */}
      <div className="w-full">
        {selectedProject ? (
          <div>
            {/* Integrations Table Card */}
            <div className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
              {/* RelationManager Title & Header */}
              <div className="border-b border-neutral-200 px-4 sm:px-6 py-4 flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3 bg-neutral-50/50">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="text-sm font-black text-black">
                    {selectedProject.name} <span className="text-neutral-400 font-normal">→ {t.integrationsTitle}</span>
                  </h3>

                  {/* Active Campaigns vs All Filter Toggle */}
                  <div className="inline-flex items-center gap-1 bg-neutral-100 p-1 rounded-xl border border-neutral-200/80 text-xs">
                    <button
                      type="button"
                      onClick={() => handleFilterChange('active')}
                      className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer text-xs ${integrationFilter === 'active'
                        ? 'bg-white text-black shadow-xs'
                        : 'text-neutral-500 hover:text-black'
                        }`}
                    >
                      {t.campaignsFilterActive || 'Активные кампании'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFilterChange('all')}
                      className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer text-xs flex items-center gap-1.5 ${integrationFilter === 'all'
                        ? 'bg-white text-black shadow-xs'
                        : 'text-neutral-500 hover:text-black'
                        }`}
                    >
                      <span>{t.campaignsFilterAll || 'Все (включая лиды)'}</span>
                      {activeProjectIntegrations.some(isPreliminaryLead) && (
                        <span className="text-[10px] bg-neutral-200 text-neutral-700 px-1.5 py-0.2 rounded-full font-bold">
                          {activeProjectIntegrations.length}
                        </span>
                      )}
                    </button>
                  </div>

                  {integrationSearchTokens.length > 0 && (
                    <span className="text-[11px] font-bold text-neutral-600 bg-white border border-neutral-200 px-2.5 py-1 rounded-lg">
                      {lang === 'ru'
                        ? `Найдено: ${searchedIntegrations.length} из ${filteredIntegrations.length}`
                        : lang === 'uz'
                          ? `Topildi: ${searchedIntegrations.length} / ${filteredIntegrations.length}`
                          : `Found: ${searchedIntegrations.length} of ${filteredIntegrations.length}`}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Integrations Search Input */}
                  <div className="relative flex-1 sm:flex-initial sm:w-64 lg:w-72">
                    <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={integrationSearchQuery}
                      onChange={(e) => setIntegrationSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' && integrationSearchQuery) {
                          e.stopPropagation();
                          setIntegrationSearchQuery('');
                        }
                      }}
                      placeholder={
                        lang === 'ru'
                          ? 'Поиск по блогеру, ссылке, PR, ID...'
                          : lang === 'uz'
                            ? 'Blogger, havola, PR, ID bo‘yicha qidiruv...'
                            : 'Search blogger, link, PR, ID...'
                      }
                      aria-label={lang === 'ru' ? 'Поиск интеграций' : lang === 'uz' ? 'Integratsiyalarni qidirish' : 'Search integrations'}
                      className={`w-full pl-8.5 pr-7 py-2 bg-white border rounded-lg text-xs font-medium text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-black transition ${integrationSearchTokens.length > 0 ? 'border-neutral-400' : 'border-neutral-200'}`}
                    />
                    {integrationSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setIntegrationSearchQuery('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-black cursor-pointer"
                        title={lang === 'ru' ? 'Очистить поиск' : lang === 'uz' ? 'Qidiruvni tozalash' : 'Clear search'}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    id="add-integration-btn"
                    onClick={openAddIntegration}
                    className="flex items-center gap-1.5 bg-black hover:bg-neutral-950 text-white font-bold text-xs px-3 py-2 rounded-lg transition duration-150 shadow-xs shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-white" />
                    <span>{t.newIntegration}</span>
                  </button>
                </div>
              </div>

              {/* Non-intrusive Cross-Filter & Cross-Project Recovery Strip */}
              {integrationSearchTokens.length > 0 &&
                searchedIntegrations.length > 0 &&
                (searchRecoveryHints.hiddenInLeadsCount > 0 ||
                  searchRecoveryHints.hiddenOutsidePeriodCount > 0 ||
                  searchRecoveryHints.otherProjectsMatches.length > 0) && (
                  <div className="px-4 sm:px-6 py-2 bg-amber-50/60 border-b border-amber-200/60 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-bold text-amber-900">
                      {lang === 'ru' ? 'Ещё совпадения:' : lang === 'uz' ? 'Yana mosliklar:' : 'More matches:'}
                    </span>
                    {searchRecoveryHints.hiddenInLeadsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => handleFilterChange('all')}
                        className="px-2 py-0.5 rounded-md bg-white hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold transition cursor-pointer"
                      >
                        {lang === 'ru'
                          ? `В лидах: ${searchRecoveryHints.hiddenInLeadsCount} (показать)`
                          : lang === 'uz'
                            ? `Lidlardan: ${searchRecoveryHints.hiddenInLeadsCount} (ko‘rsatish)`
                            : `In leads: ${searchRecoveryHints.hiddenInLeadsCount} (show)`}
                      </button>
                    )}
                    {searchRecoveryHints.hiddenOutsidePeriodCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setFilterStartDate('');
                          setFilterEndDate('');
                        }}
                        className="px-2 py-0.5 rounded-md bg-white hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold transition cursor-pointer"
                      >
                        {lang === 'ru'
                          ? `Вне периода: ${searchRecoveryHints.hiddenOutsidePeriodCount} (сбросить даты)`
                          : lang === 'uz'
                            ? `Davrdan tashqari: ${searchRecoveryHints.hiddenOutsidePeriodCount} (tozalash)`
                            : `Outside period: ${searchRecoveryHints.hiddenOutsidePeriodCount} (reset dates)`}
                      </button>
                    )}
                    {searchRecoveryHints.otherProjectsMatches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleSelectProject(m.id)}
                        className="px-2 py-0.5 rounded-md bg-white hover:bg-neutral-100 text-neutral-700 border border-neutral-200 font-bold transition cursor-pointer"
                      >
                        {m.name} ({m.count})
                      </button>
                    ))}
                  </div>
                )}

              {/* Integrations Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-neutral-200 bg-neutral-50 text-[10px] font-bold text-neutral-500 uppercase tracking-wider select-none">
                      <th className="py-3 px-6 whitespace-nowrap">{t.bloggerColumn}</th>
                      <th className="py-3 px-4 whitespace-nowrap">{t.lastPaymentColumn || 'Последняя оплата'}</th>
                      <th className="py-3 px-4 whitespace-nowrap">{t.priceColumn}</th>
                      <th className="py-3 px-4 text-center whitespace-nowrap">
                        {lang === 'ru' ? 'Купленные слоты' : lang === 'uz' ? 'Sotib olingan slotlar' : 'Bought Slots'}
                      </th>
                      <th className="py-3 px-4 whitespace-nowrap">{t.totalSumColumn}</th>
                      <th className="py-3 px-4 whitespace-nowrap">{t.metricPaidToBlogger}</th>
                      <th className="py-3 px-4 whitespace-nowrap">{t.metricRemainingToPay}</th>
                      <th className="py-3 px-4 text-center whitespace-nowrap">{t.metricSlotsPublished}</th>
                      <th className="py-3 px-4 text-center whitespace-nowrap">{t.metricSlotsRemaining}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 text-xs text-neutral-700">
                    {searchedIntegrations.map((item) => {
                      const sub = (submissions || []).find(s => String(s.integrationId) === String(item.id));
                      const slotsSubmitted = (sub && sub.data)
                        ? Object.entries(sub.data).filter(([key, val]) => /^slot_\d+$/.test(key) && typeof val === 'string' && val.trim() !== '').length
                        : 0;
                      const slotsRemaining = Math.max(0, item.slotsCount - slotsSubmitted);

                      return (
                        <tr
                          key={item.id}
                          onClick={() => {
                            console.log("Clicked integration row:", item);
                            setSelectedIntegrationForDetails(item);
                          }}
                          className="hover:bg-neutral-50/60 transition duration-150 cursor-pointer"
                        >
                          {/* Blogger Name */}
                          <td className="py-3.5 px-6 font-bold text-black whitespace-nowrap">
                            <div className="flex flex-col">
                              <div className="flex items-center gap-2">
                                <span>{item.bloggerName}</span>
                                {isPreliminaryLead(item) && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                                    {t.pipelineLeadBadge || 'Лид воронки'}
                                  </span>
                                )}
                              </div>
                              {item.createdBy && (
                                <span className="text-[10px] text-neutral-400 font-medium flex items-center gap-1 mt-0.5">
                                  <User className="w-2.5 h-2.5 text-neutral-400 shrink-0" />
                                  <span>{item.createdBy}</span>
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Last Payment Date */}
                          <td className="py-3.5 px-4 text-[11px] font-medium whitespace-nowrap">
                            {(() => {
                              const paymentMeta = paymentMetaByIntegrationId.get(String(item.id));
                              if (!paymentMeta || !paymentMeta.displayDate) {
                                return <span className="text-neutral-300">—</span>;
                              }
                              return (
                                <span
                                  className={`flex items-center gap-1.5 ${
                                    paymentMeta.isFallbackDealDate ? 'text-neutral-400' : 'text-neutral-700 font-semibold'
                                  }`}
                                  title={
                                    paymentMeta.isFallbackDealDate
                                      ? (t.dealDateFallbackHint || 'Дата сделки (без отчёта об оплате)')
                                      : undefined
                                  }
                                >
                                  <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                                  {paymentMeta.displayDate}
                                </span>
                              );
                            })()}
                          </td>

                          {/* Price Per Slot */}
                          <td className="py-3.5 px-4 font-semibold text-neutral-600 whitespace-nowrap">
                            {item.pricePerSlot.toLocaleString('ru-RU')}
                          </td>

                          {/* Bought Slots */}
                          <td className="py-3.5 px-4 text-center font-bold text-black whitespace-nowrap">
                            {item.slotsCount}
                          </td>

                          {/* Total Sum */}
                          <td className="py-3.5 px-4 font-extrabold text-black whitespace-nowrap">
                            {formatPrice(item.totalAmount)}
                          </td>

                          {/* Paid to Blogger */}
                          <td className="py-3.5 px-4 font-bold text-emerald-600 whitespace-nowrap">
                            {formatPrice(item.paidAmount || 0)}
                          </td>

                          {/* Remaining to Pay */}
                          <td className="py-3.5 px-4 font-bold text-rose-600 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span>{formatPrice(Math.max(0, cleanAmount(item.totalAmount) - cleanAmount(item.paidAmount || 0)))}</span>
                              {Math.max(0, item.totalAmount - (item.paidAmount || 0)) > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (onNavigateToReports) {
                                      onNavigateToReports(item.projectId, item.bloggerName, 'remaining');
                                    }
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold border border-rose-150 transition"
                                >
                                  {lang === 'ru' ? 'Доплатить' : (lang === 'uz' ? 'To‘lash' : 'Pay remaining')}
                                </button>
                              )}
                            </div>
                          </td>

                          {/* Slots Published */}
                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-extrabold text-[10px] border border-emerald-100/50">
                              {slotsSubmitted}
                            </span>
                          </td>

                          {/* Slots Remaining */}
                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            <div className="inline-flex items-center justify-center gap-1.5">
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded bg-amber-50 text-amber-700 font-extrabold text-[10px] border border-amber-100/50">
                                {slotsRemaining}
                              </span>
                              {slotsRemaining === 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleReorderIntegration(item);
                                  }}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black hover:bg-neutral-800 text-white font-bold text-[9px] transition cursor-pointer shadow-2xs"
                                  title={lang === 'ru' ? 'Докупить новые слоты (создать отдельную интеграцию)' : lang === 'uz' ? 'Yangi slotlar xarid qilish (alohida integratsiya yaratish)' : 'Buy more slots'}
                                >
                                  <Plus className="w-2.5 h-2.5 text-white" />
                                  <span>{lang === 'ru' ? 'Докупить' : lang === 'uz' ? 'Qayta xarid' : 'Re-order'}</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}

                    {searchedIntegrations.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-12 px-6 text-center">
                          {integrationSearchTokens.length > 0 ? (
                            <div className="max-w-lg mx-auto space-y-3">
                              <Search className="w-6 h-6 text-neutral-300 mx-auto" />
                              <div>
                                <p className="text-xs font-bold text-neutral-700">
                                  {lang === 'ru'
                                    ? `По запросу «${integrationSearchQuery.trim()}» ничего не найдено`
                                    : lang === 'uz'
                                      ? `«${integrationSearchQuery.trim()}» bo‘yicha hech narsa topilmadi`
                                      : `No integrations matching "${integrationSearchQuery.trim()}"`}
                                </p>
                                <p className="text-[11px] text-neutral-400 mt-1">
                                  {lang === 'ru'
                                    ? `Проект: ${selectedProject.name} (${integrationFilter === 'active' ? 'активные кампании' : 'все интеграции'})`
                                    : lang === 'uz'
                                      ? `Loyiha: ${selectedProject.name}`
                                      : `Project: ${selectedProject.name}`}
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setIntegrationSearchQuery('')}
                                  className="px-3 py-1.5 rounded-lg bg-black hover:bg-neutral-900 text-white text-[11px] font-bold transition cursor-pointer"
                                >
                                  {lang === 'ru' ? 'Очистить поиск' : lang === 'uz' ? 'Qidiruvni tozalash' : 'Clear search'}
                                </button>

                                {searchRecoveryHints.hiddenInLeadsCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleFilterChange('all')}
                                    className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold transition cursor-pointer"
                                  >
                                    {lang === 'ru'
                                      ? `Найдено в лидах воронки: ${searchRecoveryHints.hiddenInLeadsCount} — Показать`
                                      : lang === 'uz'
                                        ? `Voronka lidlarida topildi: ${searchRecoveryHints.hiddenInLeadsCount} — Ko‘rsatish`
                                        : `Found in pipeline leads: ${searchRecoveryHints.hiddenInLeadsCount} — Show`}
                                  </button>
                                )}

                                {searchRecoveryHints.hiddenOutsidePeriodCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setFilterStartDate('');
                                      setFilterEndDate('');
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-800 border border-neutral-200 text-[11px] font-bold transition cursor-pointer"
                                  >
                                    {lang === 'ru'
                                      ? `Найдено вне периода: ${searchRecoveryHints.hiddenOutsidePeriodCount} — Сбросить даты`
                                      : lang === 'uz'
                                        ? `Davrdan tashqari: ${searchRecoveryHints.hiddenOutsidePeriodCount} — Sanalarni tozalash`
                                        : `Found outside period: ${searchRecoveryHints.hiddenOutsidePeriodCount} — Reset dates`}
                                  </button>
                                )}
                              </div>

                              {searchRecoveryHints.otherProjectsMatches.length > 0 && (
                                <div className="pt-2 border-t border-neutral-100 space-y-1.5">
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                                    {lang === 'ru'
                                      ? 'Найдено в других проектах:'
                                      : lang === 'uz'
                                        ? 'Boshqa loyihalarda topildi:'
                                        : 'Found in other projects:'}
                                  </p>
                                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                                    {searchRecoveryHints.otherProjectsMatches.map((m) => (
                                      <button
                                        key={m.id}
                                        type="button"
                                        onClick={() => handleSelectProject(m.id)}
                                        className="px-2.5 py-1 rounded-lg bg-neutral-50 hover:bg-neutral-100 text-neutral-800 border border-neutral-200 text-[11px] font-bold transition cursor-pointer"
                                      >
                                        {m.name} ({m.count})
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : (
                            <>
                              <AlertCircle className="w-6 h-6 text-neutral-300 mx-auto mb-2" />
                              <p className="text-xs font-bold text-neutral-600">{t.noIntegrationsYet}</p>
                              <p className="text-[11px] text-neutral-400 mt-1">
                                {t.createIntegrationPrompt}
                              </p>
                            </>
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-12 text-center bg-white border border-neutral-200 rounded-xl shadow-xs">
            <p className="text-xs text-neutral-500">{t.createProjectPrompt}</p>
          </div>
        )}
      </div>
    </div>

    {/* --- MODAL 1: ADD PROJECT --- */}
    {showAddProjectModal && (
      <div
        onClick={() => setShowAddProjectModal(false)}
        className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto animate-in fade-in duration-100"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-white rounded-2xl shadow-2xl border border-neutral-200/90 w-full max-w-2xl my-auto max-h-[90vh] flex flex-col overflow-hidden text-left"
        >
          <div className="bg-white px-6 py-4 flex justify-between items-center text-black border-b border-neutral-100 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-neutral-100 flex items-center justify-center border border-neutral-200/60">
                <Plus className="w-4 h-4 text-neutral-800" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-neutral-900 leading-tight">
                  {t.addProjectTitle}
                </h3>
                <p className="text-[11px] text-neutral-400">
                  {lang === 'ru' ? 'Создание нового проекта и настройка Telegram' : lang === 'uz' ? 'Yangi loyiha yaratish va Telegram sozlamalari' : 'Create new project and configure Telegram'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAddProjectModal(false)}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmitProject} className="flex flex-col flex-1 min-h-0 text-left">
            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
              {/* Основная информация */}
              <div className="space-y-3">
                <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                  {lang === 'ru' ? 'Основная информация' : lang === 'uz' ? 'Asosiy ma\'lumotlar' : 'General Information'}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                      {t.projectNameLabel} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={t.projectNamePlaceholder}
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      className="w-full px-3.5 py-2 bg-neutral-50/60 hover:bg-white focus:bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-medium text-neutral-900 focus:outline-none transition duration-150"
                    />
                  </div>

                  <div className="sm:col-span-1">
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1 flex items-center justify-between">
                      <span>{lang === 'ru' ? 'Префикс' : 'Prefiks'}</span>
                      <span className="text-[10px] text-neutral-400 font-mono font-normal">#TZPY-294</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. TZPY"
                      maxLength={10}
                      value={newProjectPrefix}
                      onChange={(e) => setNewProjectPrefix(e.target.value.toUpperCase())}
                      className="w-full px-3.5 py-2 bg-neutral-50/60 hover:bg-white focus:bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono font-bold uppercase tracking-wider text-neutral-900 focus:outline-none transition duration-150"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                    {t.projectDescLabel}
                  </label>
                  <textarea
                    placeholder={t.projectDescPlaceholder}
                    value={newProjectDesc}
                    onChange={(e) => setNewProjectDesc(e.target.value)}
                    rows={2}
                    className="w-full px-3.5 py-2 bg-neutral-50/60 hover:bg-white focus:bg-white border border-neutral-200 focus:border-black rounded-lg text-xs text-neutral-900 focus:outline-none transition duration-150 resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                      {t.monthlyLimit} (UZS)
                    </label>
                    <input
                      type="number"
                      placeholder="e.g. 2000000000"
                      value={newProjectMonthlyLimit}
                      onChange={(e) => setNewProjectMonthlyLimit(e.target.value)}
                      className="w-full px-3.5 py-2 bg-neutral-50/60 hover:bg-white focus:bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-semibold text-neutral-900 focus:outline-none transition duration-150"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1 flex items-center justify-between">
                      <span>{lang === 'ru' ? 'Субдомен (Subdomain)' : 'Subdomen'}</span>
                      <span className="text-[10px] text-neutral-400 font-normal">1 для 1.tezi.uz</span>
                    </label>
                    <input
                      type="text"
                      placeholder="1"
                      value={newProjectSubdomain}
                      onChange={(e) => setNewProjectSubdomain(e.target.value)}
                      className="w-full px-3.5 py-2 bg-neutral-50/60 hover:bg-white focus:bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-semibold text-neutral-900 focus:outline-none transition duration-150"
                    />
                  </div>
                </div>
              </div>

              {/* Настройки Telegram */}
              <div className="space-y-3 pt-3 border-t border-neutral-100">
                <div className="flex items-center gap-1.5 text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                  <Send className="w-3 h-3 text-neutral-400" />
                  <span>{lang === 'ru' ? 'Маршрутизация отчетов в Telegram' : lang === 'uz' ? 'Telegram hisobot marshrutlash' : 'Telegram Reports Routing'}</span>
                </div>

                {/* Card 1: Общая группа компании */}
                <div className="p-3.5 bg-neutral-50/80 rounded-xl border border-neutral-200/70 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-neutral-800 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-blue-500 inline-block"></span>
                      {lang === 'ru' ? 'Общая группа компании' : lang === 'uz' ? 'Kompaniyaning umumiy guruhi' : 'Main Company Group'}
                    </span>
                    <span className="text-[10px] text-neutral-400 font-medium">
                      {lang === 'ru' ? 'Темы форума (Topics)' : 'Forum mavzulari'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-neutral-600 mb-1">
                        {lang === 'ru' ? 'Тема финотчетов (Thread ID)' : lang === 'uz' ? 'Fin hisobotlar mavzusi' : 'Fin Reports Thread ID'}
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 12345"
                        value={newProjectThreadId}
                        onChange={(e) => setNewProjectThreadId(e.target.value)}
                        onBlur={(e) => setNewProjectThreadId(cleanTelegramThreadInput(e.target.value))}
                        className="w-full px-3 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono text-neutral-900 focus:outline-none transition duration-150"
                      />
                      <span className="text-[10px] text-neutral-400 mt-0.5 block">
                        {lang === 'ru' ? 'Номер темы или ссылка t.me/c/...' : 'Mavzu raqami yoki havola'}
                      </span>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-neutral-600 mb-1">
                        {lang === 'ru' ? 'Тема блогеров / слотов (опция)' : lang === 'uz' ? 'Blogger mavzusi (ixtiyoriy)' : 'Submissions Thread ID'}
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 12346"
                        value={newProjectSubmissionsThreadId}
                        onChange={(e) => setNewProjectSubmissionsThreadId(e.target.value)}
                        onBlur={(e) => setNewProjectSubmissionsThreadId(cleanTelegramThreadInput(e.target.value))}
                        className="w-full px-3 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono text-neutral-900 focus:outline-none transition duration-150"
                      />
                      <span className="text-[10px] text-neutral-400 mt-0.5 block">
                        {lang === 'ru' ? 'Для отчетов о выполнении блогеров' : 'Bajarilgan slotlar hisoboti'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card 2: Персональная группа проекта */}
                <div className="p-3.5 bg-neutral-50/80 rounded-xl border border-neutral-200/70 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-neutral-800 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block"></span>
                      {lang === 'ru' ? 'Персональная группа проекта' : lang === 'uz' ? 'Loyiha shaxsiy guruhi' : 'Project Dedicated Group'}
                    </span>
                    <span className="text-[10px] text-neutral-400 font-medium">
                      {lang === 'ru' ? 'Дублирование отчетов' : 'Hisobotlarni nusxalash'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-neutral-600 mb-1">
                      {lang === 'ru' ? 'Telegram Chat ID группы проекта' : lang === 'uz' ? 'Guruh Chat ID' : 'Group Chat ID'}
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. -1001234567890"
                      value={newProjectChatId}
                      onChange={(e) => setNewProjectChatId(e.target.value)}
                      onBlur={(e) => setNewProjectChatId(cleanTelegramChatInput(e.target.value))}
                      className="w-full px-3 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono text-neutral-900 focus:outline-none transition duration-150"
                    />
                    <span className="text-[10px] text-neutral-400 mt-0.5 block">
                      {lang === 'ru' ? 'Если указан, отчеты будут дублироваться в эту группу' : 'Kiritilsa, hisobotlar ushbu guruhga ham yuboriladi'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-neutral-200/50">
                    <div>
                      <label className="block text-[10px] font-bold text-neutral-600 mb-1">
                        {lang === 'ru' ? 'Тема финотчетов (Topic ID)' : lang === 'uz' ? 'Fin hisobotlar mavzusi' : 'Fin Reports Topic ID'}
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 326"
                        value={newProjectTopicId}
                        onChange={(e) => setNewProjectTopicId(e.target.value)}
                        onBlur={(e) => setNewProjectTopicId(cleanTelegramThreadInput(e.target.value))}
                        className="w-full px-3 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono text-neutral-900 focus:outline-none transition duration-150"
                      />
                      <span className="text-[10px] text-neutral-400 mt-0.5 block">
                        {lang === 'ru' ? 'Пусто = общая лента чата' : 'Bo‘sh = umumiy lenta'}
                      </span>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-neutral-600 mb-1">
                        {lang === 'ru' ? 'Тема блогеров / слотов (Topic ID)' : lang === 'uz' ? 'Blogger hisobotlari mavzusi' : 'Submissions Topic ID'}
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 327"
                        value={newProjectSubmissionsTopicId}
                        onChange={(e) => setNewProjectSubmissionsTopicId(e.target.value)}
                        onBlur={(e) => setNewProjectSubmissionsTopicId(cleanTelegramThreadInput(e.target.value))}
                        className="w-full px-3 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono text-neutral-900 focus:outline-none transition duration-150"
                      />
                      <span className="text-[10px] text-neutral-400 mt-0.5 block">
                        {lang === 'ru' ? 'Отчеты о выполнении блогеров' : 'Bajarilgan ishlar mavzusi'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-neutral-50/90 border-t border-neutral-200 flex gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowAddProjectModal(false)}
                className="flex-1 py-2.5 border border-neutral-200 hover:bg-neutral-100 text-neutral-700 font-bold text-xs rounded-lg transition duration-150 cursor-pointer"
              >
                {t.cancelBtn}
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 bg-black hover:bg-neutral-900 text-white font-bold text-xs rounded-lg transition duration-150 cursor-pointer shadow-xs"
              >
                {t.createBtn}
              </button>
            </div>
          </form>
        </div>
      </div>
    )}

    {/* --- MODAL 1B: EDIT PROJECT --- */}
    {showEditProjectModal && (
      <div
        onClick={() => setShowEditProjectModal(false)}
        className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto animate-in fade-in duration-100"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-white rounded-2xl shadow-2xl border border-neutral-200/90 w-full max-w-2xl my-auto max-h-[90vh] flex flex-col overflow-hidden text-left"
        >
          <div className="bg-white px-6 py-4 flex justify-between items-center text-black border-b border-neutral-100 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-neutral-100 flex items-center justify-center border border-neutral-200/60">
                <Edit3 className="w-4 h-4 text-neutral-800" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-neutral-900 leading-tight">
                  {lang === 'ru' ? 'Редактировать проект' : lang === 'uz' ? 'Loyihani tahrirlash' : 'Edit Project'}
                </h3>
                <p className="text-[11px] text-neutral-400">
                  {selectedProject ? selectedProject.name : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowEditProjectModal(false)}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmitEditProject} className="flex flex-col flex-1 min-h-0 text-left">
            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
              {/* Основная информация */}
              <div className="space-y-3">
                <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                  {lang === 'ru' ? 'Основная информация' : lang === 'uz' ? 'Asosiy ma\'lumotlar' : 'General Information'}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                      {t.projectNameLabel} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={t.projectNamePlaceholder}
                      value={editProjectName}
                      onChange={(e) => setEditProjectName(e.target.value)}
                      className="w-full px-3.5 py-2 bg-neutral-50/60 hover:bg-white focus:bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-medium text-neutral-900 focus:outline-none transition duration-150"
                    />
                  </div>

                  <div className="sm:col-span-1">
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1 flex items-center justify-between">
                      <span>{lang === 'ru' ? 'Префикс' : 'Prefiks'}</span>
                      <span className="text-[10px] text-neutral-400 font-mono font-normal">#TZPY-294</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. TZPY"
                      maxLength={10}
                      value={editProjectPrefix}
                      onChange={(e) => setEditProjectPrefix(e.target.value.toUpperCase())}
                      className="w-full px-3.5 py-2 bg-neutral-50/60 hover:bg-white focus:bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono font-bold uppercase tracking-wider text-neutral-900 focus:outline-none transition duration-150"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                    {t.projectDescLabel}
                  </label>
                  <textarea
                    placeholder={t.projectDescPlaceholder}
                    value={editProjectDesc}
                    onChange={(e) => setEditProjectDesc(e.target.value)}
                    rows={2}
                    className="w-full px-3.5 py-2 bg-neutral-50/60 hover:bg-white focus:bg-white border border-neutral-200 focus:border-black rounded-lg text-xs text-neutral-900 focus:outline-none transition duration-150 resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                      {t.monthlyLimit} (UZS)
                    </label>
                    <input
                      type="number"
                      placeholder="e.g. 2000000000"
                      value={editProjectMonthlyLimit}
                      onChange={(e) => setEditProjectMonthlyLimit(e.target.value)}
                      className="w-full px-3.5 py-2 bg-neutral-50/60 hover:bg-white focus:bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-semibold text-neutral-900 focus:outline-none transition duration-150"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1 flex items-center justify-between">
                      <span>{lang === 'ru' ? 'Субдомен (Subdomain)' : 'Subdomen'}</span>
                      <span className="text-[10px] text-neutral-400 font-normal">1 для 1.tezi.uz</span>
                    </label>
                    <input
                      type="text"
                      placeholder="1"
                      value={editProjectSubdomain}
                      onChange={(e) => setEditProjectSubdomain(e.target.value)}
                      className="w-full px-3.5 py-2 bg-neutral-50/60 hover:bg-white focus:bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-semibold text-neutral-900 focus:outline-none transition duration-150"
                    />
                  </div>
                </div>
              </div>

              {/* Настройки Telegram */}
              <div className="space-y-3 pt-3 border-t border-neutral-100">
                <div className="flex items-center gap-1.5 text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                  <Send className="w-3 h-3 text-neutral-400" />
                  <span>{lang === 'ru' ? 'Маршрутизация отчетов в Telegram' : lang === 'uz' ? 'Telegram hisobot marshrutlash' : 'Telegram Reports Routing'}</span>
                </div>

                {/* Card 1: Общая группа компании */}
                <div className="p-3.5 bg-neutral-50/80 rounded-xl border border-neutral-200/70 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-neutral-800 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-blue-500 inline-block"></span>
                      {lang === 'ru' ? 'Общая группа компании' : lang === 'uz' ? 'Kompaniyaning umumiy guruhi' : 'Main Company Group'}
                    </span>
                    <span className="text-[10px] text-neutral-400 font-medium">
                      {lang === 'ru' ? 'Темы форума (Topics)' : 'Forum mavzulari'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-neutral-600 mb-1">
                        {lang === 'ru' ? 'Тема финотчетов (Thread ID)' : lang === 'uz' ? 'Fin hisobotlar mavzusi' : 'Fin Reports Thread ID'}
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 12345"
                        value={editProjectThreadId}
                        onChange={(e) => setEditProjectThreadId(e.target.value)}
                        onBlur={(e) => setEditProjectThreadId(cleanTelegramThreadInput(e.target.value))}
                        className="w-full px-3 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono text-neutral-900 focus:outline-none transition duration-150"
                      />
                      <span className="text-[10px] text-neutral-400 mt-0.5 block">
                        {lang === 'ru' ? 'Номер темы или ссылка t.me/c/...' : 'Mavzu raqami yoki havola'}
                      </span>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-neutral-600 mb-1">
                        {lang === 'ru' ? 'Тема блогеров / слотов (опция)' : lang === 'uz' ? 'Blogger mavzusi (ixtiyoriy)' : 'Submissions Thread ID'}
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 12346"
                        value={editProjectSubmissionsThreadId}
                        onChange={(e) => setEditProjectSubmissionsThreadId(e.target.value)}
                        onBlur={(e) => setEditProjectSubmissionsThreadId(cleanTelegramThreadInput(e.target.value))}
                        className="w-full px-3 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono text-neutral-900 focus:outline-none transition duration-150"
                      />
                      <span className="text-[10px] text-neutral-400 mt-0.5 block">
                        {lang === 'ru' ? 'Для отчетов о выполнении блогеров' : 'Bajarilgan slotlar hisoboti'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card 2: Персональная группа проекта */}
                <div className="p-3.5 bg-neutral-50/80 rounded-xl border border-neutral-200/70 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-neutral-800 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block"></span>
                      {lang === 'ru' ? 'Персональная группа проекта' : lang === 'uz' ? 'Loyiha shaxsiy guruhi' : 'Project Dedicated Group'}
                    </span>
                    <span className="text-[10px] text-neutral-400 font-medium">
                      {lang === 'ru' ? 'Дублирование отчетов' : 'Hisobotlarni nusxalash'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-neutral-600 mb-1">
                      {lang === 'ru' ? 'Telegram Chat ID группы проекта' : lang === 'uz' ? 'Guruh Chat ID' : 'Group Chat ID'}
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. -1001234567890"
                      value={editProjectChatId}
                      onChange={(e) => setEditProjectChatId(e.target.value)}
                      onBlur={(e) => setEditProjectChatId(cleanTelegramChatInput(e.target.value))}
                      className="w-full px-3 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono text-neutral-900 focus:outline-none transition duration-150"
                    />
                    <span className="text-[10px] text-neutral-400 mt-0.5 block">
                      {lang === 'ru' ? 'Если указан, отчеты будут дублироваться в эту группу' : 'Kiritilsa, hisobotlar ushbu guruhga ham yuboriladi'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-neutral-200/50">
                    <div>
                      <label className="block text-[10px] font-bold text-neutral-600 mb-1">
                        {lang === 'ru' ? 'Тема финотчетов (Topic ID)' : lang === 'uz' ? 'Fin hisobotlar mavzusi' : 'Fin Reports Topic ID'}
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 326"
                        value={editProjectTopicId}
                        onChange={(e) => setEditProjectTopicId(e.target.value)}
                        onBlur={(e) => setEditProjectTopicId(cleanTelegramThreadInput(e.target.value))}
                        className="w-full px-3 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono text-neutral-900 focus:outline-none transition duration-150"
                      />
                      <span className="text-[10px] text-neutral-400 mt-0.5 block">
                        {lang === 'ru' ? 'Пусто = общая лента чата' : 'Bo‘sh = umumiy lenta'}
                      </span>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-neutral-600 mb-1">
                        {lang === 'ru' ? 'Тема блогеров / слотов (Topic ID)' : lang === 'uz' ? 'Blogger hisobotlari mavzusi' : 'Submissions Topic ID'}
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 327"
                        value={editProjectSubmissionsTopicId}
                        onChange={(e) => setEditProjectSubmissionsTopicId(e.target.value)}
                        onBlur={(e) => setEditProjectSubmissionsTopicId(cleanTelegramThreadInput(e.target.value))}
                        className="w-full px-3 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs font-mono text-neutral-900 focus:outline-none transition duration-150"
                      />
                      <span className="text-[10px] text-neutral-400 mt-0.5 block">
                        {lang === 'ru' ? 'Отчеты о выполнении блогеров' : 'Bajarilgan ishlar mavzusi'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-neutral-50/90 border-t border-neutral-200 flex gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowEditProjectModal(false)}
                className="flex-1 py-2.5 border border-neutral-200 hover:bg-neutral-100 text-neutral-700 font-bold text-xs rounded-lg transition duration-150 cursor-pointer"
              >
                {t.cancelBtn}
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 bg-black hover:bg-neutral-900 text-white font-bold text-xs rounded-lg transition duration-150 cursor-pointer shadow-xs"
              >
                {lang === 'ru' ? 'Сохранить' : lang === 'uz' ? 'Saqlash' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      </div>
    )}

    {/* --- MODAL 2: ADD/EDIT INTEGRATION --- */}
    {(showAddIntegrationModal || editingIntegration) && (
      <div
        onClick={() => {
          setShowAddIntegrationModal(false);
          setEditingIntegration(null);
        }}
        className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto animate-in fade-in duration-100"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-white rounded-xl shadow-lg border border-neutral-200 w-full max-w-2xl my-auto max-h-[90vh] flex flex-col overflow-hidden text-left"
        >
          <div className="bg-white px-6 py-4 flex justify-between items-center text-black border-b border-neutral-200 shrink-0">
            <div className="flex items-center gap-3">
              <h3 className="font-bold text-sm uppercase tracking-wider">
                {editingIntegration ? t.editIntegration : t.newIntegration}
              </h3>
              {!editingIntegration && (
                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-neutral-100 border border-neutral-200/80 rounded-lg text-[10px] text-neutral-600 font-medium">
                  <User className="w-3 h-3 text-neutral-500 shrink-0" />
                  <span>{t.creatingAsUser || 'Создает:'} <strong className="text-black font-bold">{currentUserName || currentUserEmail || 'Super Admin'}</strong></span>
                </div>
              )}
              {editingIntegration && (
                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-neutral-100 border border-neutral-200/80 rounded-lg text-[10px] text-neutral-600 font-medium">
                  <User className="w-3 h-3 text-neutral-500 shrink-0" />
                  <span>{t.kanbanCreatedByLabel || 'Создал:'} <strong className="text-black font-bold">{editingIntegration.createdBy || (t.kanbanNotSpecified || 'Не указан')}</strong></span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAddIntegrationModal(false);
                setEditingIntegration(null);
              }}
              className="text-neutral-400 hover:text-black font-bold text-sm cursor-pointer p-1 rounded transition duration-150"
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleSubmitIntegration} className="flex flex-col flex-1 min-h-0 text-left">
            <div className="p-6 space-y-4 overflow-y-auto flex-1">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1.5">
                  {t.bloggerColumn} *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Alex Fitness Hub"
                  value={bloggerName}
                  onChange={(e) => setBloggerName(e.target.value)}
                  className="w-full px-4 py-2 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs focus:outline-none transition duration-150"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1.5">
                  {t.platformColumn} *
                </label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as any)}
                  className="w-full px-4 py-2 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs focus:outline-none transition duration-150"
                >
                  <option value="Telegram">Telegram</option>
                  <option value="Instagram">Instagram</option>
                  <option value="YouTube">YouTube</option>
                  <option value="MAX">MAX</option>
                  <option value="TikTok">TikTok</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1.5">
                  {t.bloggerPageLinkLabel || (lang === 'ru' ? 'Ссылка на страницу / канал блогера' : lang === 'uz' ? 'Blogger sahifasi / kanali havolasi' : 'Blogger Page / Channel Link')}
                </label>
                <input
                  type="text"
                  placeholder="https://instagram.com/alex_fit или @username"
                  value={bloggerPageLink}
                  onChange={(e) => setBloggerPageLink(e.target.value)}
                  className="w-full px-4 py-2 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs focus:outline-none transition duration-150"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1.5">
                  {t.referralLinkField}
                </label>
                <input
                  type="text"
                  placeholder="https://saas-ai.com/join?utm_source=alex_fit"
                  value={referralLink}
                  onChange={(e) => setReferralLink(e.target.value)}
                  className="w-full px-4 py-2 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs focus:outline-none transition duration-150"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1.5">
                  {lang === 'ru' ? 'Личный Telegram блогера' : lang === 'uz' ? 'Blogger shaxsiy Telegrami' : 'Personal Telegram'}
                </label>
                <input
                  type="text"
                  placeholder="@username или https://t.me/..."
                  value={telegramUsername}
                  onChange={(e) => setTelegramUsername(e.target.value)}
                  className="w-full px-4 py-2 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs focus:outline-none transition duration-150"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1.5">
                {t.dateColumn || t.startDateColumn} *
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-4 py-2 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs focus:outline-none transition duration-150"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1.5">
                  {t.pricePerSlotField} *
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  value={pricePerSlot}
                  onChange={(e) => setPricePerSlot(Number(e.target.value))}
                  className="w-full px-4 py-2 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs focus:outline-none transition duration-150 font-bold text-black"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1.5">
                  {t.slotsCountField} *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={slotsCount}
                  onChange={(e) => setSlotsCount(Number(e.target.value))}
                  className="w-full px-4 py-2 bg-white border border-neutral-200 focus:border-black rounded-lg text-xs focus:outline-none transition duration-150 font-bold text-black"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-black uppercase tracking-wider mb-1.5">
                  {t.totalSumField}
                </label>
                <input
                  type="text"
                  disabled
                  value={calculatedTotal.toLocaleString('ru-RU')}
                  className="w-full px-4 py-2 bg-neutral-100 border border-neutral-200 rounded-lg text-xs font-bold text-black select-none"
                />
              </div>
            </div>

            {/* Checkbox to Toggle Individual Slots Configuration */}
            <div className="flex items-center gap-2 mb-2">
              <input
                type="checkbox"
                id="customize-slots-checkbox"
                checked={customizeSlots}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setCustomizeSlots(checked);
                  if (checked && slotGroups.length === 0) {
                    setSlotGroups([{ quantity: slotsCount, platform: platform, format: getDefaultFormat(platform) }]);
                  }
                }}
                className="w-3.5 h-3.5 accent-black rounded border-neutral-300 focus:ring-black cursor-pointer"
              />
              <label htmlFor="customize-slots-checkbox" className="text-[10px] font-bold text-neutral-600 select-none cursor-pointer">
                {t.customizeSlotsLabel}
              </label>
            </div>

            {/* Grouped Slots Configurer */}
            {customizeSlots && (
              <div className="bg-neutral-50 p-3 rounded-lg border border-neutral-200 text-left space-y-2">
                <div className="flex justify-between items-center border-b border-neutral-200 pb-1.5">
                  <label className="block text-[9px] font-black text-neutral-500 uppercase tracking-wide">
                    {t.configureSlotsTitle}
                  </label>
                  <span className="text-[9px] font-bold text-neutral-400">
                    {slotGroups.reduce((acc, g) => acc + g.quantity, 0)} / {slotsCount}
                  </span>
                </div>

                <div className="space-y-2 max-h-[160px] overflow-y-auto pr-1">
                  {slotGroups.map((group, index) => (
                    <div key={index} className="flex items-center gap-1.5 p-1.5 bg-white border border-neutral-150 rounded-lg text-xs">
                      {/* Quantity input */}
                      <input
                        type="number"
                        required
                        min={1}
                        max={slotsCount}
                        value={group.quantity}
                        onChange={(e) => {
                          const val = Math.max(1, Number(e.target.value));
                          const otherSum = slotGroups.reduce((acc, g, idx) => idx === index ? acc : acc + g.quantity, 0);
                          if (otherSum + val > slotsCount) {
                            alert(lang === 'ru'
                              ? `Количество настроенных слотов не должно превышать общее количество (${slotsCount})!`
                              : lang === 'uz'
                                ? `Sozlangan slotlar soni umumiy slotlar sonidan (${slotsCount}) oshib ketmasligi kerak!`
                                : `Configured slots count cannot exceed total slots count (${slotsCount})!`
                            );
                            return;
                          }
                          const nextGroups = [...slotGroups];
                          nextGroups[index].quantity = val;
                          setSlotGroups(nextGroups);
                        }}
                        className="w-12 bg-neutral-50 border border-neutral-200 rounded px-1.5 py-1 text-[10px] font-bold text-black focus:outline-none text-center"
                        title="Quantity"
                      />

                      {/* Platform selector */}
                      <select
                        value={group.platform}
                        onChange={(e) => {
                          const platVal = e.target.value as 'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok';
                          const nextGroups = [...slotGroups];
                          nextGroups[index] = {
                            ...nextGroups[index],
                            platform: platVal,
                            format: getDefaultFormat(platVal)
                          };
                          setSlotGroups(nextGroups);
                        }}
                        className="bg-neutral-50 border border-neutral-200 rounded px-1.5 py-1 text-[10px] font-bold text-black focus:outline-none"
                      >
                        <option value="Telegram">Telegram</option>
                        <option value="Instagram">Instagram</option>
                        <option value="YouTube">YouTube</option>
                        <option value="MAX">MAX</option>
                        <option value="TikTok">TikTok</option>
                      </select>

                      {/* Format Selector */}
                      <select
                        value={group.format}
                        onChange={(e) => {
                          const nextGroups = [...slotGroups];
                          nextGroups[index].format = e.target.value;
                          setSlotGroups(nextGroups);
                        }}
                        className="bg-neutral-50 border border-neutral-200 rounded px-1.5 py-1 text-[10px] font-bold text-black focus:outline-none flex-1"
                      >
                        {group.platform === 'Instagram' && (
                          <>
                            <option value="Stories">Instagram Stories</option>
                            <option value="Reels">Instagram Reels</option>
                            <option value="VideoBadge">{lang === 'ru' ? 'Плашка на видео' : lang === 'uz' ? 'Videodagi plashka' : 'Video badge'}</option>
                          </>
                        )}
                        {group.platform === 'Telegram' && (
                          <>
                            <option value="Post">Telegram Post</option>
                            <option value="Stories">Telegram Stories</option>
                          </>
                        )}
                        {group.platform === 'YouTube' && (
                          <>
                            <option value="Shorts">YouTube Shorts</option>
                            <option value="Integration">YouTube Integration</option>
                          </>
                        )}
                        {group.platform === 'MAX' && (
                          <>
                            <option value="Post">MAX Post</option>
                          </>
                        )}
                        {group.platform === 'TikTok' && (
                          <>
                            <option value="VideoPost">{lang === 'ru' ? 'TikTok Видео-Пост' : lang === 'uz' ? 'TikTok Video-Post' : 'TikTok Video Post'}</option>
                          </>
                        )}
                      </select>

                      {/* Delete group button */}
                      <button
                        type="button"
                        onClick={() => {
                          setSlotGroups(slotGroups.filter((_, idx) => idx !== index));
                        }}
                        className="text-red-500 hover:bg-neutral-100 p-1 rounded text-xs font-bold"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>

                {/* Add group button */}
                <button
                  type="button"
                  onClick={() => {
                    const currentSum = slotGroups.reduce((acc, g) => acc + g.quantity, 0);
                    if (currentSum + 1 > slotsCount) {
                      alert(lang === 'ru'
                        ? `Количество настроенных слотов не должно превышать общее количество (${slotsCount})!`
                        : lang === 'uz'
                          ? `Sozlangan slotlar soni umumiy slotlar sonidan (${slotsCount}) oshib ketmasligi kerak!`
                          : `Configured slots count cannot exceed total slots count (${slotsCount})!`
                      );
                      return;
                    }
                    setSlotGroups([...slotGroups, { quantity: 1, platform: platform, format: getDefaultFormat(platform) }]);
                  }}
                  className="w-full py-1.5 text-[10px] font-extrabold text-neutral-600 hover:text-black border border-dashed border-neutral-300 rounded hover:border-neutral-400 bg-white transition"
                >
                  + {lang === 'ru' ? 'Добавить группу слотов' : lang === 'uz' ? 'Slotlar guruhini qo‘shish' : 'Add Slot Group'}
                </button>
              </div>
            )}

            </div>

            <div className="p-4 bg-neutral-50/90 border-t border-neutral-200 flex gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowAddIntegrationModal(false);
                  setEditingIntegration(null);
                }}
                className="flex-1 py-2.5 border border-neutral-200 hover:bg-neutral-100 text-neutral-700 font-bold text-xs rounded-lg transition duration-150 cursor-pointer"
              >
                {t.cancelBtn}
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 bg-black hover:bg-neutral-900 text-white font-bold text-xs rounded-lg transition duration-150 cursor-pointer shadow-xs"
              >
                {editingIntegration ? t.saveChangesBtn : t.addIntegrationBtn}
              </button>
            </div>
          </form>
        </div>
      </div>
    )}

    {/* Detailed Integration Info Modal */}
    {selectedIntegrationForDetails && (
      <div
        onClick={() => setSelectedIntegrationForDetails(null)}
        className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 transition-all duration-200 animate-in fade-in overflow-y-auto"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg bg-white rounded-2xl shadow-xl overflow-hidden flex flex-col my-auto max-h-[85vh] text-left border border-neutral-200"
        >
          {/* Modal Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100 bg-neutral-50/50">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-black text-neutral-400 uppercase tracking-widest block">
                  {t.integrationDetailsTitle || 'Integration Details'}
                </span>
                {selectedIntegrationForDetails.createdBy && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-neutral-200/70 text-neutral-700 text-[10px] font-semibold">
                    <User className="w-2.5 h-2.5 text-neutral-500" />
                    <span>{selectedIntegrationForDetails.createdBy}</span>
                  </span>
                )}
              </div>
              <span className="font-extrabold text-[13px] text-black uppercase tracking-tight">
                {selectedIntegrationForDetails.bloggerName || ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedIntegrationForDetails(null)}
              className="p-1 rounded-full hover:bg-neutral-200 text-neutral-400 hover:text-black transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Modal Content Scroll Area */}
          <div className="p-5 overflow-y-auto space-y-4 text-xs">
            {/* Main Fields Grid */}
            <div className="bg-neutral-50 p-4 rounded-xl border border-neutral-200/50 space-y-3">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-wide">{t.platformColumn || 'Platform'}</p>
                  <div className="mt-1">
                    <span className={`px-2 py-0.5 text-[10px] font-black rounded-md uppercase ${getPlatformBadgeClasses(selectedIntegrationForDetails.platform)}`}>
                      {selectedIntegrationForDetails.platform || '—'}
                    </span>
                  </div>
                </div>
                <div>
                  <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-wide">
                    {t.createdByField || (lang === 'ru' ? 'Создан кем' : lang === 'uz' ? 'Kim tomonidan yaratildi' : 'Created By')}
                  </p>
                  <p className="font-bold text-neutral-800 mt-1 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                    <span className="truncate">{selectedIntegrationForDetails.createdBy || (t.kanbanNotSpecified || 'Не указан')}</span>
                  </p>
                </div>
              </div>
              <div className="border-t border-neutral-200/60 pt-2.5 grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-wide">
                    {t.dateColumn || t.startDateColumn || 'Date'}
                  </p>
                  <p className="font-bold text-neutral-800 mt-0.5 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-neutral-400" />
                    {selectedIntegrationForDetails.startDate || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-wide">
                    {t.lastPaymentColumn || 'Последняя оплата'}
                  </p>
                  <p className="font-bold text-neutral-800 mt-0.5 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-emerald-500" />
                    {(() => {
                      const paymentMeta = paymentMetaByIntegrationId.get(String(selectedIntegrationForDetails.id));
                      return paymentMeta?.lastPaymentDate || (paymentMeta?.isFallbackDealDate ? paymentMeta.displayDate : '—');
                    })()}
                  </p>
                </div>
              </div>
            </div>

            {/* Financial Metrics */}
            <div className="border border-neutral-100 rounded-xl p-4 space-y-2.5">
              <h4 className="font-bold text-[10px] text-neutral-400 uppercase tracking-wider border-b border-neutral-50 pb-1.5">
                Финансы / Financials
              </h4>
              <div className="space-y-1.5">
                <div className="flex justify-between py-0.5">
                  <span className="text-neutral-500">{t.priceColumn || 'Price'}:</span>
                  <span className="font-bold text-neutral-800">
                    {Number(selectedIntegrationForDetails.pricePerSlot || 0).toLocaleString('ru-RU')} UZS
                  </span>
                </div>
                <div className="flex justify-between py-0.5">
                  <span className="text-neutral-500">{t.slotsColumn || 'Slots'}:</span>
                  <span className="font-bold text-neutral-800">
                    {Number(selectedIntegrationForDetails.slotsCount || 0)}
                  </span>
                </div>
                <div className="flex justify-between py-0.5 border-t border-neutral-50 pt-1.5">
                  <span className="text-neutral-500">{t.totalSumColumn || 'Total Sum'}:</span>
                  <span className="font-black text-black">
                    {formatPrice(selectedIntegrationForDetails.totalAmount || 0)} UZS
                  </span>
                </div>
                {(allowedMetrics || []).includes('financial_metrics') && (
                  <>
                    <div className="flex justify-between py-0.5">
                      <span className="text-neutral-500">{t.metricPaidToBlogger || 'Paid'}:</span>
                      <span className="font-extrabold text-emerald-600">
                        {formatPrice(selectedIntegrationForDetails.paidAmount || 0)} UZS
                      </span>
                    </div>
                    <div className="flex justify-between items-center py-0.5 border-t border-neutral-50 pt-1.5">
                      <span className="text-neutral-500 font-bold">{t.metricRemainingToPay || 'Remaining'}:</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-black text-rose-600">
                          {formatPrice(Math.max(0, cleanAmount(selectedIntegrationForDetails.totalAmount || 0) - cleanAmount(selectedIntegrationForDetails.paidAmount || 0)))} UZS
                        </span>
                        {Math.max(0, Number(selectedIntegrationForDetails.totalAmount || 0) - Number(selectedIntegrationForDetails.paidAmount || 0)) > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedIntegrationForDetails(null);
                              if (onNavigateToReports) {
                                onNavigateToReports(selectedIntegrationForDetails.projectId, selectedIntegrationForDetails.bloggerName, 'remaining');
                              }
                            }}
                            className="px-1.5 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold border border-rose-150 transition"
                          >
                            {lang === 'ru' ? 'Доплатить' : (lang === 'uz' ? 'To‘lash' : 'Pay remaining')}
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Payment History */}
            {(allowedMetrics || []).includes('financial_metrics') && (() => {
              const paymentHistory = paymentMetaByIntegrationId.get(String(selectedIntegrationForDetails.id))?.reports || [];
              const getPaymentTypeLabel = (type?: string) => {
                if (type === 'remaining') return t.paymentTypeRemaining || 'Доплата';
                if (type === 'prepaid') return t.paymentTypePrepaid || 'Предоплата';
                return t.paymentTypeFull || 'Полная';
              };
              const getPaymentTypeBadgeClasses = (type?: string) => {
                if (type === 'remaining') return 'bg-sky-50 text-sky-700 border-sky-200';
                if (type === 'prepaid') return 'bg-amber-50 text-amber-700 border-amber-200';
                return 'bg-emerald-50 text-emerald-700 border-emerald-200';
              };

              return (
                <div className="border border-neutral-100 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-neutral-50 pb-1.5">
                    <h4 className="font-bold text-[10px] text-neutral-400 uppercase tracking-wider">
                      {t.paymentHistoryTitle || 'История оплат'}
                    </h4>
                    <span className="text-[10px] font-bold text-neutral-500 bg-neutral-100 px-1.5 py-0.5 rounded">
                      {paymentHistory.length}
                    </span>
                  </div>
                  {paymentHistory.length === 0 ? (
                    <p className="text-[11px] text-neutral-400 italic">
                      {Number(selectedIntegrationForDetails.paidAmount || 0) > 0
                        ? (t.dealDateFallbackHint || 'Дата сделки (без отчёта об оплате)')
                        : (t.noPaymentsYet || 'Оплат пока не зафиксировано')}
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                      {paymentHistory.map((rep) => {
                        const repAmount = Number(rep.paidAmount) || Number(rep.totalAmount) || 0;
                        const repDate = (rep.date || '').slice(0, 10) || '—';
                        const repSlots = Number(rep.paidSlotsCount) || 0;
                        return (
                          <div
                            key={rep.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-neutral-50/80 border border-neutral-100"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="inline-flex items-center gap-1 font-bold text-neutral-800 whitespace-nowrap">
                                <Calendar className="w-3 h-3 text-neutral-400 shrink-0" />
                                {repDate}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border whitespace-nowrap ${getPaymentTypeBadgeClasses(rep.paymentType)}`}>
                                {getPaymentTypeLabel(rep.paymentType)}
                              </span>
                              {rep.formattedId && (
                                <span className="text-[10px] font-mono text-neutral-400 whitespace-nowrap">
                                  {rep.formattedId}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {repSlots > 0 && (
                                <span className="text-[10px] text-neutral-500 font-medium whitespace-nowrap">
                                  {repSlots} {lang === 'ru' ? 'сл.' : lang === 'uz' ? 'sl.' : 'sl.'}
                                </span>
                              )}
                              <span className="font-extrabold text-emerald-600 whitespace-nowrap">
                                {formatPrice(repAmount)} UZS
                              </span>
                              {rep.telegramMessageUrl && (
                                <a
                                  href={rep.telegramMessageUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="p-1 rounded bg-sky-50 hover:bg-sky-100 text-sky-600 border border-sky-100 transition"
                                  title="Telegram"
                                >
                                  <Send className="w-2.5 h-2.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Links */}
            <div className="space-y-3">
              {selectedIntegrationForDetails.telegramUsername && (
                <div className="space-y-1">
                  <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-wide">
                    {lang === 'ru' ? 'Личный Telegram блогера' : lang === 'uz' ? 'Blogger shaxsiy Telegrami' : 'Personal Telegram'}
                  </p>
                  <div className="flex items-center justify-between gap-2 bg-sky-50/60 p-2 rounded-lg border border-sky-100">
                    <span className="font-bold text-sky-900 text-xs flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5 text-sky-500" />
                      {formatTelegramHandle(selectedIntegrationForDetails.telegramUsername)}
                    </span>
                    <a
                      href={formatTelegramLink(selectedIntegrationForDetails.telegramUsername)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 bg-sky-500 hover:bg-sky-600 text-white rounded-md text-[10px] font-bold inline-flex items-center gap-1 shadow-xs transition shrink-0"
                      title="Открыть чат в Telegram"
                    >
                      <span>Написать</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </div>
                </div>
              )}
              {selectedIntegrationForDetails.bloggerPageLink && (
                <div className="space-y-1">
                  <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-wide">
                    {t.bloggerPageLinkLabel || (lang === 'ru' ? 'Ссылка на страницу блогера' : lang === 'uz' ? 'Blogger sahifasi havolasi' : 'Blogger Page Link')}
                  </p>
                  <div className="flex items-center gap-2 bg-neutral-50 p-2 rounded-lg border border-neutral-100">
                    <span className="font-mono text-neutral-800 font-medium break-all flex-1 select-all">{selectedIntegrationForDetails.bloggerPageLink}</span>
                    <a
                      href={selectedIntegrationForDetails.bloggerPageLink}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1 bg-white hover:bg-neutral-100 rounded border border-neutral-200 text-neutral-600 transition shrink-0"
                      title="Open link"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              )}

              {selectedIntegrationForDetails.referralLink && (
                <div className="space-y-1">
                  <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-wide">{t.referralLinkField || 'UTM Link'}</p>
                  <div className="flex items-center gap-2 bg-neutral-50 p-2 rounded-lg border border-neutral-100">
                    <span className="font-mono text-neutral-800 font-medium break-all flex-1 select-all">{selectedIntegrationForDetails.referralLink}</span>
                    <a
                      href={selectedIntegrationForDetails.referralLink}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1 bg-white hover:bg-neutral-100 rounded border border-neutral-200 text-neutral-600 transition shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-wide">
                  {lang === 'ru' ? 'Ссылка для отчета блогера' : lang === 'uz' ? 'Blogger hisoboti havolasi' : 'Blogger Execution Report Link'}
                </p>
                {(() => {
                  const cabinetUrl = getCabinetUrl(selectedIntegrationForDetails.bloggerCabinetToken || selectedIntegrationForDetails.id);
                  return (
                    <div className="flex items-center gap-2 bg-neutral-50 p-2 rounded-lg border border-neutral-100">
                      <span className="font-mono text-neutral-800 font-medium break-all flex-1 select-all">{cabinetUrl}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await copyToClipboard(cabinetUrl);
                          setCopiedCabinetLink(true);
                          setTimeout(() => setCopiedCabinetLink(false), 2000);
                        }}
                        className={`p-1 rounded border transition shrink-0 cursor-pointer ${copiedCabinetLink
                          ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                          : 'bg-white hover:bg-neutral-100 border-neutral-200 text-neutral-600'
                          }`}
                        title={copiedCabinetLink ? (lang === 'ru' ? 'Скопировано!' : 'Copied!') : (lang === 'ru' ? 'Копировать ссылку' : 'Copy link')}
                      >
                        {copiedCabinetLink ? <Check className="w-3.5 h-3.5 text-white" /> : <Link className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Slots deliverables / submissions list */}
            {(() => {
              const sub = (Array.isArray(submissions) ? submissions : []).find(s => String(s.integrationId) === String(selectedIntegrationForDetails.id));
              const slotsList = (selectedIntegrationForDetails.slotsConfig && Array.isArray(selectedIntegrationForDetails.slotsConfig) && selectedIntegrationForDetails.slotsConfig.length > 0)
                ? selectedIntegrationForDetails.slotsConfig
                : (selectedIntegrationForDetails.slotsCount || sub)
                  ? Array.from({ length: selectedIntegrationForDetails.slotsCount || 1 }, () => ({
                    platform: selectedIntegrationForDetails.platform || 'Instagram',
                    format: 'Post'
                  }))
                  : [];

              if (slotsList.length === 0) return null;

              const parentProj = projects.find(p => String(p.id) === String(selectedIntegrationForDetails.projectId));
              const threadId = parentProj?.telegramThreadId;

              // Dynamically resolve Telegram Group link from existing slot tg URLs or default submissions chat
              let detectedTgChatId = '4424306910'; // Default submissions group: Reklama | Integratsiyalar
              if (sub && sub.data) {
                for (const key of Object.keys(sub.data)) {
                  if (key.endsWith('_tg_url') && typeof sub.data[key] === 'string') {
                    const match = sub.data[key].match(/t\.me\/c\/(\d+)\//);
                    if (match && match[1]) {
                      detectedTgChatId = match[1];
                      break;
                    }
                  }
                }
              }

              const defaultTgUrl = threadId
                ? (threadId.startsWith('http') ? threadId : `https://t.me/c/${detectedTgChatId}/${threadId}`)
                : `https://t.me/c/${detectedTgChatId}`;

              const formatProofDate = (dateVal?: string) => {
                if (!dateVal) return '';
                try {
                  const d = new Date(dateVal);
                  if (isNaN(d.getTime())) return '';
                  return d.toLocaleDateString(lang === 'uz' ? 'uz-UZ' : lang === 'en' ? 'en-US' : 'ru-RU', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                  });
                } catch {
                  return '';
                }
              };

              return (
                <div className="border border-neutral-100 rounded-xl p-4 space-y-2.5">
                  <h4 className="font-bold text-[10px] text-neutral-400 uppercase tracking-wider border-b border-neutral-50 pb-1.5 flex justify-between items-center">
                    <span>Публикации / Deliverables</span>
                    <a
                      href={defaultTgUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-600 hover:text-sky-700 transition"
                      title="Открыть Telegram"
                    >
                      <Send className="w-3 h-3 text-sky-500" />
                      <span>Telegram Группа</span>
                    </a>
                  </h4>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {slotsList.map((slot, index) => {
                      if (!slot) return null;
                      const slotKey = `slot_${index + 1}`;
                      const submissionUrl = (sub && sub.data) ? sub.data[slotKey] : undefined;
                      const slotTgUrl = (sub && sub.data) ? sub.data[`${slotKey}_tg_url`] : undefined;
                      const slotSubmittedAt = (sub && sub.data && sub.data[`${slotKey}_submitted_at`])
                        ? sub.data[`${slotKey}_submitted_at`]
                        : (submissionUrl ? sub?.submittedAt : undefined);
                      const tgUrl = slotTgUrl || defaultTgUrl;

                      return (
                        <div key={index} className="flex justify-between items-center py-1.5 border-b border-neutral-50 last:border-b-0 gap-2">
                          <div className="shrink-0">
                            <span className="font-bold text-neutral-700">{(t.slotNumberLabel || 'Slot') + ' #' + (index + 1)}: </span>
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${getPlatformBadgeClasses(slot.platform)}`}>
                              {slot.platform || ''}
                            </span>
                            <span className="ml-1 text-[10px] font-bold text-neutral-600">
                              {slot.format || ''}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 justify-end">
                            {submissionUrl ? (
                              <div className="flex items-center gap-1.5 flex-wrap justify-end">
                                {slotSubmittedAt && (
                                  <span
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-600 text-[10px] font-semibold border border-neutral-200/60"
                                    title={`${t.proofSubmittedDateLabel || 'Дата сдачи'}: ${formatProofDate(slotSubmittedAt)}`}
                                  >
                                    <Clock className="w-2.5 h-2.5 text-neutral-400 shrink-0" />
                                    <span>{formatProofDate(slotSubmittedAt)}</span>
                                  </span>
                                )}
                                <a
                                  href={submissionUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[10px] font-extrabold text-blue-600 hover:underline"
                                >
                                  <span>{t.publicationLinkLabel || 'Link'}</span>
                                  <ExternalLink className="w-3 h-3 text-blue-500" />
                                </a>
                                {slotTgUrl && (
                                  <a
                                    href={slotTgUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-600 font-bold text-[9px] border border-sky-150 transition cursor-pointer"
                                    title="Открыть сообщение отчета в Telegram"
                                  >
                                    <Send className="w-2.5 h-2.5 text-sky-500" />
                                    <span>Telegram</span>
                                  </a>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] text-neutral-400 italic font-medium">{t.notPublishedLabel || 'Not published'}</span>
                                <a
                                  href={tgUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-600 font-bold text-[9px] border border-sky-150 transition cursor-pointer"
                                  title="Перейти в Telegram"
                                >
                                  <Send className="w-2.5 h-2.5 text-sky-500" />
                                  <span>Telegram</span>
                                </a>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Modal Footer */}
          <div className="px-5 py-3 border-t border-neutral-100 bg-neutral-50/50 flex justify-between items-center">
            {/* Actions: Re-order, Edit & Delete */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const deal = selectedIntegrationForDetails;
                  setSelectedIntegrationForDetails(null);
                  handleReorderIntegration(deal);
                }}
                className="px-3 py-1.5 bg-black hover:bg-neutral-900 text-white font-bold text-[10px] uppercase tracking-wide rounded-lg transition flex items-center gap-1 cursor-pointer shadow-xs"
                title={lang === 'ru' ? 'Создать новую отдельную интеграцию для этого блогера' : lang === 'uz' ? 'Ushbu blogger uchun yangi alohida integratsiya yaratish' : 'Create a separate new integration for this blogger'}
              >
                <Plus className="w-3.5 h-3.5 text-white" />
                <span>{lang === 'ru' ? 'Докупить слоты' : lang === 'uz' ? 'Qayta xarid' : 'Buy more slots'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedIntegrationForDetails(null);
                  openEditIntegration(selectedIntegrationForDetails);
                }}
                className="px-3 py-1.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-bold text-[10px] uppercase tracking-wide rounded-lg transition flex items-center gap-1 cursor-pointer border border-neutral-200"
              >
                <Edit3 className="w-3.5 h-3.5 text-neutral-600" />
                <span>{lang === 'ru' ? 'Редактировать' : lang === 'uz' ? 'Tahrirlash' : 'Edit'}</span>
              </button>
              {(userRole === 'super_admin' || userRole === 'pr_manager') && (
                <button
                  type="button"
                  onClick={() => {
                    const name = selectedIntegrationForDetails.bloggerName || '';
                    const msg1 = lang === 'uz'
                      ? `«${name}» bitimini o‘chirishni xohlaysizmi?`
                      : lang === 'en'
                        ? `Are you sure you want to delete the deal for "${name}"?`
                        : `Вы действительно хотите удалить сделку блогера «${name}»?`;
                    if (!window.confirm(msg1)) return;

                    const msg2 = lang === 'uz'
                      ? `DIQQAT! Ushbu amal qaytarilmaydi.\n\n«${name}» kartochkasi tizimdan butunlay o‘chiriladi. Haqiqatan ham tasdiqlaysizmi?`
                      : lang === 'en'
                        ? `WARNING! This action cannot be undone.\n\nThe deal for "${name}" will be permanently removed. Are you completely sure?`
                        : `ВНИМАНИЕ! Это действие необратимо.\n\nКарточка блогера «${name}» будет безвозвратно удалена. Вы точно подтверждаете удаление?`;
                    if (!window.confirm(msg2)) return;

                    onDeleteIntegration(selectedIntegrationForDetails.id);
                    setSelectedIntegrationForDetails(null);
                  }}
                  className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 font-bold text-[10px] uppercase tracking-wide rounded-lg transition flex items-center gap-1 cursor-pointer border border-red-100"
                >
                  <Trash2 className="w-3.5 h-3.5 text-red-500" />
                  <span>{lang === 'ru' ? 'Удалить' : lang === 'uz' ? 'O‘chirish' : 'Delete'}</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSelectedIntegrationForDetails(null)}
              className="px-4 py-2 bg-neutral-200 hover:bg-neutral-300 text-neutral-800 font-bold text-xs rounded-lg transition cursor-pointer"
            >
              {lang === 'ru' ? 'Закрыть' : lang === 'uz' ? 'Yopish' : 'Close'}
            </button>
          </div>
        </div>
      </div>
    )}
  </div>
);
}
