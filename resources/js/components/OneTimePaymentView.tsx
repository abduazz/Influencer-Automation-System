/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Language } from '../translations';
import { OneTimePayment } from '../data/mockData';
import { copyToClipboard } from '../utils/clipboard';
import {
  CheckCircle2,
  CreditCard,
  Send,
  Copy,
  Check,
  AlertCircle,
  Loader2,
  ArrowLeft,
  Radio,
} from 'lucide-react';

interface OneTimePaymentViewProps {
  lang: Language;
  setLang?: (lang: Language) => void;
  onSubmit: (data: {
    recipient: string;
    cardOrRequisites: string;
    purpose: string;
    lang: Language;
  }) => Promise<OneTimePayment | void>;
  isStandalone?: boolean;
  onBack?: () => void;
}

const copyMap = {
  ru: {
    title: 'Одноразовый платёж',
    subtitle: 'Заполните только получателя, номер карты или реквизиты и цель платежа',
    recipientLabel: 'Кому',
    recipientPlaceholder: 'ФИО получателя или название организации',
    cardLabel: 'Номер карты или реквизиты',
    cardPlaceholder: '8600 / 9860 ... или расчётный счёт / МФО / ИНН',
    purposeLabel: 'Цель',
    purposePlaceholder: 'За что производится платёж',
    submitBtn: 'Отправить',
    submittingBtn: 'Отправка...',
    successTitle: 'Данные отправлены!',
    successDesc: 'Одноразовый платёж сохранён и передан в работу.',
    sendAnotherBtn: 'Отправить ещё',
    copyLinkBtn: 'Скопировать ссылку',
    copiedBtn: 'Ссылка скопирована',
    backBtn: 'Назад',
    validationError: 'Пожалуйста, заполните все 3 поля.',
  },
  uz: {
    title: 'Bir martalik to‘lov',
    subtitle: 'Faqat kimga, karta raqami yoki rekvizitlar va maqsadni kiriting',
    recipientLabel: 'Kimga',
    recipientPlaceholder: 'Oluvchining F.I.Sh. yoki tashkilot nomi',
    cardLabel: 'Karta raqami yoki rekvizitlar',
    cardPlaceholder: '8600 / 9860 ... yoki hisob raqami / MFO / STIR',
    purposeLabel: 'Maqsad',
    purposePlaceholder: 'To‘lov nima uchun amalga oshirilmoqda',
    submitBtn: 'Yuborish',
    submittingBtn: 'Yuborilmoqda...',
    successTitle: 'Ma’lumotlar yuborildi!',
    successDesc: 'Bir martalik to‘lov saqlandi va ishga qabul qilindi.',
    sendAnotherBtn: 'Yana yuborish',
    copyLinkBtn: 'Havolani nusxalash',
    copiedBtn: 'Havola nusxalandi',
    backBtn: 'Orqaga',
    validationError: 'Iltimos, barcha 3 ta maydonni to‘ldiring.',
  },
  en: {
    title: 'One-Time Payment',
    subtitle: 'Enter only recipient, card number or requisites, and purpose',
    recipientLabel: 'Recipient',
    recipientPlaceholder: 'Full name or company name',
    cardLabel: 'Card Number or Requisites',
    cardPlaceholder: '8600 / 9860 ... or bank account / MFO / TIN',
    purposeLabel: 'Purpose',
    purposePlaceholder: 'Reason for payment',
    submitBtn: 'Submit',
    submittingBtn: 'Submitting...',
    successTitle: 'Submitted!',
    successDesc: 'One-time payment details have been saved.',
    sendAnotherBtn: 'Submit Another',
    copyLinkBtn: 'Copy link',
    copiedBtn: 'Link copied',
    backBtn: 'Back',
    validationError: 'Please fill in all 3 fields.',
  },
} as const;

export default function OneTimePaymentView({
  lang,
  setLang,
  onSubmit,
  isStandalone = false,
  onBack,
}: OneTimePaymentViewProps) {
  const t = copyMap[lang] || copyMap.ru;

  const [recipient, setRecipient] = useState('');
  const [cardOrRequisites, setCardOrRequisites] = useState('');
  const [purpose, setPurpose] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedRecord, setSubmittedRecord] = useState<{
    recipient: string;
    cardOrRequisites: string;
    purpose: string;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopyPublicLink = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://tezi.uz';
    await copyToClipboard(`${origin}/?view=one-time-payment`);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRecipient = recipient.trim();
    const cleanCard = cardOrRequisites.trim();
    const cleanPurpose = purpose.trim();

    if (!cleanRecipient || !cleanCard || !cleanPurpose) {
      setError(t.validationError);
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      await onSubmit({
        recipient: cleanRecipient,
        cardOrRequisites: cleanCard,
        purpose: cleanPurpose,
        lang,
      });
      setSubmittedRecord({
        recipient: cleanRecipient,
        cardOrRequisites: cleanCard,
        purpose: cleanPurpose,
      });
      setRecipient('');
      setCardOrRequisites('');
      setPurpose('');
    } catch (err: any) {
      setError(err?.message || 'Ошибка при отправке данных');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className={
        isStandalone
          ? 'min-h-screen w-full bg-neutral-50 flex flex-col items-center justify-center p-4 sm:p-6 antialiased'
          : 'w-full max-w-xl mx-auto py-4 sm:py-8 antialiased'
      }
    >
      <div className="w-full max-w-lg space-y-4">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-neutral-200 hover:bg-neutral-100 text-xs font-bold text-neutral-700 transition cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t.backBtn}</span>
              </button>
            )}
            {isStandalone && (
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-md bg-black flex items-center justify-center text-white">
                  <Radio className="w-3.5 h-3.5" />
                </div>
                <span className="font-black text-sm tracking-tight text-black">Tezi.uz</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!isStandalone && (
              <button
                type="button"
                onClick={handleCopyPublicLink}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition cursor-pointer ${
                  copiedLink
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white border-neutral-200 hover:bg-neutral-100 text-neutral-700'
                }`}
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? t.copiedBtn : t.copyLinkBtn}</span>
              </button>
            )}

            {setLang && (
              <div className="flex items-center bg-white p-0.5 rounded-lg border border-neutral-200">
                {(['ru', 'uz', 'en'] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLang(l)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase transition cursor-pointer ${
                      lang === l
                        ? 'bg-black text-white'
                        : 'text-neutral-400 hover:text-neutral-700'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Main Card */}
        <div className="bg-white border border-neutral-200 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-6 py-5 border-b border-neutral-100 bg-neutral-50/50 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-black text-white flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-base font-black text-black tracking-tight">{t.title}</h1>
              <p className="text-[11px] text-neutral-500 mt-0.5">{t.subtitle}</p>
            </div>
          </div>

          {submittedRecord ? (
            <div className="p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-sm font-black text-black">{t.successTitle}</h2>
                <p className="text-xs text-neutral-500 mt-1">{t.successDesc}</p>
              </div>

              <div className="bg-neutral-50 border border-neutral-200/80 rounded-xl p-4 text-left space-y-2 text-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block">
                    {t.recipientLabel}
                  </span>
                  <span className="font-bold text-black">{submittedRecord.recipient}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block">
                    {t.cardLabel}
                  </span>
                  <span className="font-mono font-bold text-neutral-800 whitespace-pre-wrap break-all">
                    {submittedRecord.cardOrRequisites}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block">
                    {t.purposeLabel}
                  </span>
                  <span className="font-medium text-neutral-700 whitespace-pre-wrap">
                    {submittedRecord.purpose}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSubmittedRecord(null)}
                className="w-full py-2.5 bg-black hover:bg-neutral-900 text-white font-bold text-xs rounded-xl transition cursor-pointer"
              >
                {t.sendAnotherBtn}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="p-6 space-y-4 text-left">
              {error && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1.5">
                  {t.recipientLabel} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  placeholder={t.recipientPlaceholder}
                  className="w-full px-3.5 py-2.5 bg-neutral-50/70 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-medium text-neutral-900 focus:outline-none transition"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1.5">
                  {t.cardLabel} <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={cardOrRequisites}
                  onChange={(e) => setCardOrRequisites(e.target.value)}
                  placeholder={t.cardPlaceholder}
                  className="w-full px-3.5 py-2.5 bg-neutral-50/70 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-mono font-medium text-neutral-900 focus:outline-none transition resize-y"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1.5">
                  {t.purposeLabel} <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder={t.purposePlaceholder}
                  className="w-full px-3.5 py-2.5 bg-neutral-50/70 focus:bg-white border border-neutral-200 focus:border-black rounded-xl text-xs font-medium text-neutral-900 focus:outline-none transition resize-y"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3 bg-black hover:bg-neutral-900 disabled:opacity-60 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-2 cursor-pointer shadow-xs"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t.submittingBtn}</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>{t.submitBtn}</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
