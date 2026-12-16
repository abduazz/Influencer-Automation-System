/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { OtherPaymentOrder, Project, Report } from '../data/mockData';
import { Language } from '../translations';
import { copyToClipboard, extractCleanCardForCopy } from '../utils/clipboard';
import { cleanAmount, formatPrice, parsePrice } from '../utils/format';
import { normalizeSearchTokens, matchesSearchTokens } from '../utils/search';
import { compressReceiptImage } from '../utils/receipt';
import {
  Plus,
  Search,
  Copy,
  Check,
  X,
  CreditCard,
  Clock,
  CheckCircle2,
  XCircle,
  Trash2,
  Edit3,
  FilePlus,
  AlertTriangle,
  User,
  Calendar,
  FolderKanban,
  Loader2,
  Upload,
  Receipt,
} from 'lucide-react';

interface OtherPaymentOrdersViewProps {
  orders: OtherPaymentOrder[];
  projects: Project[];
  lang: Language;
  userRole?: string | null;
  currentUserName?: string | null;
  currentUserEmail?: string | null;
  onCreateOrder: (data: {
    recipient: string;
    cardOrRequisites: string;
    purpose: string;
    amount: number;
    projectId?: string | null;
    desiredDate?: string | null;
    priority?: 'normal' | 'urgent';
    comments?: string | null;
    lang?: string;
  }) => Promise<OtherPaymentOrder>;
  onUpdateOrder: (
    id: string,
    data: Partial<{
      recipient: string;
      cardOrRequisites: string;
      purpose: string;
      amount: number;
      projectId: string | null;
      desiredDate: string | null;
      priority: 'normal' | 'urgent';
      comments: string | null;
      status: OtherPaymentOrder['status'];
      lang: string;
    }>
  ) => Promise<OtherPaymentOrder>;
  onDeleteOrder: (id: string) => Promise<void>;
  onPayOrder: (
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
  ) => Promise<{ order: OtherPaymentOrder; report: Report | null }>;
  onCreateReportFromOrder?: (order: OtherPaymentOrder) => void;
}

export default function OtherPaymentOrdersView({
  orders = [],
  projects = [],
  lang,
  userRole,
  currentUserName,
  currentUserEmail,
  onCreateOrder,
  onUpdateOrder,
  onDeleteOrder,
  onPayOrder,
  onCreateReportFromOrder,
}: OtherPaymentOrdersViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Order Create/Edit Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OtherPaymentOrder | null>(null);
  const [recipient, setRecipient] = useState('');
  const [cardOrRequisites, setCardOrRequisites] = useState('');
  const [purpose, setPurpose] = useState('');
  const [amount, setAmount] = useState<number | ''>('');
  const [projectId, setProjectId] = useState('');
  const [desiredDate, setDesiredDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [priority, setPriority] = useState<'normal' | 'urgent'>('normal');
  const [comments, setComments] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Pay & Mandatory Receipt Modal state
  const [payingOrder, setPayingOrder] = useState<OtherPaymentOrder | null>(null);
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payProjectId, setPayProjectId] = useState('');
  const [payComment, setPayComment] = useState('');
  const [payAmount, setPayAmount] = useState<number | ''>('');
  const [payReceipt, setPayReceipt] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [isPaying, setIsPaying] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsModalOpen(false);
        setPayingOrder(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openPayModal = (order: OtherPaymentOrder) => {
    setPayingOrder(order);
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayProjectId(order.projectId || '');
    setPayComment(order.comments || '');
    setPayAmount(order.amount ?? '');
    setPayReceipt(order.receipt || null);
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
        amount: payAmount === '' || Number(payAmount) <= 0 ? payingOrder.amount : cleanAmount(payAmount),
        createExpenseReport: true,
        lang,
      });
      setPayingOrder(null);
    } catch (err: any) {
      setPayError(err?.message || 'Ошибка при проведении оплаты');
    } finally {
      setIsPaying(false);
    }
  };

  const handleCopyText = async (text: string, key: string) => {
    await copyToClipboard(extractCleanCardForCopy(text));
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2000);
  };

  const resetForm = () => {
    setEditingOrder(null);
    setRecipient('');
    setCardOrRequisites('');
    setPurpose('');
    setAmount('');
    setProjectId('');
    setDesiredDate(new Date().toISOString().slice(0, 10));
    setPriority('normal');
    setComments('');
    setFormError(null);
  };

  const openCreateModal = () => {
    resetForm();
    setIsModalOpen(true);
  };

  const openEditModal = (order: OtherPaymentOrder) => {
    setEditingOrder(order);
    setRecipient(order.recipient || '');
    setCardOrRequisites(order.cardOrRequisites || '');
    setPurpose(order.purpose || '');
    setAmount(order.amount || '');
    setProjectId(order.projectId || '');
    setDesiredDate(order.desiredDate || '');
    setPriority(order.priority === 'urgent' ? 'urgent' : 'normal');
    setComments(order.comments || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipient.trim() || !cardOrRequisites.trim() || !purpose.trim()) {
      setFormError(
        lang === 'ru'
          ? 'Заполните поля: Кому, Номер карты или реквизиты и Цель.'
          : lang === 'uz'
            ? 'Kimga, Karta raqami yoki rekvizitlar va Maqsad maydonlarini to‘ldiring.'
            : 'Please fill in Recipient, Card/Requisites, and Purpose.'
      );
      return;
    }
    if (amount === '' || Number(amount) <= 0) {
      setFormError(
        lang === 'ru'
          ? 'Укажите сумму больше нуля.'
          : lang === 'uz'
            ? 'Noldan katta summani kiriting.'
            : 'Amount must be greater than zero.'
      );
      return;
    }

    try {
      setIsSubmitting(true);
      setFormError(null);

      if (editingOrder) {
        await onUpdateOrder(editingOrder.id, {
          recipient: recipient.trim(),
          cardOrRequisites: cardOrRequisites.trim(),
          purpose: purpose.trim(),
          amount: Number(amount),
          projectId: projectId || null,
          desiredDate: desiredDate || null,
          priority,
          comments: comments.trim() || null,
          lang,
        });
      } else {
        await onCreateOrder({
          recipient: recipient.trim(),
          cardOrRequisites: cardOrRequisites.trim(),
          purpose: purpose.trim(),
          amount: Number(amount),
          projectId: projectId || null,
          desiredDate: desiredDate || null,
          priority,
          comments: comments.trim() || null,
          lang,
        });
      }

      setIsModalOpen(false);
      resetForm();
    } catch (err: any) {
      setFormError(err?.message || 'Ошибка сохранения заказа');
    } finally {
      setIsSubmitting(false);
    }
  };

  const searchTokens = useMemo(() => normalizeSearchTokens(searchQuery), [searchQuery]);

  const filteredOrders = useMemo(() => {
    return (orders || []).filter((order) => {
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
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
          order.paidBy,
          order.comments,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!matchesSearchTokens(hay, searchTokens)) return false;
      }
      return true;
    });
  }, [orders, statusFilter, projectFilter, searchTokens]);

  const stats = useMemo(() => {
    const safeOrders = orders || [];
    const pendingOrders = safeOrders.filter((o) => o.status === 'pending' || o.status === 'approved');
    const paidOrders = safeOrders.filter((o) => o.status === 'paid');

    return {
      totalCount: safeOrders.length,
      pendingCount: pendingOrders.length,
      pendingSum: pendingOrders.reduce((s, o) => s + (Number(o.amount) || 0), 0),
      paidCount: paidOrders.length,
      paidSum: paidOrders.reduce((s, o) => s + (Number(o.amount) || 0), 0),
    };
  }, [orders]);

  const getOrderStatusBadge = (status: string) => {
    switch (status) {
      case 'paid':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" />
            {lang === 'ru' ? 'Оплачено' : lang === 'uz' ? 'To‘langan' : 'Paid'}
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-rose-50 text-rose-700 border border-rose-200">
            <XCircle className="w-3 h-3" />
            {lang === 'ru' ? 'Отклонено' : lang === 'uz' ? 'Rad etilgan' : 'Rejected'}
          </span>
        );
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-sky-50 text-sky-700 border border-sky-200">
            <Check className="w-3 h-3" />
            {lang === 'ru' ? 'Одобрено' : lang === 'uz' ? 'Tasdiqlangan' : 'Approved'}
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-amber-50 text-amber-800 border border-amber-200">
            <Clock className="w-3 h-3" />
            {lang === 'ru' ? 'Ожидает оплаты' : lang === 'uz' ? 'To‘lov kutilmoqda' : 'Pending'}
          </span>
        );
    }
  };

  const isSuperAdmin = userRole === 'super_admin';
  const isFinancier = userRole === 'financier';
  const canManagePaymentStatus = isSuperAdmin || isFinancier;

  const isOrderOwner = (createdBy?: string | null) => {
    const owner = (createdBy || '').trim().toLowerCase();
    if (!owner) return false;
    const actorName = (currentUserName || '').trim().toLowerCase();
    const actorEmail = (currentUserEmail || '').trim().toLowerCase();
    return Boolean((actorName && owner === actorName) || (actorEmail && owner === actorEmail));
  };

  const canEditOrder = (order: OtherPaymentOrder) => {
    if (order.status === 'paid' || order.status === 'rejected') return false;
    return isSuperAdmin || isFinancier || userRole === 'pr_manager' || isOrderOwner(order.createdBy);
  };

  const canDeleteOrder = (order: OtherPaymentOrder) => {
    if (order.status === 'paid') return false;
    return isSuperAdmin || isFinancier || userRole === 'pr_manager' || isOrderOwner(order.createdBy);
  };

  const canRevertToPending = (order: OtherPaymentOrder) => {
    if (order.status === 'paid') return isSuperAdmin;
    if (order.status === 'rejected') return canManagePaymentStatus;
    return false;
  };

  return (
    <div className="space-y-5 w-full text-neutral-900 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-200 pb-5">
        <div>
          <h2 className="text-xl font-black text-black tracking-tight">
            {lang === 'ru'
              ? 'Заказать платеж'
              : lang === 'uz'
                ? 'To‘lovga buyurtma berish'
                : 'Order Payment'}
          </h2>
          <p className="text-xs text-neutral-500 mt-0.5">
            {lang === 'ru'
              ? 'Оформление заявок на оплату и отслеживание статуса выполнения'
              : lang === 'uz'
                ? 'To‘lov buyurtmalarini yaratish va bajarilish holatini kuzatish'
                : 'Submit payment requests and track payout status'}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-black hover:bg-neutral-900 text-white font-bold text-xs shadow-xs transition cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{lang === 'ru' ? 'Заказать платеж' : lang === 'uz' ? 'To‘lovga buyurtma' : 'Order Payment'}</span>
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
            {lang === 'ru' ? 'Всего заказов' : lang === 'uz' ? 'Jami buyurtmalar' : 'Total Orders'}
          </span>
          <div className="text-xl font-black text-black mt-1">{stats.totalCount}</div>
        </div>

        <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-4 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
            {lang === 'ru' ? 'Ожидают оплаты' : lang === 'uz' ? 'To‘lov kutilmoqda' : 'Pending Payment'} ({stats.pendingCount})
          </span>
          <div className="text-xl font-black text-amber-950 mt-1">
            {formatPrice(stats.pendingSum) || '0'} <span className="text-xs font-bold">UZS</span>
          </div>
        </div>

        <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-4 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
            {lang === 'ru' ? 'Оплачено' : lang === 'uz' ? 'To‘langan' : 'Paid'} ({stats.paidCount})
          </span>
          <div className="text-xl font-black text-emerald-950 mt-1">
            {formatPrice(stats.paidSum) || '0'} <span className="text-xs font-bold">UZS</span>
          </div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white border border-neutral-200 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[220px] sm:max-w-sm">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
            placeholder={lang === 'ru' ? 'Поиск (кому, карта, цель, ID)...' : lang === 'uz' ? 'Qidiruv (kimga, karta, maqsad)...' : 'Search...'}
            className="w-full pl-8.5 pr-7 py-2 bg-neutral-50 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-medium text-neutral-900 focus:outline-none transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-black cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-bold text-neutral-800 focus:outline-none focus:border-black cursor-pointer"
          >
            <option value="all">{lang === 'ru' ? 'Все статусы' : lang === 'uz' ? 'Barcha statuslar' : 'All Statuses'}</option>
            <option value="pending">{lang === 'ru' ? 'Ожидает оплаты' : lang === 'uz' ? 'To‘lov kutilmoqda' : 'Pending'}</option>
            <option value="paid">{lang === 'ru' ? 'Оплачено' : lang === 'uz' ? 'To‘langan' : 'Paid'}</option>
            <option value="rejected">{lang === 'ru' ? 'Отклонено' : lang === 'uz' ? 'Rad etilgan' : 'Rejected'}</option>
          </select>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-bold text-neutral-800 focus:outline-none focus:border-black cursor-pointer"
          >
            <option value="all">{lang === 'ru' ? 'Все проекты' : lang === 'uz' ? 'Barcha loyihalar' : 'All Projects'}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Orders List */}
      <div className="space-y-3">
        {filteredOrders.map((order) => {
          const showPayBtn = canManagePaymentStatus && order.status !== 'paid';
          const showRejectBtn = canManagePaymentStatus && order.status === 'pending';
          const showRevertBtn = canRevertToPending(order);
          const showCreateReportBtn = Boolean(
            onCreateReportFromOrder && canManagePaymentStatus && !order.reportId && order.status !== 'rejected'
          );
          const showEditBtn = canEditOrder(order);
          const showDeleteBtn = canDeleteOrder(order);
          const hasAnyAction =
            showPayBtn || showRejectBtn || showRevertBtn || showCreateReportBtn || showEditBtn || showDeleteBtn;

          return (
          <div
            key={order.id}
            className="bg-white border border-neutral-200/90 hover:border-neutral-300 rounded-2xl p-4 sm:p-5 shadow-2xs transition space-y-3"
          >
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] font-black px-2 py-0.5 rounded bg-neutral-100 text-neutral-700 border border-neutral-200">
                    {order.formattedId || `#OP-${order.id}`}
                  </span>
                  {getOrderStatusBadge(order.status)}
                  {order.priority === 'urgent' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-rose-600 text-white">
                      <AlertTriangle className="w-3 h-3" />
                      {lang === 'ru' ? 'Срочно' : lang === 'uz' ? 'Shoshilinch' : 'Urgent'}
                    </span>
                  )}
                  {order.projectName && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/80">
                      <FolderKanban className="w-3 h-3" />
                      {order.projectName}
                    </span>
                  )}
                  {order.desiredDate && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-neutral-500 font-medium">
                      <Calendar className="w-3 h-3" />
                      {order.desiredDate}
                    </span>
                  )}
                  {(order.receipt || order.hasReceipt) && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <Receipt className="w-3 h-3" />
                      {lang === 'ru' ? 'Чек прикреплён' : lang === 'uz' ? 'Chek biriktirilgan' : 'Receipt Attached'}
                    </span>
                  )}
                </div>

                <div className="text-sm font-black text-black">{order.recipient}</div>
                <p className="text-xs text-neutral-700 font-medium whitespace-pre-wrap">{order.purpose}</p>
                {order.comments && (
                  <p className="text-[11px] text-neutral-500 italic">{order.comments}</p>
                )}
              </div>

              <div className="flex flex-col lg:items-end justify-between gap-2 shrink-0">
                <div className="text-lg font-black text-black">
                  {formatPrice(order.amount)} <span className="text-xs font-bold text-neutral-500">UZS</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10px] text-neutral-400 font-medium">
                  {order.createdBy && (
                    <span className="inline-flex items-center gap-1 text-neutral-500 font-semibold">
                      <User className="w-3 h-3 text-neutral-400" />
                      {lang === 'ru' ? 'Создал:' : lang === 'uz' ? 'Yaratdi:' : 'Created by:'} {order.createdBy}
                    </span>
                  )}
                  {order.paidBy && order.status === 'paid' && (
                    <span className="text-emerald-700 font-bold">
                      • {lang === 'ru' ? 'Оплатил:' : lang === 'uz' ? 'To‘ladi:' : 'Paid by:'} {order.paidBy}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Card / Requisites Copy Box */}
            <button
              type="button"
              onClick={() => handleCopyText(order.cardOrRequisites, `order-${order.id}`)}
              title={lang === 'ru' ? 'Нажмите, чтобы скопировать карту без пробелов' : 'Copy card number'}
              className={`w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2 border rounded-xl px-3.5 py-2.5 text-left transition cursor-pointer ${
                copiedKey === `order-${order.id}`
                  ? 'bg-emerald-50 border-emerald-400'
                  : 'bg-neutral-50 hover:bg-neutral-100 border-neutral-200/80'
              }`}
            >
              <div className="min-w-0">
                <span className="text-[9px] font-bold uppercase tracking-wider text-neutral-400 block">
                  {lang === 'ru' ? 'Номер карты или реквизиты (нажмите, чтобы скопировать)' : lang === 'uz' ? 'Karta raqami yoki rekvizitlar (nusxalash uchun bosing)' : 'Card or Requisites (click to copy)'}
                </span>
                <span className="font-mono text-xs sm:text-sm font-black text-neutral-900 whitespace-pre-wrap break-all">
                  {order.cardOrRequisites}
                </span>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition shrink-0 self-start sm:self-center ${
                  copiedKey === `order-${order.id}`
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white border-neutral-200 text-neutral-800'
                }`}
              >
                {copiedKey === `order-${order.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === `order-${order.id}` ? (lang === 'ru' ? 'Скопировано!' : 'Nusxalandi!') : (lang === 'ru' ? 'Копировать' : 'Nusxalash')}</span>
              </span>
            </button>

            {/* Action Row */}
            {hasAnyAction && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-100">
              <div className="flex flex-wrap items-center gap-2">
                {showPayBtn && (
                  <button
                    type="button"
                    onClick={() => openPayModal(order)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>{lang === 'ru' ? 'Оплатить / прикрепить чек' : lang === 'uz' ? 'To‘lash / chek biriktirish' : 'Pay & Attach Receipt'}</span>
                  </button>
                )}

                {showRejectBtn && (
                  <button
                    type="button"
                    onClick={() => onUpdateOrder(order.id, { status: 'rejected', lang })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold transition cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>{lang === 'ru' ? 'Отклонить' : lang === 'uz' ? 'Rad etish' : 'Reject'}</span>
                  </button>
                )}

                {showRevertBtn && (
                  <button
                    type="button"
                    onClick={() => {
                      if (order.status === 'paid') {
                        const msg =
                          lang === 'ru'
                            ? `Вернуть оплаченный заказ #OP-${order.id} в ожидание? Прикреплённый чек и связанный отчёт в «Прочих расходах» будут удалены.`
                            : lang === 'uz'
                              ? `To‘langan #OP-${order.id} buyurtmani kutilmoqdaga qaytarasizmi? Biriktirilgan chek va «Boshqa xarajatlar»dagi bog‘langan hisobot o‘chiriladi.`
                              : `Revert paid order #OP-${order.id} back to pending? The attached receipt and linked expense report will be removed.`;
                        if (!window.confirm(msg)) return;
                      }
                      onUpdateOrder(order.id, { status: 'pending', lang });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-[11px] font-bold transition cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{lang === 'ru' ? 'Вернуть в ожидание' : lang === 'uz' ? 'Kutilmoqdaga qaytarish' : 'Set Pending'}</span>
                  </button>
                )}

                {showCreateReportBtn && onCreateReportFromOrder && (
                  <button
                    type="button"
                    onClick={() => onCreateReportFromOrder(order)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold transition cursor-pointer"
                  >
                    <FilePlus className="w-3.5 h-3.5" />
                    <span>{lang === 'ru' ? 'Провести в Прочие расходы' : lang === 'uz' ? 'Boshqa xarajatlarga kiritish' : 'Create Expense Report'}</span>
                  </button>
                )}
              </div>

              {(showEditBtn || showDeleteBtn) && (
              <div className="flex items-center gap-1.5">
                {showEditBtn && (
                  <button
                    type="button"
                    onClick={() => openEditModal(order)}
                    className="p-1.5 rounded-lg text-neutral-400 hover:text-black hover:bg-neutral-100 transition cursor-pointer"
                    title={lang === 'ru' ? 'Редактировать' : 'Edit'}
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                )}
                {showDeleteBtn && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(lang === 'ru' ? `Удалить заказ #OP-${order.id}?` : `Buyurtma #OP-${order.id} o‘chirilsinmi?`)) {
                        onDeleteOrder(order.id);
                      }
                    }}
                    className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                    title={lang === 'ru' ? 'Удалить' : 'Delete'}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              )}
            </div>
            )}
          </div>
          );
        })}

        {filteredOrders.length === 0 && (
          <div className="bg-white border border-dashed border-neutral-200 rounded-2xl p-10 text-center space-y-2">
            <CreditCard className="w-7 h-7 text-neutral-300 mx-auto" />
            <p className="text-xs font-bold text-neutral-600">
              {lang === 'ru' ? 'Заказов платежей пока нет' : lang === 'uz' ? 'To‘lov buyurtmalari topilmadi' : 'No payment orders found'}
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-black text-white text-xs font-bold mt-2 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'ru' ? 'Заказать платеж' : lang === 'uz' ? 'To‘lovga buyurtma' : 'Order Payment'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Create / Edit Payment Order Modal */}
      {isModalOpen && (
        <div
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-neutral-200 w-full max-w-lg my-auto max-h-[90vh] flex flex-col overflow-hidden text-left"
          >
            <div className="px-6 py-4 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/50">
              <div>
                <h3 className="font-black text-sm text-black">
                  {editingOrder
                    ? (lang === 'ru' ? `Редактировать заказ #OP-${editingOrder.id}` : `Buyurtmani tahrirlash #OP-${editingOrder.id}`)
                    : (lang === 'ru' ? 'Заказать платеж' : lang === 'uz' ? 'To‘lovga buyurtma berish' : 'Order Payment')}
                </h3>
                <p className="text-[11px] text-neutral-400">
                  {lang === 'ru' ? 'Укажите получателя, реквизиты, цель и сумму' : lang === 'uz' ? 'Oluvchi, rekvizitlar, maqsad va summani kiriting' : 'Provide recipient, details, purpose and amount'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-black hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitOrder} className="p-5 sm:p-6 space-y-3.5 overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Кому (получатель)' : lang === 'uz' ? 'Kimga (oluvchi)' : 'Recipient'} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  placeholder={lang === 'ru' ? 'ФИО или компания' : 'F.I.Sh. yoki tashkilot'}
                  className="w-full px-3.5 py-2 bg-neutral-50 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Номер карты или реквизиты' : lang === 'uz' ? 'Karta raqami yoki rekvizitlar' : 'Card or Requisites'} <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={cardOrRequisites}
                  onChange={(e) => setCardOrRequisites(e.target.value)}
                  placeholder="8600 / 9860 ... / р/с / МФО / ИНН"
                  className="w-full px-3.5 py-2 bg-neutral-50 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-mono font-medium focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Цель платежа' : lang === 'uz' ? 'To‘lov maqsadi' : 'Purpose'} <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder={lang === 'ru' ? 'За что оплата...' : 'Nima uchun to‘lov...'}
                  className="w-full px-3.5 py-2 bg-neutral-50 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                    {lang === 'ru' ? 'Сумма (UZS)' : lang === 'uz' ? 'Summa (UZS)' : 'Amount (UZS)'} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={formatPrice(amount)}
                    onChange={(e) => setAmount(parsePrice(e.target.value))}
                    placeholder="0"
                    className="w-full px-3.5 py-2 bg-neutral-50 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-bold focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                    {lang === 'ru' ? 'Проект (необязательно)' : lang === 'uz' ? 'Loyiha (ixtiyoriy)' : 'Project (optional)'}
                  </label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                  >
                    <option value="">{lang === 'ru' ? 'Без привязки к проекту' : lang === 'uz' ? 'Loyihasiz' : 'No project'}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                    {lang === 'ru' ? 'Желаемая дата' : lang === 'uz' ? 'Istalgan sana' : 'Desired Date'}
                  </label>
                  <input
                    type="date"
                    value={desiredDate}
                    onChange={(e) => setDesiredDate(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                    {lang === 'ru' ? 'Срочность' : lang === 'uz' ? 'Muhimlik' : 'Priority'}
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPriority('normal')}
                      className={`py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        priority === 'normal'
                          ? 'bg-black border-black text-white'
                          : 'bg-neutral-50 border-neutral-200 text-neutral-600'
                      }`}
                    >
                      {lang === 'ru' ? 'Обычный' : lang === 'uz' ? 'Oddiy' : 'Normal'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPriority('urgent')}
                      className={`py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        priority === 'urgent'
                          ? 'bg-rose-600 border-rose-600 text-white'
                          : 'bg-neutral-50 border-neutral-200 text-neutral-600'
                      }`}
                    >
                      {lang === 'ru' ? 'Срочный' : lang === 'uz' ? 'Shoshilinch' : 'Urgent'}
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Комментарий (необязательно)' : lang === 'uz' ? 'Izoh (ixtiyoriy)' : 'Comment (optional)'}
                </label>
                <input
                  type="text"
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  placeholder={lang === 'ru' ? 'Дополнительные детали...' : 'Qo‘shimcha ma’lumot...'}
                  className="w-full px-3.5 py-2 bg-neutral-50 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                />
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-2.5 border border-neutral-200 hover:bg-neutral-100 rounded-xl text-xs font-bold text-neutral-700 transition cursor-pointer"
                >
                  {lang === 'ru' ? 'Отмена' : lang === 'uz' ? 'Bekor qilish' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-2.5 bg-black hover:bg-neutral-900 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {editingOrder
                      ? (lang === 'ru' ? 'Сохранить' : lang === 'uz' ? 'Saqlash' : 'Save')
                      : (lang === 'ru' ? 'Заказать платеж' : lang === 'uz' ? 'Buyurtma berish' : 'Submit Order')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay & Mandatory Receipt Modal */}
      {payingOrder && (
        <div
          onClick={() => setPayingOrder(null)}
          className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-neutral-200 w-full max-w-md my-auto max-h-[90dvh] flex flex-col overflow-hidden text-left"
          >
            <div className="px-6 py-4 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/50 shrink-0">
              <div>
                <h3 className="font-black text-sm text-black">
                  {lang === 'ru' ? `Оплата заказа #OP-${payingOrder.id}` : lang === 'uz' ? `Buyurtma to‘lovi #OP-${payingOrder.id}` : `Pay Order #OP-${payingOrder.id}`}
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

            <form onSubmit={handleConfirmPay} className="p-5 sm:p-6 space-y-4 overflow-y-auto">
              {payError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {payError}
                </div>
              )}

              {payingOrder.cardOrRequisites && (
                <button
                  type="button"
                  onClick={() => handleCopyText(payingOrder.cardOrRequisites, `modal-order-${payingOrder.id}`)}
                  className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                    copiedKey === `modal-order-${payingOrder.id}`
                      ? 'bg-emerald-50 border-emerald-400'
                      : 'bg-neutral-50 hover:bg-neutral-100 border-neutral-200'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-neutral-400 block">
                      {lang === 'ru' ? 'Карта / реквизиты (нажмите для копирования)' : 'Karta / rekvizit (nusxalash uchun bosing)'}
                    </span>
                    <span className="font-mono text-xs font-black text-neutral-900 break-all">
                      {payingOrder.cardOrRequisites}
                    </span>
                  </div>
                  <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold border shrink-0 ${
                    copiedKey === `modal-order-${payingOrder.id}`
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-white border-neutral-200 text-neutral-800'
                  }`}>
                    {copiedKey === `modal-order-${payingOrder.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === `modal-order-${payingOrder.id}` ? (lang === 'ru' ? 'Скопировано!' : 'Nusxalandi!') : (lang === 'ru' ? 'Копировать' : 'Nusxalash')}</span>
                  </span>
                </button>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                    {lang === 'ru' ? 'Дата оплаты' : lang === 'uz' ? 'To‘lov sanasi' : 'Payment Date'}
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
                    {lang === 'ru' ? 'Проект' : lang === 'uz' ? 'Loyiha' : 'Project'}
                  </label>
                  <select
                    value={payProjectId}
                    onChange={(e) => setPayProjectId(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 focus:border-black rounded-xl text-xs font-medium focus:outline-none"
                  >
                    <option value="">{lang === 'ru' ? 'Без проекта' : lang === 'uz' ? 'Loyihasiz' : 'No project'}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-bold text-neutral-700">
                    {lang === 'ru' ? 'Итоговая сумма оплаты (UZS) *' : lang === 'uz' ? 'Yakuniy to‘lov summasi (UZS) *' : 'Total Payment Amount (UZS) *'}
                  </label>
                  <span className="text-[10px] text-neutral-400 font-medium">
                    {lang === 'ru' ? 'Можно изменить (напр. с комиссией)' : 'O‘zgartirish mumkin'}
                  </span>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={payAmount === '' ? '' : formatPrice(payAmount)}
                  onChange={(e) => {
                    const val = parsePrice(e.target.value);
                    setPayAmount(val === '' ? '' : Math.max(0, Number(val)));
                  }}
                  placeholder="0"
                  className="w-full px-3 py-2 bg-neutral-50 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-black text-black focus:outline-none"
                />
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
                        ? 'Без фото чека кнопка «Оплачено» недоступна. После оплаты запись сразу попадёт в «Прочие расходы».'
                        : lang === 'uz'
                          ? 'Chek rasmisiz «To‘landi» tugmasini bosib bo‘lmaydi.'
                          : 'Receipt photo is required to enable Paid.'}
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {lang === 'ru' ? 'Комментарий (необязательно)' : lang === 'uz' ? 'Izoh (ixtiyoriy)' : 'Comment'}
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
                  {lang === 'ru' ? 'Отмена' : lang === 'uz' ? 'Bekor qilish' : 'Cancel'}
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
    </div>
  );
}
