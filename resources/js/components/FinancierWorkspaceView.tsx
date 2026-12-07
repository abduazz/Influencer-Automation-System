/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import {
  BloggerRequisites,
  Integration,
  OneTimePayment,
  OtherPaymentOrder,
  Project,
  Report,
} from '../data/mockData';
import { Language } from '../translations';
import { copyToClipboard } from '../utils/clipboard';
import { cleanAmount, formatPrice, parsePrice } from '../utils/format';
import { getPlatformBadgeClasses } from '../utils/platform';
import { normalizeSearchTokens, matchesSearchTokens } from '../utils/search';
import { compressReceiptImage } from '../utils/receipt';
import {
  AlertTriangle,
  CheckCircle2,
  Receipt,
  Copy,
  Check,
  Search,
  X,
  Upload,
  FilePlus,
  Building2,
  User,
  Calendar,
  FolderKanban,
  ArrowRight,
  XCircle,
  Loader2,
  Eye,
  Clock,
} from 'lucide-react';

interface FinancierWorkspaceViewProps {
  orders: OtherPaymentOrder[];
  oneTimePayments: OneTimePayment[];
  integrations: Integration[];
  projects: Project[];
  reports: Report[];
  bloggerRequisitesList: BloggerRequisites[];
  lang: Language;
  onPayOrder: (
    id: string,
    payload: {
      receipt?: string | null;
      date?: string;
      projectId?: string | null;
      comments?: string | null;
      createExpenseReport?: boolean;
      lang?: string;
    }
  ) => Promise<{ order: OtherPaymentOrder; report: Report | null }>;
  onUpdateOrder: (
    id: string,
    data: Partial<{
      comments: string | null;
      status: OtherPaymentOrder['status'];
      lang: string;
    }>
  ) => Promise<OtherPaymentOrder>;
  onCreateOrderFromOneTime: (data: {
    recipient: string;
    cardOrRequisites: string;
    purpose: string;
    amount: number;
    projectId?: string | null;
    oneTimePaymentId?: string | null;
    desiredDate?: string | null;
    priority?: 'normal' | 'urgent';
    comments?: string | null;
    lang?: string;
  }) => Promise<OtherPaymentOrder>;
  onMarkOneTimePaid: (id: string) => Promise<OneTimePayment>;
  onPayIntegration?: (
    id: string,
    payload: {
      receipt?: string | null;
      date?: string;
      comments?: string | null;
      lang?: string;
    }
  ) => Promise<{ integration: Integration; report: Report }>;
  onNavigateToBloggerReport?: (
    integration: Integration,
    paymentType: 'full' | 'remaining'
  ) => void;
}

export default function FinancierWorkspaceView({
  orders = [],
  oneTimePayments = [],
  integrations = [],
  projects = [],
  reports = [],
  bloggerRequisitesList = [],
  lang,
  onPayOrder,
  onUpdateOrder,
  onCreateOrderFromOneTime,
  onMarkOneTimePaid,
  onPayIntegration,
  onNavigateToBloggerReport,
}: FinancierWorkspaceViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Pay / Attach Receipt Modal state
  const [payingOrder, setPayingOrder] = useState<OtherPaymentOrder | null>(null);
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payProjectId, setPayProjectId] = useState('');
  const [payComment, setPayComment] = useState('');
  const [payReceipt, setPayReceipt] = useState<string | null>(null);
  const [createExpenseReport, setCreateExpenseReport] = useState(true);
  const [payError, setPayError] = useState<string | null>(null);
  const [isPaying, setIsPaying] = useState(false);

  // Reject Modal state
  const [rejectingOrder, setRejectingOrder] = useState<OtherPaymentOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isRejecting, setIsRejecting] = useState(false);

  // Quick amount modal for 3-field One-Time Payment
  const [convertingOtp, setConvertingOtp] = useState<OneTimePayment | null>(null);
  const [otpAmount, setOtpAmount] = useState<number | ''>('');
  const [otpProjectId, setOtpProjectId] = useState('');
  const [otpPriority, setOtpPriority] = useState<'normal' | 'urgent'>('normal');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [isConvertingOtp, setIsConvertingOtp] = useState(false);

  // Blogger Requisites details modal
  const [viewingRequisites, setViewingRequisites] = useState<{
    integration: Integration;
    requisites: BloggerRequisites;
  } | null>(null);

  // Pay Integration & Mandatory Receipt Modal state
  const [payingIntegration, setPayingIntegration] = useState<{
    integration: Integration;
    projectName: string;
    requisites: BloggerRequisites | null;
    amountDue: number;
    paymentType: 'full' | 'remaining';
    autoPurpose: string;
  } | null>(null);
  const [intPayDate, setIntPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [intPayComment, setIntPayComment] = useState('');
  const [intPayReceipt, setIntPayReceipt] = useState<string | null>(null);
  const [intPayError, setIntPayError] = useState<string | null>(null);
  const [isPayingInt, setIsPayingInt] = useState(false);

  const buildIntegrationAutoPurpose = (
    integration: Integration,
    projectName: string,
    paymentType: 'full' | 'remaining'
  ): string => {
    const kind = paymentType === 'remaining' ? 'Доплата остатка за интеграцию' : 'Оплата интеграции';
    const slotsCount = Number(integration.slotsCount) || 1;
    const parts = [
      integration.platform || null,
      slotsCount > 0 ? `${slotsCount} сл.` : null,
      projectName ? `проект «${projectName}»` : null,
    ].filter(Boolean);
    return `${kind}: ${integration.bloggerName}${parts.length > 0 ? ` (${parts.join(', ')})` : ''}`;
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPayingOrder(null);
        setRejectingOrder(null);
        setConvertingOtp(null);
        setViewingRequisites(null);
        setPayingIntegration(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleCopy = async (text: string, key: string) => {
    await copyToClipboard(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  // Requisites lookup map by integrationId
  const requisitesByIntegrationId = useMemo(() => {
    const map = new Map<string, BloggerRequisites>();
    (integrations || []).forEach((item) => {
      if (item?.requisites) {
        map.set(String(item.id), {
          ...item.requisites,
          integrationId: String(item.id),
          bloggerName: item.bloggerName,
        });
      }
    });
    (bloggerRequisitesList || []).forEach((req) => {
      if (req && req.integrationId) {
        const key = String(req.integrationId);
        map.set(key, map.has(key) ? { ...map.get(key)!, ...req } : req);
      }
    });
    return map;
  }, [integrations, bloggerRequisitesList]);

  // Project monthly spend map (for project limit warning)
  const currentMonthPrefix = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const projectMonthlySpendMap = useMemo(() => {
    const map = new Map<string, number>();
    (reports || []).forEach((r) => {
      if (!r || !r.projectId) return;
      if ((r.date || '').slice(0, 7) !== currentMonthPrefix) return;
      const pid = String(r.projectId);
      const amt = Number(r.paidAmount) || Number(r.totalAmount) || 0;
      map.set(pid, (map.get(pid) || 0) + amt);
    });
    return map;
  }, [reports, currentMonthPrefix]);

  const projectById = useMemo(() => {
    const map = new Map<string, Project>();
    (projects || []).forEach((p) => map.set(String(p.id), p));
    return map;
  }, [projects]);

  // Pending & Urgent Orders (urgent first, then newest)
  const pendingOrders = useMemo(() => {
    return (orders || [])
      .filter((o) => o.status === 'pending' || o.status === 'approved')
      .sort((a, b) => {
        const ua = a.priority === 'urgent' ? 0 : 1;
        const ub = b.priority === 'urgent' ? 0 : 1;
        if (ua !== ub) return ua - ub;
        return Number(b.id) - Number(a.id);
      });
  }, [orders]);

  const newOneTimePayments = useMemo(() => {
    return (oneTimePayments || []).filter((p) => p.status === 'new');
  }, [oneTimePayments]);

  // Bloggers ready for payment or with remaining unpaid balance
  const bloggerPayoutQueue = useMemo(() => {
    return (integrations || [])
      .filter((item) => {
        if (!item || item.status === 'completed') return false;
        const stage = String(item.kanbanStage || '').toLowerCase();
        if (['wishlist', 'negotiation', 'backlog', 'completed'].includes(stage)) return false;

        const total = cleanAmount(item.totalAmount || 0);
        const paid = cleanAmount(item.paidAmount || 0);
        const remaining = Math.max(0, total - paid);

        return stage === 'ready_for_payment' || (total > 0 && remaining > 0);
      })
      .map((item) => {
        const total = cleanAmount(item.totalAmount || 0);
        const paid = cleanAmount(item.paidAmount || 0);
        const remaining = Math.max(0, total - paid);
        const amountDue = remaining > 0 ? remaining : total;
        const paymentType: 'full' | 'remaining' = paid > 0 && remaining > 0 ? 'remaining' : 'full';
        const req = requisitesByIntegrationId.get(String(item.id)) || null;
        const proj = projectById.get(String(item.projectId));
        return {
          integration: item,
          projectName: proj?.name || '',
          requisites: req,
          total,
          paid,
          amountDue,
          paymentType,
        };
      })
      .sort((a, b) => {
        // Items with filled requisites first
        const ra = a.requisites ? 0 : 1;
        const rb = b.requisites ? 0 : 1;
        if (ra !== rb) return ra - rb;
        return b.amountDue - a.amountDue;
      });
  }, [integrations, requisitesByIntegrationId, projectById]);

  // Paid orders without an attached expense report / receipt
  const receiptsPendingOrders = useMemo(() => {
    return (orders || []).filter((o) => o.status === 'paid' && !o.reportId);
  }, [orders]);

  // Top KPIs
  const kpis = useMemo(() => {
    const pendingOrdersSum = pendingOrders.reduce((s, o) => s + (Number(o.amount) || 0), 0);
    const bloggersDueSum = bloggerPayoutQueue.reduce((s, b) => s + b.amountDue, 0);
    const urgentOrders = pendingOrders.filter((o) => o.priority === 'urgent');
    const urgentSum = urgentOrders.reduce((s, o) => s + (Number(o.amount) || 0), 0);

    const paidOrdersThisMonth = (orders || []).filter(
      (o) => o.status === 'paid' && ((o.paidAt || o.createdAt || '').slice(0, 7) === currentMonthPrefix)
    );
    const paidThisMonthSum = paidOrdersThisMonth.reduce((s, o) => s + (Number(o.amount) || 0), 0);

    return {
      totalQueueCount: pendingOrders.length + newOneTimePayments.length + bloggerPayoutQueue.length,
      totalQueueSum: pendingOrdersSum + bloggersDueSum,
      urgentCount: urgentOrders.length,
      urgentSum,
      paidMonthCount: paidOrdersThisMonth.length,
      paidMonthSum: paidThisMonthSum,
      receiptsPendingCount: receiptsPendingOrders.length,
    };
  }, [pendingOrders, newOneTimePayments, bloggerPayoutQueue, orders, currentMonthPrefix, receiptsPendingOrders]);

  // Filtered views based on search & project filter
  const searchTokens = useMemo(() => normalizeSearchTokens(searchQuery), [searchQuery]);

  const filteredPendingOrders = useMemo(() => {
    return pendingOrders.filter((order) => {
      if (projectFilter !== 'all' && String(order.projectId || '') !== String(projectFilter)) return false;
      if (searchTokens.length > 0) {
        const hay = [
          order.id,
          order.formattedId,
          `#${order.id}`,
          order.recipient,
          order.cardOrRequisites,
          order.purpose,
          order.projectName,
          order.createdBy,
          order.comments,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!matchesSearchTokens(hay, searchTokens)) return false;
      }
      return true;
    });
  }, [pendingOrders, projectFilter, searchTokens]);

  const filteredNewOneTime = useMemo(() => {
    return newOneTimePayments.filter((item) => {
      if (searchTokens.length === 0) return true;
      const hay = [item.id, item.formattedId, `#${item.id}`, item.recipient, item.cardOrRequisites, item.purpose]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return matchesSearchTokens(hay, searchTokens);
    });
  }, [newOneTimePayments, searchTokens]);

  const filteredBloggersQueue = useMemo(() => {
    return bloggerPayoutQueue.filter((row) => {
      if (projectFilter !== 'all' && String(row.integration.projectId || '') !== String(projectFilter)) return false;
      if (searchTokens.length > 0) {
        const hay = [
          row.integration.id,
          row.integration.bloggerName,
          row.integration.platform,
          row.projectName,
          row.requisites?.fullName,
          row.requisites?.cardNumberOrIban,
          row.requisites?.bankName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!matchesSearchTokens(hay, searchTokens)) return false;
      }
      return true;
    });
  }, [bloggerPayoutQueue, projectFilter, searchTokens]);

  const filteredReceiptsPending = useMemo(() => {
    return receiptsPendingOrders.filter((order) => {
      if (projectFilter !== 'all' && String(order.projectId || '') !== String(projectFilter)) return false;
      if (searchTokens.length > 0) {
        const hay = [
          order.id,
          order.formattedId,
          order.recipient,
          order.cardOrRequisites,
          order.purpose,
          order.projectName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!matchesSearchTokens(hay, searchTokens)) return false;
      }
      return true;
    });
  }, [receiptsPendingOrders, projectFilter, searchTokens]);

  const openIntegrationPayModal = (row: {
    integration: Integration;
    projectName: string;
    requisites: BloggerRequisites | null;
    amountDue: number;
    paymentType: 'full' | 'remaining';
  }) => {
    setPayingIntegration({
      ...row,
      autoPurpose: buildIntegrationAutoPurpose(row.integration, row.projectName, row.paymentType),
    });
    setIntPayDate(new Date().toISOString().slice(0, 10));
    setIntPayComment('');
    setIntPayReceipt(row.integration.pendingReceipt || null);
    setIntPayError(null);
  };

  const handleConfirmIntegrationPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingIntegration || !onPayIntegration) return;
    if (!intPayReceipt) {
      setIntPayError(
        lang === 'ru'
          ? 'Обязательно прикрепите фото чека, чтобы отметить интеграцию оплаченной.'
          : lang === 'uz'
            ? 'To‘lovni tasdiqlash uchun chek rasmini yuklash majburiy.'
            : 'Receipt photo is required to mark as paid.'
      );
      return;
    }
    try {
      setIsPayingInt(true);
      setIntPayError(null);
      await onPayIntegration(payingIntegration.integration.id, {
        receipt: intPayReceipt,
        date: intPayDate,
        comments: intPayComment.trim() || null,
        lang,
      });
      setPayingIntegration(null);
    } catch (err: any) {
      setIntPayError(err?.message || 'Ошибка при проведении оплаты');
    } finally {
      setIsPayingInt(false);
    }
  };

  const openPayModal = (order: OtherPaymentOrder) => {
    setPayingOrder(order);
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayProjectId(order.projectId || '');
    setPayComment(order.comments || '');
    setPayReceipt(order.receipt || null);
    setCreateExpenseReport(true);
    setPayError(null);
  };

  const handleConfirmPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingOrder) return;
    if (!payReceipt) {
      setPayError(
        lang === 'ru'
          ? 'Обязательно прикрепите фото чека, чтобы отметить заказ оплаченным.'
          : lang === 'uz'
            ? 'To‘lovni tasdiqlash uchun chek rasmini yuklash majburiy.'
            : 'Receipt photo is required to mark as paid.'
      );
      return;
    }
    try {
      setIsPaying(true);
      setPayError(null);
      await onPayOrder(payingOrder.id, {
        receipt: payReceipt,
        date: payDate,
        projectId: payProjectId || null,
        comments: payComment.trim() || null,
        createExpenseReport: payingOrder.status === 'paid' ? true : createExpenseReport,
        lang,
      });
      setPayingOrder(null);
    } catch (err: any) {
      setPayError(err?.message || 'Ошибка при проведении оплаты');
    } finally {
      setIsPaying(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingOrder) return;
    try {
      setIsRejecting(true);
      const nextComment = rejectReason.trim()
        ? (rejectingOrder.comments ? `${rejectingOrder.comments} | Отклонено: ${rejectReason.trim()}` : `Отклонено: ${rejectReason.trim()}`)
        : rejectingOrder.comments || null;
      await onUpdateOrder(rejectingOrder.id, {
        status: 'rejected',
        comments: nextComment,
        lang,
      });
      setRejectingOrder(null);
      setRejectReason('');
    } finally {
      setIsRejecting(false);
    }
  };

  const handleConvertOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertingOtp) return;
    if (otpAmount === '' || Number(otpAmount) <= 0) {
      setOtpError(lang === 'ru' ? 'Укажите сумму больше нуля.' : 'Noldan katta summa kiriting.');
      return;
    }
    try {
      setIsConvertingOtp(true);
      setOtpError(null);
      await onCreateOrderFromOneTime({
        recipient: convertingOtp.recipient,
        cardOrRequisites: convertingOtp.cardOrRequisites,
        purpose: convertingOtp.purpose,
        amount: Number(otpAmount),
        projectId: otpProjectId || null,
        oneTimePaymentId: convertingOtp.id,
        desiredDate: new Date().toISOString().slice(0, 10),
        priority: otpPriority,
        lang,
      });
      setConvertingOtp(null);
    } catch (err: any) {
      setOtpError(err?.message || 'Ошибка создания заказа');
    } finally {
      setIsConvertingOtp(false);
    }
  };

  return (
    <div className="space-y-2.5 w-full text-neutral-900 text-left">
      {/* Top KPI Cards (Compact) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div className="bg-white border border-neutral-200/90 rounded-lg px-3 py-2 shadow-2xs flex flex-col justify-between gap-1">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-bold text-neutral-500 truncate">
              {lang === 'ru' ? 'К оплате в очереди' : lang === 'uz' ? 'To‘lov navbatida' : 'Due in Queue'}
            </span>
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-neutral-100 text-neutral-800 text-[10px] font-black tabular-nums shrink-0">
              <Clock className="w-2.5 h-2.5 text-neutral-500" />
              {kpis.totalQueueCount}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-sm sm:text-base font-black text-black tabular-nums tracking-tight leading-none">
              {formatPrice(kpis.totalQueueSum) || '0'}{' '}
              <span className="text-[10px] font-bold text-neutral-400">UZS</span>
            </div>
            <span className="text-[9px] font-medium text-neutral-400 truncate">
              {pendingOrders.length + newOneTimePayments.length} + {bloggerPayoutQueue.length}
            </span>
          </div>
        </div>

        <div
          className={`rounded-lg px-3 py-2 shadow-2xs border flex flex-col justify-between gap-1 ${
            kpis.urgentCount > 0
              ? 'bg-rose-50/70 border-rose-200/90'
              : 'bg-white border-neutral-200/90'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className={`text-[10px] font-bold truncate ${kpis.urgentCount > 0 ? 'text-rose-700' : 'text-neutral-500'}`}>
              {lang === 'ru' ? 'Срочные заказы' : lang === 'uz' ? 'Shoshilinch' : 'Urgent Orders'}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-black tabular-nums shrink-0 ${
                kpis.urgentCount > 0 ? 'bg-rose-100 text-rose-800' : 'bg-neutral-100 text-neutral-600'
              }`}
            >
              <AlertTriangle className="w-2.5 h-2.5" />
              {kpis.urgentCount}
            </span>
          </div>
          <div className={`text-sm sm:text-base font-black tabular-nums tracking-tight leading-none ${kpis.urgentCount > 0 ? 'text-rose-950' : 'text-black'}`}>
            {formatPrice(kpis.urgentSum) || '0'}{' '}
            <span className={`text-[10px] font-bold ${kpis.urgentCount > 0 ? 'text-rose-500' : 'text-neutral-400'}`}>UZS</span>
          </div>
        </div>

        <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-lg px-3 py-2 shadow-2xs flex flex-col justify-between gap-1">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-bold text-emerald-800 truncate">
              {lang === 'ru' ? 'Оплачено за месяц' : lang === 'uz' ? 'Shu oyda to‘landi' : 'Paid This Month'}
            </span>
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-emerald-100/90 text-emerald-800 text-[10px] font-black tabular-nums shrink-0">
              <CheckCircle2 className="w-2.5 h-2.5" />
              {kpis.paidMonthCount}
            </span>
          </div>
          <div className="text-sm sm:text-base font-black text-emerald-950 tabular-nums tracking-tight leading-none">
            {formatPrice(kpis.paidMonthSum) || '0'}{' '}
            <span className="text-[10px] font-bold text-emerald-600">UZS</span>
          </div>
        </div>

        <div
          className={`rounded-lg px-3 py-2 shadow-2xs border flex flex-col justify-between gap-1 ${
            kpis.receiptsPendingCount > 0
              ? 'bg-amber-50/70 border-amber-200/90'
              : 'bg-white border-neutral-200/90'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className={`text-[10px] font-bold truncate ${kpis.receiptsPendingCount > 0 ? 'text-amber-800' : 'text-neutral-500'}`}>
              {lang === 'ru' ? 'Ожидают чека' : lang === 'uz' ? 'Chek kutilmoqda' : 'Awaiting Receipt'}
            </span>
            <Receipt className={`w-3.5 h-3.5 shrink-0 ${kpis.receiptsPendingCount > 0 ? 'text-amber-700' : 'text-neutral-400'}`} />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <div className={`text-sm sm:text-base font-black tabular-nums tracking-tight leading-none ${kpis.receiptsPendingCount > 0 ? 'text-amber-950' : 'text-black'}`}>
              {kpis.receiptsPendingCount}
            </div>
            <span className={`text-[9px] font-medium truncate ${kpis.receiptsPendingCount > 0 ? 'text-amber-700/80' : 'text-neutral-400'}`}>
              {kpis.receiptsPendingCount > 0
                ? (lang === 'ru' ? 'В списке ниже' : 'Quyida')
                : (lang === 'ru' ? 'Закрыто' : 'Yopilgan')}
            </span>
          </div>
        </div>
      </div>

      {/* Color Legend + Search Bar */}
      <div className="bg-white border border-neutral-200/90 rounded-lg p-2 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 px-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-neutral-700">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-amber-400/30 shrink-0" />
            <span>
              {lang === 'ru' ? 'Заказы и прочие платежи' : lang === 'uz' ? 'Buyurtma va boshqa to‘lovlar' : 'Payment Orders'}
            </span>
            <span className="text-[10px] px-1.5 py-0 rounded bg-amber-50 text-amber-800 border border-amber-200 font-extrabold tabular-nums">
              {filteredPendingOrders.length + filteredNewOneTime.length + filteredReceiptsPending.length}
            </span>
          </div>

          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-neutral-700">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 ring-2 ring-indigo-500/30 shrink-0" />
            <span>
              {lang === 'ru' ? 'Интеграции (Канбан)' : lang === 'uz' ? 'Integratsiyalar (Kanban)' : 'Integrations (Kanban)'}
            </span>
            <span className="text-[10px] px-1.5 py-0 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-extrabold tabular-nums">
              {filteredBloggersQueue.length}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative flex-1 sm:flex-initial sm:w-56">
            <Search className="w-3 h-3 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery) {
                  e.stopPropagation();
                  setSearchQuery('');
                }
              }}
              placeholder={lang === 'ru' ? 'Поиск получателя, карты...' : 'Qidiruv...'}
              className="w-full pl-7.5 pr-6 py-1 bg-neutral-50 focus:bg-white border border-neutral-200 focus:border-black rounded-md text-[11px] font-medium text-neutral-900 focus:outline-none transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-black cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-2.5 py-1 bg-neutral-50 border border-neutral-200 rounded-md text-[11px] font-bold text-neutral-800 focus:outline-none focus:border-black cursor-pointer"
          >
            <option value="all">{lang === 'ru' ? 'Все проекты' : lang === 'uz' ? 'Barcha loyihalar' : 'All Projects'}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* UNIFIED QUEUE: ALL PAYMENT TYPES WITH TWO-COLOR BORDERS */}
      <div className="space-y-2">
        {/* 1. Payment Orders (Amber border) */}
        {filteredPendingOrders.map((order) => {
          const proj = order.projectId ? projectById.get(String(order.projectId)) : undefined;
          const projMonthSpent = order.projectId ? (projectMonthlySpendMap.get(String(order.projectId)) || 0) : 0;
          const wouldExceedLimit =
            proj &&
            proj.monthlyLimit !== null &&
            proj.monthlyLimit !== undefined &&
            proj.monthlyLimit > 0 &&
            projMonthSpent + Number(order.amount || 0) > proj.monthlyLimit;

          return (
            <div
              key={`order-${order.id}`}
              className="bg-white border-2 border-amber-400/80 hover:border-amber-500 rounded-lg p-3 shadow-2xs space-y-2 transition"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] font-black px-1.5 py-0.2 rounded bg-amber-50 text-amber-900 border border-amber-200">
                      {order.formattedId || `#OP-${order.id}`}
                    </span>
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-100/80 text-amber-900">
                      {lang === 'ru' ? 'Заказ платежа' : lang === 'uz' ? 'To‘lov buyurtmasi' : 'Order'}
                    </span>
                    {order.priority === 'urgent' && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-black uppercase bg-rose-600 text-white">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        {lang === 'ru' ? 'Срочно' : lang === 'uz' ? 'Shoshilinch' : 'Urgent'}
                      </span>
                    )}
                    {order.projectName && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-bold bg-neutral-100 text-neutral-700 border border-neutral-200">
                        <FolderKanban className="w-2.5 h-2.5" />
                        {order.projectName}
                      </span>
                    )}
                    {wouldExceedLimit && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                        <AlertTriangle className="w-2.5 h-2.5 text-rose-600" />
                        {lang === 'ru' ? 'Превышает лимит' : 'Limitdan oshadi'}
                      </span>
                    )}
                    {order.desiredDate && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-neutral-400 font-medium">
                        <Calendar className="w-2.5 h-2.5" />
                        {order.desiredDate}
                      </span>
                    )}
                    {(order.receipt || order.hasReceipt) && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <Receipt className="w-2.5 h-2.5" />
                        {lang === 'ru' ? 'Чек прикреплён' : lang === 'uz' ? 'Chek biriktirilgan' : 'Receipt Attached'}
                      </span>
                    )}
                  </div>

                  <div className="text-[13px] font-black text-black leading-snug pt-0.5">{order.recipient}</div>
                  <p className="text-[11px] text-neutral-600 font-medium leading-snug whitespace-pre-wrap">{order.purpose}</p>
                  {order.comments && <p className="text-[10px] text-neutral-400 italic">{order.comments}</p>}
                </div>

                <div className="flex sm:flex-col sm:items-end items-center justify-between gap-0.5 shrink-0">
                  <div className="text-sm sm:text-base font-black text-black tabular-nums">
                    {formatPrice(order.amount)} <span className="text-[10px] font-bold text-neutral-400">UZS</span>
                  </div>
                  {order.createdBy && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-neutral-400 font-medium">
                      <User className="w-2.5 h-2.5" />
                      {order.createdBy}
                    </span>
                  )}
                </div>
              </div>

              {/* Card Copy + Quick Actions Row */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-1.5 pt-1.5 border-t border-neutral-100">
                <div className="flex items-center justify-between gap-2 bg-neutral-50 border border-neutral-200/80 rounded-md px-2.5 py-1 flex-1 min-w-0">
                  <span className="font-mono text-[11px] font-bold text-neutral-900 whitespace-pre-wrap break-all select-all min-w-0">
                    {order.cardOrRequisites}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(order.cardOrRequisites, `fin-order-${order.id}`)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border transition shrink-0 cursor-pointer ${
                      copiedKey === `fin-order-${order.id}`
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-white hover:bg-neutral-100 border-neutral-200 text-neutral-800'
                    }`}
                  >
                    {copiedKey === `fin-order-${order.id}` ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                    <span>{copiedKey === `fin-order-${order.id}` ? (lang === 'ru' ? 'Скопировано' : 'Nusxalandi') : (lang === 'ru' ? 'Копировать' : 'Nusxalash')}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openPayModal(order)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition cursor-pointer"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    <span>{lang === 'ru' ? 'Оплатить / прикрепить чек' : lang === 'uz' ? 'To‘lash / chek biriktirish' : 'Pay & Attach Receipt'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRejectingOrder(order);
                      setRejectReason('');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold transition cursor-pointer"
                  >
                    <XCircle className="w-3 h-3" />
                    <span>{lang === 'ru' ? 'Отклонить' : lang === 'uz' ? 'Rad etish' : 'Reject'}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {/* 2. Kanban Integrations (Indigo border) */}
        {filteredBloggersQueue.map(({ integration, projectName, requisites, total, paid, amountDue, paymentType }) => {
          const reqUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://tezi.uz'}/?view=requisites&token=${integration.bloggerCabinetToken || integration.id}`;

          return (
            <div
              key={`blogger-${integration.id}`}
              className="bg-white border-2 border-indigo-400/80 hover:border-indigo-500 rounded-lg p-3 shadow-2xs space-y-2 transition"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] font-black px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-900 border border-indigo-200">
                      #INT-{integration.id}
                    </span>
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-indigo-100/80 text-indigo-900">
                      {lang === 'ru' ? 'Интеграция • Канбан' : lang === 'uz' ? 'Integratsiya • Kanban' : 'Integration • Kanban'}
                    </span>
                    <span className={`px-1.5 py-0.2 rounded text-[10px] font-black uppercase ${getPlatformBadgeClasses(integration.platform)}`}>
                      {integration.platform}
                    </span>
                    {projectName && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-bold bg-neutral-100 text-neutral-700 border border-neutral-200">
                        <FolderKanban className="w-2.5 h-2.5" />
                        {projectName}
                      </span>
                    )}
                    {paymentType === 'remaining' && (
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200">
                        {lang === 'ru' ? 'Доплата остатка' : 'Qoldiq to‘lov'}
                      </span>
                    )}
                    {integration.pendingReceipt && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <Receipt className="w-2.5 h-2.5" />
                        {lang === 'ru' ? 'Чек прикреплён' : 'Chek biriktirilgan'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-baseline gap-2 pt-0.5">
                    <span className="text-[13px] font-black text-black">{integration.bloggerName}</span>
                    <span className="text-[11px] text-neutral-500 font-medium">
                      {lang === 'ru' ? 'Слотов:' : 'Slotlar:'} <strong className="text-black">{integration.slotsCount}</strong>
                      {' • '}
                      {lang === 'ru' ? 'Бюджет:' : 'Byudjet:'} <strong className="text-black">{formatPrice(total)} UZS</strong>
                      {paid > 0 && (
                        <>
                          {' • '}
                          {lang === 'ru' ? 'Оплачено:' : 'To‘langan:'} <strong className="text-emerald-700">{formatPrice(paid)} UZS</strong>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="text-[11px] text-neutral-600 font-medium leading-snug">
                    <span className="text-neutral-400 font-bold">{lang === 'ru' ? 'Цель:' : 'Maqsad:'}</span>{' '}
                    {buildIntegrationAutoPurpose(integration, projectName, paymentType)}
                  </div>
                </div>

                <div className="flex sm:flex-col sm:items-end items-center justify-between gap-0.5 shrink-0">
                  <span className="text-[9px] font-bold uppercase tracking-wider text-neutral-400">
                    {lang === 'ru' ? 'К выплате' : lang === 'uz' ? 'To‘lanadigan summa' : 'Amount Due'}
                  </span>
                  <div className="text-sm sm:text-base font-black text-indigo-700 tabular-nums">
                    {formatPrice(amountDue)} <span className="text-[10px] font-bold">UZS</span>
                  </div>
                </div>
              </div>

              {/* Requisites + Action Bar */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-1.5 pt-1.5 border-t border-neutral-100">
                {requisites ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-indigo-50/40 border border-indigo-200/80 rounded-md px-2.5 py-1 flex-1 min-w-0">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="font-black text-indigo-950">{requisites.fullName}</span>
                        <span className="px-1 py-0 rounded bg-white border border-indigo-200 text-[9px] font-bold text-indigo-800">
                          {requisites.taxStatus === 'contract'
                            ? (lang === 'ru' ? '📄 Договор' : '📄 Shartnoma')
                            : (lang === 'ru' ? '💳 Карта' : '💳 Karta')}
                        </span>
                        {requisites.bankName && (
                          <span className="inline-flex items-center gap-1 text-neutral-600 font-medium">
                            <Building2 className="w-2.5 h-2.5" />
                            {requisites.bankName}
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] font-bold text-neutral-900 break-all select-all">
                        {requisites.cardNumberOrIban}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopy((requisites.cardNumberOrIban || '').replace(/\s+/g, ''), `fin-req-${integration.id}`)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border transition cursor-pointer ${
                          copiedKey === `fin-req-${integration.id}`
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white hover:bg-neutral-100 border-neutral-200 text-neutral-800'
                        }`}
                      >
                        {copiedKey === `fin-req-${integration.id}` ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                        <span>{copiedKey === `fin-req-${integration.id}` ? (lang === 'ru' ? 'Скопировано' : 'Nusxalandi') : (lang === 'ru' ? 'Карта' : 'Karta')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setViewingRequisites({ integration, requisites })}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white hover:bg-neutral-100 border border-neutral-200 text-[10px] font-bold text-neutral-800 transition cursor-pointer"
                      >
                        <Eye className="w-2.5 h-2.5" />
                        <span>{lang === 'ru' ? 'Реквизиты' : 'Rekvizitlar'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 bg-amber-50/60 border border-amber-200/80 rounded-md px-2.5 py-1 flex-1 min-w-0">
                    <span className="text-[11px] font-bold text-amber-800 truncate">
                      {lang === 'ru' ? 'Реквизиты ещё не заполнены' : lang === 'uz' ? 'Rekvizitlar kiritilmagan' : 'Requisites not submitted'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(reqUrl, `fin-req-link-${integration.id}`)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border transition shrink-0 cursor-pointer ${
                        copiedKey === `fin-req-link-${integration.id}`
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white hover:bg-amber-100 border-amber-300 text-amber-900'
                      }`}
                    >
                      {copiedKey === `fin-req-link-${integration.id}` ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                      <span>{copiedKey === `fin-req-link-${integration.id}` ? (lang === 'ru' ? 'Скопировано' : 'Nusxalandi') : (lang === 'ru' ? 'Ссылка' : 'Havola')}</span>
                    </button>
                  </div>
                )}

                {(onPayIntegration || onNavigateToBloggerReport) && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onPayIntegration && amountDue > 0 && (
                      <button
                        type="button"
                        onClick={() => openIntegrationPayModal({ integration, projectName, requisites, amountDue, paymentType })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition cursor-pointer"
                      >
                        <Receipt className="w-3 h-3" />
                        <span>{lang === 'ru' ? 'Оплатить / прикрепить чек' : lang === 'uz' ? 'To‘lash / chek biriktirish' : 'Pay & Attach Receipt'}</span>
                      </button>
                    )}
                    {onNavigateToBloggerReport && (
                      <button
                        type="button"
                        onClick={() => onNavigateToBloggerReport(integration, paymentType)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                          onPayIntegration && amountDue > 0
                            ? 'bg-neutral-100 hover:bg-neutral-200 text-neutral-800'
                            : 'bg-black hover:bg-neutral-900 text-white'
                        }`}
                      >
                        <FilePlus className="w-3 h-3" />
                        <span>
                          {onPayIntegration && amountDue > 0
                            ? (lang === 'ru' ? 'Форма отчёта' : 'Hisobot shakli')
                            : paymentType === 'remaining'
                              ? (lang === 'ru' ? 'Доплатить и прикрепить чек' : 'Qoldiqni to‘lash va chek biriktirish')
                              : (lang === 'ru' ? 'Оплатить и создать отчёт' : 'To‘lash va hisobot yaratish')}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* 3. One-Time 3-Field Requests (Amber border) */}
        {filteredNewOneTime.map((item) => (
          <div
            key={`otp-${item.id}`}
            className="bg-white border-2 border-amber-400/80 hover:border-amber-500 rounded-lg p-3 shadow-2xs space-y-2 transition"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-black px-1.5 py-0.2 rounded bg-amber-50 text-amber-900 border border-amber-200">
                    {item.formattedId || `#OTP-${item.id}`}
                  </span>
                  <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-100/80 text-amber-900">
                    {lang === 'ru' ? 'Одноразовый (3 поля)' : 'Bir martalik'}
                  </span>
                </div>
                <div className="text-[13px] font-black text-black leading-snug">{item.recipient}</div>
                <p className="text-[11px] text-neutral-600 font-medium leading-snug whitespace-pre-wrap">{item.purpose}</p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setConvertingOtp(item);
                    setOtpAmount('');
                    setOtpProjectId('');
                    setOtpPriority('normal');
                    setOtpError(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-black hover:bg-neutral-900 text-white text-[11px] font-bold transition cursor-pointer"
                >
                  <span>{lang === 'ru' ? 'Указать сумму / в заказ' : 'Summa kiritish'}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onMarkOneTimePaid(item.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition cursor-pointer"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>{lang === 'ru' ? 'Оплачено' : 'To‘landi'}</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 bg-neutral-50 border border-neutral-200/80 rounded-md px-2.5 py-1">
              <span className="font-mono text-[11px] font-bold text-neutral-900 whitespace-pre-wrap break-all select-all min-w-0">
                {item.cardOrRequisites}
              </span>
              <button
                type="button"
                onClick={() => handleCopy(item.cardOrRequisites, `fin-otp-${item.id}`)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border transition shrink-0 cursor-pointer ${
                  copiedKey === `fin-otp-${item.id}`
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white hover:bg-neutral-100 border-neutral-200 text-neutral-800'
                }`}
              >
                {copiedKey === `fin-otp-${item.id}` ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                <span>{copiedKey === `fin-otp-${item.id}` ? (lang === 'ru' ? 'Скопировано' : 'Nusxalandi') : (lang === 'ru' ? 'Копировать' : 'Nusxalash')}</span>
              </button>
            </div>
          </div>
        ))}

        {/* 4. Legacy Paid Orders Without Receipt (Amber border, shown only if any exist) */}
        {filteredReceiptsPending.map((order) => (
          <div
            key={`rcpt-${order.id}`}
            className="bg-white border-2 border-amber-400/80 hover:border-amber-500 rounded-lg p-3 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition"
          >
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] font-black px-1.5 py-0.2 rounded bg-amber-50 text-amber-900 border border-amber-200">
                  {order.formattedId || `#OP-${order.id}`}
                </span>
                <span className="px-1.5 py-0.2 rounded text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {lang === 'ru' ? 'Оплачено (без чека)' : 'To‘langan (cheksiz)'}
                </span>
                {order.projectName && (
                  <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-neutral-100 text-neutral-700 border border-neutral-200">
                    {order.projectName}
                  </span>
                )}
              </div>
              <div className="text-[13px] font-black text-black leading-snug">{order.recipient}</div>
              <p className="text-[11px] text-neutral-600 leading-snug">{order.purpose}</p>
              <div className="text-xs font-black text-black tabular-nums">
                {formatPrice(order.amount)} UZS
                {order.paidBy && (
                  <span className="text-[10px] font-medium text-neutral-500 ml-2">
                    • {lang === 'ru' ? 'Оплатил:' : 'To‘ladi:'} {order.paidBy}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => openPayModal(order)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-black hover:bg-neutral-900 text-white text-[11px] font-bold transition shrink-0 cursor-pointer"
            >
              <Receipt className="w-3 h-3" />
              <span>{lang === 'ru' ? 'Прикрепить чек и провести' : lang === 'uz' ? 'Chek biriktirish' : 'Attach Receipt'}</span>
            </button>
          </div>
        ))}

        {filteredPendingOrders.length === 0 &&
          filteredBloggersQueue.length === 0 &&
          filteredNewOneTime.length === 0 &&
          filteredReceiptsPending.length === 0 && (
            <div className="bg-white border border-dashed border-neutral-200 rounded-lg p-6 text-center space-y-1">
              <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto" />
              <p className="text-xs font-bold text-neutral-700">
                {lang === 'ru' ? 'Очередь выплат пуста' : lang === 'uz' ? 'To‘lov navbati bo‘sh' : 'No pending payments'}
              </p>
            </div>
          )}
      </div>

      {/* MODAL: PAY & ATTACH RECEIPT */}
      {payingOrder && (
        <div
          onClick={() => setPayingOrder(null)}
          className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-neutral-200 w-full max-w-md my-auto overflow-hidden text-left"
          >
            <div className="px-6 py-4 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/50">
              <div>
                <h3 className="font-black text-sm text-black">
                  {payingOrder.status === 'paid'
                    ? (lang === 'ru' ? `Прикрепить чек к #OP-${payingOrder.id}` : `Chek biriktirish #OP-${payingOrder.id}`)
                    : (lang === 'ru' ? `Оплата заказа #OP-${payingOrder.id}` : `To‘lov #OP-${payingOrder.id}`)}
                </h3>
                <p className="text-[11px] text-neutral-500">
                  {payingOrder.recipient} • {formatPrice(payingOrder.amount)} UZS
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingOrder(null)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-black hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmPay} className="p-6 space-y-4">
              {payError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {payError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                    {lang === 'ru' ? 'Дата оплаты' : 'To‘lov sanasi'}
                  </label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                    {lang === 'ru' ? 'Проект' : 'Loyiha'}
                  </label>
                  <select
                    value={payProjectId}
                    onChange={(e) => setPayProjectId(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                  >
                    <option value="">{lang === 'ru' ? 'Без проекта' : 'Loyihasiz'}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Фото чека (обязательно) *' : lang === 'uz' ? 'Chek rasmi (majburiy) *' : 'Receipt photo (required) *'}
                </label>
                {payReceipt ? (
                  <div className="relative rounded-xl overflow-hidden border border-emerald-300 bg-emerald-50/40 p-2 flex items-center justify-between gap-2">
                    <img src={payReceipt} alt="Receipt" className="h-16 w-16 object-cover rounded-lg border border-neutral-200" />
                    <span className="text-xs font-bold text-emerald-700 flex-1">
                      {lang === 'ru' ? 'Фото чека прикреплено' : lang === 'uz' ? 'Chek rasmi yuklandi' : 'Receipt photo attached'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPayReceipt(null)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="flex items-center justify-center gap-2 p-3 border border-dashed border-amber-400 hover:border-black rounded-xl bg-amber-50/40 hover:bg-neutral-50 cursor-pointer text-xs font-bold text-neutral-700 transition">
                      <Upload className="w-4 h-4 text-amber-700" />
                      <span>{lang === 'ru' ? 'Загрузить фото чека' : lang === 'uz' ? 'Chek rasmini yuklash' : 'Upload receipt photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const dataUri = await compressReceiptImage(file);
                            setPayReceipt(dataUri);
                            setPayError(null);
                          } catch (err: any) {
                            setPayError(err?.message || 'Ошибка загрузки чека');
                          }
                        }}
                      />
                    </label>
                    <p className="text-[11px] font-medium text-amber-700">
                      {lang === 'ru'
                        ? 'Без фото чека кнопка «Оплачено» недоступна.'
                        : lang === 'uz'
                          ? 'Chek rasmisiz «To‘landi» tugmasini bosib bo‘lmaydi.'
                          : 'Receipt photo is required to enable Paid.'}
                    </p>
                  </div>
                )}
              </div>

              {payingOrder.status !== 'paid' && (
                <label className="flex items-center gap-2 text-xs font-bold text-neutral-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={createExpenseReport}
                    onChange={(e) => setCreateExpenseReport(e.target.checked)}
                    className="rounded border-neutral-300"
                  />
                  <span>
                    {lang === 'ru'
                      ? 'Сразу провести в «Прочие расходы» и отправить отчёт'
                      : 'Darhol «Boshqa xarajatlar» ga kiritish'}
                  </span>
                </label>
              )}

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Комментарий (необязательно)' : 'Izoh'}
                </label>
                <input
                  type="text"
                  value={payComment}
                  onChange={(e) => setPayComment(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPayingOrder(null)}
                  className="flex-1 py-2.5 border border-neutral-200 hover:bg-neutral-100 rounded-xl text-xs font-bold text-neutral-700 cursor-pointer"
                >
                  {lang === 'ru' ? 'Отмена' : 'Bekor qilish'}
                </button>
                <button
                  type="submit"
                  disabled={isPaying || !payReceipt}
                  title={!payReceipt ? (lang === 'ru' ? 'Сначала прикрепите фото чека' : 'Avval chek rasmini yuklang') : undefined}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-600/40 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  {isPaying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{lang === 'ru' ? 'Оплачено' : lang === 'uz' ? 'To‘landi' : 'Paid'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: REJECT ORDER */}
      {rejectingOrder && (
        <div
          onClick={() => setRejectingOrder(null)}
          className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-neutral-200 w-full max-w-md overflow-hidden text-left"
          >
            <div className="px-6 py-4 border-b border-neutral-100 flex items-center justify-between">
              <h3 className="font-black text-sm text-black">
                {lang === 'ru' ? `Отклонить заказ #OP-${rejectingOrder.id}` : `Rad etish #OP-${rejectingOrder.id}`}
              </h3>
              <button
                type="button"
                onClick={() => setRejectingOrder(null)}
                className="p-1 rounded-lg text-neutral-400 hover:text-black cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmReject} className="p-6 space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Причина отклонения (придёт инициатору в бота)' : 'Rad etish sababi'}
                </label>
                <textarea
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder={lang === 'ru' ? 'Например: неверный номер карты...' : 'Sabab...'}
                  className="w-full px-3.5 py-2 bg-neutral-50 border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRejectingOrder(null)}
                  className="flex-1 py-2.5 border border-neutral-200 rounded-xl text-xs font-bold text-neutral-700 cursor-pointer"
                >
                  {lang === 'ru' ? 'Отмена' : 'Bekor qilish'}
                </button>
                <button
                  type="submit"
                  disabled={isRejecting}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isRejecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{lang === 'ru' ? 'Отклонить' : 'Rad etish'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONVERT ONE-TIME PAYMENT TO ORDER */}
      {convertingOtp && (
        <div
          onClick={() => setConvertingOtp(null)}
          className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-neutral-200 w-full max-w-md overflow-hidden text-left"
          >
            <div className="px-6 py-4 border-b border-neutral-100 flex items-center justify-between">
              <div>
                <h3 className="font-black text-sm text-black">
                  {lang === 'ru' ? `Оформить #OTP-${convertingOtp.id} в заказ` : `Buyurtmaga o‘tkazish`}
                </h3>
                <p className="text-[11px] text-neutral-500">{convertingOtp.recipient}</p>
              </div>
              <button
                type="button"
                onClick={() => setConvertingOtp(null)}
                className="p-1 rounded-lg text-neutral-400 hover:text-black cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConvertOtpSubmit} className="p-6 space-y-3.5">
              {otpError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {otpError}
                </div>
              )}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Сумма (UZS)' : 'Summa (UZS)'} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatPrice(otpAmount)}
                  onChange={(e) => setOtpAmount(parsePrice(e.target.value))}
                  placeholder="0"
                  className="w-full px-3.5 py-2 bg-neutral-50 border border-neutral-200 focus:border-black rounded-xl text-xs font-bold focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Проект (необязательно)' : 'Loyiha'}
                </label>
                <select
                  value={otpProjectId}
                  onChange={(e) => setOtpProjectId(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                >
                  <option value="">{lang === 'ru' ? 'Без проекта' : 'Loyihasiz'}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setOtpPriority('normal')}
                  className={`py-2 rounded-xl border text-xs font-bold cursor-pointer ${otpPriority === 'normal' ? 'bg-black border-black text-white' : 'bg-neutral-50 border-neutral-200 text-neutral-600'}`}
                >
                  {lang === 'ru' ? 'Обычный' : 'Oddiy'}
                </button>
                <button
                  type="button"
                  onClick={() => setOtpPriority('urgent')}
                  className={`py-2 rounded-xl border text-xs font-bold cursor-pointer ${otpPriority === 'urgent' ? 'bg-rose-600 border-rose-600 text-white' : 'bg-neutral-50 border-neutral-200 text-neutral-600'}`}
                >
                  {lang === 'ru' ? 'Срочный' : 'Shoshilinch'}
                </button>
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConvertingOtp(null)}
                  className="flex-1 py-2.5 border border-neutral-200 rounded-xl text-xs font-bold text-neutral-700 cursor-pointer"
                >
                  {lang === 'ru' ? 'Отмена' : 'Bekor qilish'}
                </button>
                <button
                  type="submit"
                  disabled={isConvertingOtp}
                  className="flex-1 py-2.5 bg-black hover:bg-neutral-900 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isConvertingOtp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{lang === 'ru' ? 'Создать заказ' : 'Buyurtma yaratish'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: VIEW BLOGGER REQUISITES */}
      {viewingRequisites && (
        <div
          onClick={() => setViewingRequisites(null)}
          className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-neutral-200 w-full max-w-lg my-auto max-h-[88vh] flex flex-col overflow-hidden text-left"
          >
            <div className="px-6 py-4 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/50">
              <div>
                <h3 className="font-black text-sm text-black">{viewingRequisites.integration.bloggerName}</h3>
                <p className="text-[11px] text-neutral-500">{viewingRequisites.requisites.fullName}</p>
              </div>
              <button
                type="button"
                onClick={() => setViewingRequisites(null)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-black cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 text-xs">
              <div className="bg-neutral-50 rounded-xl p-3.5 border border-neutral-200/80 space-y-2">
                <div>
                  <span className="text-[10px] font-bold uppercase text-neutral-400 block">Карта / Счёт</span>
                  <span className="font-mono font-bold text-black select-all">{viewingRequisites.requisites.cardNumberOrIban}</span>
                </div>
                {viewingRequisites.requisites.bankName && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-neutral-400 block">Банк</span>
                    <span className="font-bold text-neutral-800">{viewingRequisites.requisites.bankName}</span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {viewingRequisites.requisites.mfo && (
                    <div>
                      <span className="text-[10px] font-bold uppercase text-neutral-400 block">МФО</span>
                      <span className="font-mono font-bold">{viewingRequisites.requisites.mfo}</span>
                    </div>
                  )}
                  {viewingRequisites.requisites.bankInn && (
                    <div>
                      <span className="text-[10px] font-bold uppercase text-neutral-400 block">ИНН банка</span>
                      <span className="font-mono font-bold">{viewingRequisites.requisites.bankInn}</span>
                    </div>
                  )}
                </div>
                {viewingRequisites.requisites.transitAccount && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-neutral-400 block">Транзитный счёт</span>
                    <span className="font-mono font-bold select-all">{viewingRequisites.requisites.transitAccount}</span>
                  </div>
                )}
                {viewingRequisites.requisites.pinflOrTin && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-neutral-400 block">ПИНФЛ / ИНН</span>
                    <span className="font-mono font-bold select-all">{viewingRequisites.requisites.pinflOrTin}</span>
                  </div>
                )}
                {viewingRequisites.requisites.passportSeriesNumber && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-neutral-400 block">Паспорт</span>
                    <span className="font-mono font-bold select-all">{viewingRequisites.requisites.passportSeriesNumber}</span>
                  </div>
                )}
                {viewingRequisites.requisites.phone && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-neutral-400 block">Телефон</span>
                    <span className="font-bold">{viewingRequisites.requisites.phone}</span>
                  </div>
                )}
              </div>

              {(viewingRequisites.requisites.passportFrontScan || viewingRequisites.requisites.passportBackScan) && (
                <div className="grid grid-cols-2 gap-2">
                  {viewingRequisites.requisites.passportFrontScan && (
                    <img
                      src={viewingRequisites.requisites.passportFrontScan}
                      alt="Passport front"
                      className="rounded-xl border border-neutral-200 max-h-40 object-cover w-full"
                    />
                  )}
                  {viewingRequisites.requisites.passportBackScan && (
                    <img
                      src={viewingRequisites.requisites.passportBackScan}
                      alt="Passport back"
                      className="rounded-xl border border-neutral-200 max-h-40 object-cover w-full"
                    />
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-neutral-100 bg-neutral-50 flex justify-end">
              <button
                type="button"
                onClick={() => setViewingRequisites(null)}
                className="px-4 py-2 bg-black text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                {lang === 'ru' ? 'Закрыть' : 'Yopish'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PAY INTEGRATION WITH MANDATORY RECEIPT */}
      {payingIntegration && (
        <div
          onClick={() => setPayingIntegration(null)}
          className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-neutral-200 w-full max-w-md my-auto overflow-hidden text-left"
          >
            <div className="px-6 py-4 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/50">
              <div>
                <h3 className="font-black text-sm text-black">
                  {lang === 'ru'
                    ? `Оплата интеграции #INT-${payingIntegration.integration.id}`
                    : `Integratsiya to‘lovi #INT-${payingIntegration.integration.id}`}
                </h3>
                <p className="text-[11px] text-neutral-500">
                  {payingIntegration.integration.bloggerName} • {formatPrice(payingIntegration.amountDue)} {payingIntegration.integration.currency || 'UZS'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingIntegration(null)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-black hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmIntegrationPay} className="p-6 space-y-4">
              {intPayError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {intPayError}
                </div>
              )}

              <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200/80 space-y-1.5 text-xs">
                <div>
                  <span className="text-neutral-400 font-bold">{lang === 'ru' ? 'Кому / карта:' : 'Kimga / karta:'}</span>{' '}
                  <span className="font-bold text-black">
                    {payingIntegration.requisites?.recipientName || payingIntegration.requisites?.fullName || payingIntegration.integration.bloggerName}
                  </span>
                  {payingIntegration.requisites?.cardNumberOrIban && (
                    <div className="font-mono text-[11px] font-bold text-neutral-800 mt-0.5 select-all break-all">
                      {payingIntegration.requisites.cardNumberOrIban}
                    </div>
                  )}
                </div>
                <div>
                  <span className="text-neutral-400 font-bold">{lang === 'ru' ? 'Цель (авто):' : 'Maqsad:'}</span>{' '}
                  <span className="text-neutral-800 font-medium">{payingIntegration.autoPurpose}</span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Дата оплаты' : 'To‘lov sanasi'}
                </label>
                <input
                  type="date"
                  value={intPayDate}
                  onChange={(e) => setIntPayDate(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Фото чека (обязательно) *' : lang === 'uz' ? 'Chek rasmi (majburiy) *' : 'Receipt photo (required) *'}
                </label>
                {intPayReceipt ? (
                  <div className="relative rounded-xl overflow-hidden border border-emerald-300 bg-emerald-50/40 p-2 flex items-center justify-between gap-2">
                    <img src={intPayReceipt} alt="Receipt" className="h-16 w-16 object-cover rounded-lg border border-neutral-200" />
                    <span className="text-xs font-bold text-emerald-700 flex-1">
                      {lang === 'ru' ? 'Фото чека прикреплено' : lang === 'uz' ? 'Chek rasmi yuklandi' : 'Receipt photo attached'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIntPayReceipt(null)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="flex items-center justify-center gap-2 p-3 border border-dashed border-amber-400 hover:border-black rounded-xl bg-amber-50/40 hover:bg-neutral-50 cursor-pointer text-xs font-bold text-neutral-700 transition">
                      <Upload className="w-4 h-4 text-amber-700" />
                      <span>{lang === 'ru' ? 'Загрузить фото чека' : lang === 'uz' ? 'Chek rasmini yuklash' : 'Upload receipt photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const dataUri = await compressReceiptImage(file);
                            setIntPayReceipt(dataUri);
                            setIntPayError(null);
                          } catch (err: any) {
                            setIntPayError(err?.message || 'Ошибка загрузки чека');
                          }
                        }}
                      />
                    </label>
                    <p className="text-[11px] font-medium text-amber-700">
                      {lang === 'ru'
                        ? 'Без фото чека кнопка «Оплачено» недоступна.'
                        : lang === 'uz'
                          ? 'Chek rasmisiz «To‘landi» tugmasini bosib bo‘lmaydi.'
                          : 'Receipt photo is required to enable Paid.'}
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Комментарий (необязательно)' : 'Izoh'}
                </label>
                <input
                  type="text"
                  value={intPayComment}
                  onChange={(e) => setIntPayComment(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPayingIntegration(null)}
                  className="flex-1 py-2.5 border border-neutral-200 hover:bg-neutral-100 rounded-xl text-xs font-bold text-neutral-700 cursor-pointer"
                >
                  {lang === 'ru' ? 'Отмена' : 'Bekor qilish'}
                </button>
                <button
                  type="submit"
                  disabled={isPayingInt || !intPayReceipt}
                  title={!intPayReceipt ? (lang === 'ru' ? 'Сначала прикрепите фото чека' : 'Avval chek rasmini yuklang') : undefined}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-600/40 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  {isPayingInt && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{lang === 'ru' ? 'Оплачено' : lang === 'uz' ? 'To‘landi' : 'Paid'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
