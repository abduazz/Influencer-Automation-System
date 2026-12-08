/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Project, Report, SlotConfig, Integration, BloggerRequisites } from '../data/mockData';
import {
  Send,
  CheckCircle2,
  Calendar,
  ChevronLeft,
  MoreVertical,
  Clock,
  MessageSquare,
  ChevronDown,
  Search,
  X,
  User,
  Check,
  Copy,
  Sparkles,
  Upload
} from 'lucide-react';
import { Language, translations } from '../translations';
import { getCabinetUrl } from '../utils/url';
import { copyToClipboard } from '../utils/clipboard';
import { getPlatformBadgeClasses } from '../utils/platform';
import { cleanAmount, formatPrice, parsePrice } from '../utils/format';

interface StepperInputProps {
  value: number;
  onChange: (val: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
}

function StepperInput({ value, onChange, min = 0, max, disabled }: StepperInputProps) {
  return (
    <div className={`flex items-center border border-neutral-200 rounded-md bg-white overflow-hidden h-7 ${disabled ? 'opacity-40' : ''}`}>
      <button
        type="button"
        disabled={disabled || value <= min}
        onClick={() => onChange(value - 1)}
        className="w-7 h-full bg-neutral-50 hover:bg-neutral-100 active:bg-neutral-200 flex items-center justify-center font-bold text-xs text-neutral-600 disabled:opacity-50 disabled:cursor-not-allowed select-none border-r border-neutral-200"
      >
        −
      </button>
      <input
        type="number"
        disabled={disabled}
        value={value}
        onChange={(e) => {
          let val = Number(e.target.value);
          if (isNaN(val)) return;
          if (max !== undefined) val = Math.min(max, val);
          onChange(Math.max(min, val));
        }}
        className="w-full h-full text-center text-[10px] font-bold text-black focus:outline-none bg-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button
        type="button"
        disabled={disabled || (max !== undefined && value >= max)}
        onClick={() => onChange(value + 1)}
        className="w-7 h-full bg-neutral-50 hover:bg-neutral-100 active:bg-neutral-200 flex items-center justify-center font-bold text-xs text-neutral-600 disabled:opacity-50 disabled:cursor-not-allowed select-none border-l border-neutral-200"
      >
        +
      </button>
    </div>
  );
}

interface ReportsViewProps {
  projects: Project[];
  integrations: Integration[];
  reports: Report[];
  bloggerRequisitesList?: BloggerRequisites[];
  onAddReport: (report: Omit<Report, 'id' | 'totalAmount' | 'paidAmount' | 'projectName'>) => Promise<Report | undefined>;
  lang: Language;
  userRole?: 'super_admin' | 'pr_manager' | 'product_manager' | 'financier';
  isWebApp?: boolean;
  initialState?: {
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
    commission?: number | '';
  } | null;
  onClearInitialState?: () => void;
  currentUserName?: string;
  currentUserEmail?: string;
}


const compressImage = (file: File, maxWidth = 1000, maxHeight = 1000, quality = 0.65): Promise<string> => {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Only images are allowed'));
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(event.target?.result as string);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const compressedBase64 = canvas.toDataURL('image/jpeg', quality);
        resolve(compressedBase64);
      };
      img.onerror = () => {
        resolve(event.target?.result as string);
      };
      img.src = event.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
};

export default function ReportsView({
  projects,
  integrations,
  reports,
  bloggerRequisitesList = [],
  onAddReport,
  lang,
  userRole,
  isWebApp,
  initialState,
  onClearInitialState,
  currentUserName,
  currentUserEmail
}: ReportsViewProps) {
  const t = translations[lang];

  // Form State
  const [paymentType, setPaymentType] = useState<'prepaid' | 'full' | 'other' | 'remaining' | ''>('');
  const [date, setDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [projectId, setProjectId] = useState<string>('');
  const [destination, setDestination] = useState<string>('');
  const [channelBlogger, setChannelBlogger] = useState<string>('');
  const [bloggerPageLink, setBloggerPageLink] = useState<string>('');
  const [bloggerType, setBloggerType] = useState<'existing' | 'new'>('existing');
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);
  const [platform, setPlatform] = useState<'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok' | ''>('');

  const [currentIntegrationId, setCurrentIntegrationId] = useState<string | null>(null);
  const [slotsCount, setSlotsCount] = useState<number>(5);
  const [paidSlotsCount, setPaidSlotsCount] = useState<number>(3);
  const [pricePerSlot, setPricePerSlot] = useState<number | ''>('');
  const [otherAmount, setOtherAmount] = useState<number | ''>('');
  const [commission, setCommission] = useState<number | ''>('');
  const [comments, setComments] = useState<string>('');
  const [totalAmount, setTotalAmount] = useState<number | ''>('');
  const [paidAmount, setPaidAmount] = useState<number | ''>('');
  const [slotsConfig, setSlotsConfig] = useState<SlotConfig[]>([]);

  // Function to thoroughly populate all known blogger data
  const populateBloggerData = (
    selectedName: string,
    targetProjectId?: string,
    options?: {
      preserveGivenFields?: boolean;
      given?: Partial<NonNullable<ReportsViewProps['initialState']>>;
    }
  ) => {
    if (!selectedName || !selectedName.trim()) return;

    const clean = selectedName.replace(/[@#]/g, '').trim().toLowerCase();
    const effectiveProjectId = targetProjectId !== undefined ? targetProjectId : projectId;

    // 1. Find all matching integrations for this blogger
    const matchingInts = integrations.filter((i) => {
      if (!i.bloggerName) return false;
      return i.bloggerName.replace(/[@#]/g, '').trim().toLowerCase() === clean;
    });

    const projectScopedInts = effectiveProjectId
      ? matchingInts.filter((i) => String(i.projectId) === String(effectiveProjectId))
      : [];

    // Best integration resolution order:
    // a) In target/current project AND (ready_for_payment OR active)
    // b) In target/current project
    // c) ANY project AND (ready_for_payment OR active) — profile prefill only
    // d) Any matching integration (latest by array order) — profile prefill only
    const projectBestInt =
      projectScopedInts.find((i) => i.kanbanStage === 'ready_for_payment' || i.status === 'active') ||
      projectScopedInts[projectScopedInts.length - 1];

    let bestInt = projectBestInt;
    if (!bestInt) {
      bestInt = matchingInts.find((i) => i.kanbanStage === 'ready_for_payment' || i.status === 'active');
    }
    if (!bestInt && matchingInts.length > 0) {
      bestInt = matchingInts[matchingInts.length - 1];
    }

    // 2. Matching reports
    const matchingReports = (reports || []).filter((r) => {
      if (!r.channelBlogger) return false;
      return r.channelBlogger.replace(/^[@#]/, '').trim().toLowerCase() === clean;
    });
    const latestReport = matchingReports.length > 0 ? matchingReports[matchingReports.length - 1] : null;

    const given = options?.given || {};
    const preserve = options?.preserveGivenFields;

    // 3. Blogger name
    if (!preserve || !given.bloggerName) {
      setChannelBlogger(bestInt?.bloggerName || selectedName);
    }

    // 4. Platform
    const foundPlatform =
      given.platform ||
      bestInt?.platform ||
      latestReport?.platform ||
      (matchingReports.slice().reverse().find((r) => r.platform)?.platform as any);
    if (foundPlatform && (!preserve || !given.platform)) {
      setPlatform(foundPlatform);
    }

    // 5. Blogger Page Link
    let foundPageLink = given.bloggerPageLink || bestInt?.bloggerPageLink || '';
    if (!foundPageLink) {
      const intWithLink = matchingInts.slice().reverse().find((i) => i.bloggerPageLink && i.bloggerPageLink.trim());
      if (intWithLink?.bloggerPageLink) {
        foundPageLink = intWithLink.bloggerPageLink;
      }
    }
    if (!foundPageLink && latestReport?.bloggerPageLink) {
      foundPageLink = latestReport.bloggerPageLink;
    }
    if (!foundPageLink) {
      const repWithLink = matchingReports.slice().reverse().find((r) => r.bloggerPageLink && r.bloggerPageLink.trim());
      if (repWithLink?.bloggerPageLink) {
        foundPageLink = repWithLink.bloggerPageLink;
      }
    }
    // Smart fallback if missing: construct from handle
    if (!foundPageLink && clean) {
      const p = foundPlatform || platform;
      if (p === 'Telegram') {
        foundPageLink = `https://t.me/${clean}`;
      } else if (p === 'Instagram') {
        foundPageLink = `https://instagram.com/${clean}`;
      }
    }
    if (foundPageLink && (!preserve || !given.bloggerPageLink)) {
      setBloggerPageLink(foundPageLink);
    }

    // 6. Referral link / Destination
    let foundDest = given.destination || bestInt?.referralLink || '';
    if (!foundDest && latestReport?.destination) {
      foundDest = latestReport.destination;
    }
    if (!foundDest) {
      const intWithRef = matchingInts.slice().reverse().find((i) => i.referralLink && i.referralLink.trim());
      if (intWithRef?.referralLink) {
        foundDest = intWithRef.referralLink;
      } else {
        const repWithDest = matchingReports.slice().reverse().find((r) => r.destination && r.destination.trim());
        if (repWithDest?.destination) {
          foundDest = repWithDest.destination;
        }
      }
    }
    if (foundDest && (!preserve || !given.destination)) {
      setDestination(foundDest);
    }

    // 7. Project ID (if not already selected)
    const resolvedProjectId = given.projectId || (effectiveProjectId ? effectiveProjectId : (bestInt?.projectId ? String(bestInt.projectId) : ''));
    if (resolvedProjectId && (!preserve || !given.projectId)) {
      setProjectId(resolvedProjectId);
    }

    // 8. Deal / Integration link — strictly scope to resolvedProjectId so a completed deal in another project never hijacks a new project's report/cabinet
    const dealScopeInts = resolvedProjectId
      ? matchingInts.filter((i) => String(i.projectId) === String(resolvedProjectId))
      : [];
    const targetDeal =
      (given.integrationId ? dealScopeInts.find((i) => String(i.id) === String(given.integrationId)) : undefined) ||
      dealScopeInts.find((i) => i.kanbanStage === 'ready_for_payment' || i.status === 'active') ||
      dealScopeInts[dealScopeInts.length - 1] ||
      null;
    if (!preserve || given.integrationId === undefined) {
      setCurrentIntegrationId(targetDeal ? String(targetDeal.id) : null);
    }

    // 9. Price per slot & Slots count & Calculations
    let foundPrice: number | null = null;
    if (given.pricePerSlot !== undefined && given.pricePerSlot !== '') {
      foundPrice = Number(given.pricePerSlot);
    } else if (bestInt?.pricePerSlot !== undefined && bestInt.pricePerSlot !== null && Number(bestInt.pricePerSlot) > 0) {
      foundPrice = Number(bestInt.pricePerSlot);
    } else if (latestReport?.pricePerSlot !== undefined && latestReport.pricePerSlot !== null && Number(latestReport.pricePerSlot) > 0) {
      foundPrice = Number(latestReport.pricePerSlot);
    } else {
      const intWithPrice = matchingInts.slice().reverse().find((i) => i.pricePerSlot && Number(i.pricePerSlot) > 0);
      if (intWithPrice?.pricePerSlot) {
        foundPrice = Number(intWithPrice.pricePerSlot);
      }
    }

    const currentPayType = given.paymentType || paymentType;

    if (foundPrice !== null && foundPrice > 0) {
      setPricePerSlot(foundPrice);
      setAmountError(null);

      if (currentPayType === 'remaining') {
        const unpaid = bestInt ? Math.max(0, bestInt.slotsCount - (bestInt.paidSlotsCount || 0)) : 1;
        setSlotsCount(0);
        const pSlots = given.paidSlotsCount !== undefined ? given.paidSlotsCount : (unpaid > 0 ? unpaid : 1);
        setPaidSlotsCount(pSlots);
        setTotalAmount(pSlots * foundPrice);
        setPaidAmount(pSlots * foundPrice);
      } else {
        const slots = given.slotsCount !== undefined
          ? given.slotsCount
          : (bestInt?.slotsCount && bestInt.slotsCount > 0 ? bestInt.slotsCount : (slotsCount || 5));
        setSlotsCount(slots);

        let paidSlots: number;
        if (given.paidSlotsCount !== undefined) {
          paidSlots = given.paidSlotsCount;
        } else if (currentPayType === 'full') {
          paidSlots = slots;
        } else if (bestInt?.paidSlotsCount && bestInt.paidSlotsCount > 0) {
          paidSlots = bestInt.paidSlotsCount;
        } else {
          paidSlots = Math.max(1, Math.floor(slots / 2));
        }
        setPaidSlotsCount(paidSlots);

        const calcTotal = (given.totalAmount !== undefined && Number(given.totalAmount) > 0) ? given.totalAmount : slots * foundPrice;
        const calcPaid = (given.paidAmount !== undefined && Number(given.paidAmount) > 0) ? given.paidAmount : (currentPayType === 'full' ? calcTotal : paidSlots * foundPrice);
        setTotalAmount(calcTotal);
        setPaidAmount(calcPaid);
      }
    }

    // 10. Requisites and Comments
    if (!preserve || !given.comments) {
      const reqFromInt = bestInt?.requisites || matchingInts.find((i) => i.requisites)?.requisites;
      const reqFromList = (bloggerRequisitesList || []).find((br) => {
        if (bestInt?.id && br.integrationId && String(br.integrationId) === String(bestInt.id)) return true;
        if (br.bloggerName && br.bloggerName.replace(/^[@#]/, '').trim().toLowerCase() === clean) return true;
        if (br.channelName && br.channelName.replace(/^[@#]/, '').trim().toLowerCase() === clean) return true;
        return false;
      });
      const resolvedReq = reqFromInt || reqFromList;
      if (resolvedReq) {
        const parts: string[] = [];
        if (resolvedReq.fullName) parts.push(resolvedReq.fullName);
        if (resolvedReq.cardNumberOrIban) parts.push(resolvedReq.cardNumberOrIban);
        if (resolvedReq.bankName) parts.push(resolvedReq.bankName);
        if (resolvedReq.pinflOrTin) parts.push(`ПИНФЛ/ИНН: ${resolvedReq.pinflOrTin}`);
        if (resolvedReq.phone) parts.push(`Тел: ${resolvedReq.phone}`);
        if (parts.length > 0) {
          const reqStr = `Реквизиты: ${parts.join(', ')}`;
          setComments((prev) => (!prev.trim() || prev.startsWith('Реквизиты:') ? reqStr : prev));
        }
      }
    }
  };

  const handleSelectBlogger = (selectedName: string) => {
    setIsBloggerModalOpen(false);
    populateBloggerData(selectedName, projectId);
  };

  const handleProjectChange = (newProjId: string) => {
    setProjectId(newProjId);
    if (channelBlogger && channelBlogger.trim() && newProjId) {
      const clean = channelBlogger.replace(/[@#]/g, '').trim().toLowerCase();
      const projDeals = integrations.filter(
        (i) =>
          String(i.projectId) === String(newProjId) &&
          i.bloggerName &&
          i.bloggerName.replace(/[@#]/g, '').trim().toLowerCase() === clean
      );
      const projDeal =
        projDeals.find((i) => i.kanbanStage === 'ready_for_payment' || i.status === 'active') ||
        projDeals[projDeals.length - 1];

      if (projDeal) {
        setCurrentIntegrationId(String(projDeal.id));
        if (projDeal.pricePerSlot && Number(projDeal.pricePerSlot) > 0) {
          handlePricePerSlotChange(Number(projDeal.pricePerSlot));
          if (projDeal.slotsCount && projDeal.slotsCount > 0 && paymentType !== 'remaining') {
            handleSlotsCountChange(projDeal.slotsCount);
          }
        }
        if (projDeal.referralLink) {
          setDestination(projDeal.referralLink);
        }
        if (projDeal.bloggerPageLink && !bloggerPageLink) {
          setBloggerPageLink(projDeal.bloggerPageLink);
        }
        if (projDeal.platform) {
          setPlatform(projDeal.platform);
        }
      } else {
        setCurrentIntegrationId(null);
      }
    } else {
      setCurrentIntegrationId(null);
    }
  };

  useEffect(() => {
    if (initialState) {
      if (initialState.paymentType) {
        setPaymentType(initialState.paymentType === 'other' ? 'other' : 'full');
      }
      if (initialState.projectId) setProjectId(initialState.projectId);
      if (initialState.bloggerName) setChannelBlogger(initialState.bloggerName);
      if (initialState.platform) setPlatform(initialState.platform);
      if (initialState.bloggerPageLink) setBloggerPageLink(initialState.bloggerPageLink);
      if (initialState.destination) setDestination(initialState.destination);
      if (initialState.comments) setComments(initialState.comments);
      if (initialState.slotsCount !== undefined) setSlotsCount(initialState.slotsCount);
      if (initialState.paidSlotsCount !== undefined) setPaidSlotsCount(initialState.paidSlotsCount);
      if (initialState.pricePerSlot !== undefined && Number(initialState.pricePerSlot) > 0) {
        setPricePerSlot(initialState.pricePerSlot);
      }
      if (initialState.paymentType === 'other' && initialState.totalAmount !== undefined && Number(initialState.totalAmount) > 0) {
        setOtherAmount(Number(initialState.totalAmount));
      }
      if (initialState.totalAmount !== undefined && Number(initialState.totalAmount) > 0) {
        setTotalAmount(initialState.totalAmount);
      } else if (initialState.slotsCount !== undefined && initialState.pricePerSlot !== undefined && Number(initialState.pricePerSlot) > 0) {
        setTotalAmount(Number(initialState.slotsCount) * Number(initialState.pricePerSlot));
      }
      if (initialState.paidAmount !== undefined && Number(initialState.paidAmount) > 0) {
        setPaidAmount(initialState.paidAmount);
      } else if (initialState.paidSlotsCount !== undefined && initialState.pricePerSlot !== undefined && Number(initialState.pricePerSlot) > 0) {
        setPaidAmount(Number(initialState.paidSlotsCount) * Number(initialState.pricePerSlot));
      }
      if (initialState.integrationId) {
        setCurrentIntegrationId(initialState.integrationId);
      }
      if (initialState.receipts && initialState.receipts.length > 0) {
        setReceipts(initialState.receipts);
      }
      if (initialState.commission !== undefined && Number(initialState.commission) > 0) {
        setCommission(Number(initialState.commission));
      }

      // Auto-fill any missing blogger data from database
      if (initialState.bloggerName) {
        populateBloggerData(initialState.bloggerName, initialState.projectId, {
          preserveGivenFields: true,
          given: initialState,
        });
      }
      
      if (onClearInitialState) {
        onClearInitialState();
      }
    }
  }, [initialState]);

  const [isMultiProject, setIsMultiProject] = useState<boolean>(false);
  const [slotProjects, setSlotProjects] = useState<{ [slotIndex: number]: string }>({});

  const [customizeSlots, setCustomizeSlots] = useState<boolean>(false);
  const [slotGroups, setSlotGroups] = useState<{ quantity: number; platform: 'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok'; format: string }[]>([]);
  const [receipts, setReceipts] = useState<string[]>([]);
  const [fileInputKey, setFileInputKey] = useState<number>(0);
  const [isCompressingReceipts, setIsCompressingReceipts] = useState<boolean>(false);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [pasteNotification, setPasteNotification] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isBloggerModalOpen, setIsBloggerModalOpen] = useState(false);
  const [bloggerSearch, setBloggerSearch] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<{ message: string; link?: string | null } | null>(null);
  const [createdReportResult, setCreatedReportResult] = useState<Report | null>(null);
  const [isCabinetCopied, setIsCabinetCopied] = useState(false);
  const [isToastCopied, setIsToastCopied] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Auto-dismiss paste notification after 3.5 seconds
  useEffect(() => {
    if (!pasteNotification) return;
    const timer = setTimeout(() => {
      setPasteNotification(null);
    }, 3500);
    return () => clearTimeout(timer);
  }, [pasteNotification]);

  // Extract all image files from DataTransfer (files or items from clipboard / drag-and-drop)
  const extractImagesFromDataTransfer = (data: DataTransfer | null): File[] => {
    if (!data) return [];
    const files: File[] = [];

    if (data.files && data.files.length > 0) {
      for (let i = 0; i < data.files.length; i++) {
        const file = data.files[i];
        if (file && file.type.startsWith('image/')) {
          files.push(file);
        }
      }
    }

    if (files.length === 0 && data.items && data.items.length > 0) {
      for (let i = 0; i < data.items.length; i++) {
        const item = data.items[i];
        if (item && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            files.push(file);
          }
        }
      }
    }

    return files;
  };

  // Reusable image processor for file input, drop zone, and clipboard paste
  const processImageFiles = useCallback(async (files: File[]) => {
    if (!files || files.length === 0) return 0;

    const nonImageFiles = files.filter(f => !f.type.startsWith('image/'));
    if (nonImageFiles.length > 0) {
      alert(
        lang === 'ru'
          ? 'Разрешены только фотографии (изображения). Файлы PDF и документы прикреплять нельзя.'
          : lang === 'uz'
            ? 'Faqat fotosuratlar (rasmlar) ruxsat etiladi. PDF va boshqa hujjatlarni biriktirish mumkin emas.'
            : 'Only photos (images) are allowed. PDF and other documents cannot be attached.'
      );
    }

    const imageFiles = files.filter(f => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      setFileInputKey(prev => prev + 1);
      return 0;
    }

    setIsCompressingReceipts(true);
    const newReceipts: string[] = [];

    for (const file of imageFiles) {
      if (file.size > 10 * 1024 * 1024) {
        alert(
          lang === 'ru'
            ? `Файл ${file.name || 'изображение'} превышает 10 МБ`
            : lang === 'uz'
              ? `${file.name || 'rasm'} fayl hajmi 10 MB dan oshmasligi kerak`
              : `File ${file.name || 'image'} exceeds 10 MB`
        );
        continue;
      }
      try {
        const compressed = await compressImage(file, 1200, 1200, 0.7);
        newReceipts.push(compressed);
      } catch (err) {
        console.error('Image compression failed:', err);
        const reader = new FileReader();
        const base64 = await new Promise<string>((resolve) => {
          reader.onloadend = () => resolve((reader.result as string) || '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(file);
        });
        if (base64 && base64.startsWith('data:image/')) {
          newReceipts.push(base64);
        }
      }
    }

    if (newReceipts.length > 0) {
      setReceipts(prev => [...prev, ...newReceipts]);
    }
    setIsCompressingReceipts(false);
    setFileInputKey(prev => prev + 1);
    return newReceipts.length;
  }, [lang]);

  // Global paste handler: allows adding receipts via Ctrl+V (Windows/Linux) or Cmd+V (macOS)
  useEffect(() => {
    if (createdReportResult) return;

    const handleGlobalPaste = async (e: ClipboardEvent) => {
      if (isBloggerModalOpen) return;

      const activeEl = document.activeElement;
      const isTextInput = activeEl && (
        activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        (activeEl as HTMLElement).isContentEditable
      );

      // If focused inside a text input and clipboard has plain text, let normal text paste proceed
      const textData = e.clipboardData?.getData('text/plain') || '';
      if (isTextInput && textData.trim().length > 0) {
        return;
      }

      const images = extractImagesFromDataTransfer(e.clipboardData);
      if (images.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        const count = await processImageFiles(images);
        if (count && count > 0) {
          setPasteNotification(
            lang === 'ru'
              ? `✓ Добавлено фото чека (${count}) из буфера обмена (Ctrl+V / ⌘V)`
              : lang === 'uz'
                ? `✓ Ctrl+V / ⌘V orqali (${count}) ta chek rasmi qo‘shildi`
                : `✓ Added receipt photo (${count}) from clipboard (Ctrl+V / ⌘V)`
          );
        }
      }
    };

    window.addEventListener('paste', handleGlobalPaste);
    return () => {
      window.removeEventListener('paste', handleGlobalPaste);
    };
  }, [createdReportResult, isBloggerModalOpen, lang, processImageFiles]);

  const existingBloggers = useMemo(() => {
    if (paymentType === 'remaining') {
      const list = integrations
        .filter((i) => {
          const unpaid = i.slotsCount > (i.paidSlotsCount || 0);
          if (projectId) {
            return String(i.projectId) === String(projectId) && unpaid && i.status !== 'completed';
          }
          return unpaid && i.status !== 'completed';
        })
        .map((i) => i.bloggerName?.trim())
        .filter(Boolean) as string[];

      return Array.from(new Set(list));
    }

    const nameMap = new Map<string, string>(); // cleanName -> bestDisplayName

    // 1. Integrations (high priority)
    integrations.forEach((i) => {
      if (!i.bloggerName) return;
      const raw = i.bloggerName.trim();
      if (!raw) return;
      const clean = raw.replace(/^[@#]/, '').toLowerCase();
      if (!nameMap.has(clean)) {
        nameMap.set(clean, raw);
      }
    });

    // 2. Reports
    (reports || []).forEach((r) => {
      if (!r.channelBlogger) return;
      const raw = r.channelBlogger.trim();
      if (!raw) return;
      const clean = raw.replace(/^[@#]/, '').toLowerCase();
      if (!nameMap.has(clean)) {
        nameMap.set(clean, raw);
      }
    });

    // 3. Blogger Requisites
    (bloggerRequisitesList || []).forEach((br) => {
      const raw = (br.bloggerName || br.channelName || '').trim();
      if (!raw) return;
      const clean = raw.replace(/^[@#]/, '').toLowerCase();
      if (!nameMap.has(clean)) {
        nameMap.set(clean, raw);
      }
    });

    return Array.from(nameMap.values()).sort((a, b) => a.localeCompare(b));
  }, [integrations, reports, bloggerRequisitesList, paymentType, projectId]);

  const filteredExistingBloggers = existingBloggers.filter(name =>
    name.toLowerCase().includes(bloggerSearch.toLowerCase())
  );
  const suggestions = channelBlogger.trim() !== ''
    ? existingBloggers.filter(name => name.toLowerCase().includes(channelBlogger.toLowerCase()))
    : existingBloggers;

  const activeIntegration = integrations.find(
    (i) =>
      String(i.projectId) === String(projectId) &&
      i.bloggerName.toLowerCase().replace(/[@#]/g, '').trim() === channelBlogger.toLowerCase().replace(/[@#]/g, '').trim() &&
      i.status !== 'completed'
  );

  const existingBloggerReports = useMemo(() => {
    if (!channelBlogger.trim() || paymentType === 'other') return [];
    const clean = channelBlogger.toLowerCase().replace(/^[@#]/, '').trim();
    const norm = clean.replace(/[@#\s_\-\.]+/g, '');
    return (reports || []).filter((r) => {
      if (!r.channelBlogger || r.paymentType === 'other') return false;
      const rClean = r.channelBlogger.toLowerCase().replace(/^[@#]/, '').trim();
      const rNorm = rClean.replace(/[@#\s_\-\.]+/g, '');
      const matchName = rClean === clean || rNorm === norm;
      if (!matchName) return false;
      if (projectId && r.projectId && String(r.projectId) !== String(projectId)) return false;
      if (platform && r.platform && r.platform !== platform) return false;
      return true;
    });
  }, [reports, channelBlogger, projectId, platform, paymentType]);

  useEffect(() => {
    if (activeIntegration?.bloggerPageLink && !bloggerPageLink) {
      setBloggerPageLink(activeIntegration.bloggerPageLink);
    }
  }, [activeIntegration]);

  const unpaidSlots = activeIntegration
    ? Math.max(0, activeIntegration.slotsCount - (activeIntegration.paidSlotsCount || 0))
    : 0;

  useEffect(() => {
    if (paymentType === 'remaining' && activeIntegration) {
      setPlatform(activeIntegration.platform);
      setPricePerSlot(activeIntegration.pricePerSlot);
      setDestination(activeIntegration.referralLink || '');
      setSlotsCount(0);
      const unpaid = Math.max(0, activeIntegration.slotsCount - (activeIntegration.paidSlotsCount || 0));
      setPaidSlotsCount(unpaid > 0 ? unpaid : 1);
    }
  }, [paymentType, activeIntegration]);

  useEffect(() => {
    if (paymentType === 'remaining') {
      if (pricePerSlot === '') {
        setTotalAmount('');
        setPaidAmount('');
      } else {
        const amt = paidSlotsCount * pricePerSlot;
        setTotalAmount(amt);
        setPaidAmount(amt);
      }
    }
  }, [paymentType, paidSlotsCount, pricePerSlot]);

  const getDefaultFormat = (plat?: string) => {
    if (plat === 'Instagram') return 'Stories';
    if (plat === 'Telegram') return 'Post';
    if (plat === 'YouTube') return 'Shorts';
    if (plat === 'TikTok') return 'VideoPost';
    return 'Post';
  };

  // Reset slots configuration customization if slotsCount changes
  useEffect(() => {
    setCustomizeSlots(false);
    setSlotGroups([]);
  }, [slotsCount]);



  // Sync slotsConfig size and platform/format with slotsCount and platform
  useEffect(() => {
    const effectivePlat = platform || 'Telegram';
    if (!customizeSlots) {
      const next: SlotConfig[] = [];
      for (let i = 0; i < slotsCount; i++) {
        next.push({
          platform: effectivePlat,
          format: getDefaultFormat(effectivePlat),
          projectId: isMultiProject ? (slotProjects[i] || null) : (projectId || null),
        });
      }
      setSlotsConfig(next);
    } else {
      setSlotsConfig((prev) => {
        const next = [...prev];
        if (next.length < slotsCount) {
          for (let i = next.length; i < slotsCount; i++) {
            next.push({
              platform: effectivePlat,
              format: getDefaultFormat(effectivePlat),
              projectId: isMultiProject ? (slotProjects[i] || null) : (projectId || null),
            });
          }
        } else if (next.length > slotsCount) {
          next.splice(slotsCount);
        }
        return next.map((s, idx) => ({
          ...s,
          projectId: isMultiProject ? (slotProjects[idx] || null) : (projectId || null),
        }));
      });
    }
  }, [slotsCount, platform, customizeSlots, isMultiProject, slotProjects, projectId]);

  const handlePricePerSlotChange = (newPrice: number | '') => {
    setPricePerSlot(newPrice);
    if (newPrice !== '' && Number(newPrice) > 0) setAmountError(null);
    if (newPrice === '') {
      setTotalAmount('');
      setPaidAmount('');
      return;
    }
    const p = Number(newPrice);
    const tot = cleanAmount(slotsCount * p);
    setTotalAmount(tot);
    if (paymentType === 'full') {
      setPaidAmount(tot);
    } else {
      setPaidAmount(cleanAmount(paidSlotsCount * p));
    }
  };

  const handleTotalAmountChange = (newTotal: number | '') => {
    setTotalAmount(newTotal);
    if (newTotal !== '' && Number(newTotal) > 0) setAmountError(null);
    if (newTotal === '') {
      setPricePerSlot('');
      setPaidAmount('');
      return;
    }
    const t = Number(newTotal);
    const computedPrice = slotsCount > 0 ? (t / slotsCount) : 0;
    const roundedPrice = Math.round(computedPrice * 100) / 100;
    setPricePerSlot(roundedPrice);
    if (paymentType === 'full' || paidSlotsCount === slotsCount) {
      setPaidAmount(t);
    } else {
      setPaidAmount(cleanAmount(paidSlotsCount * computedPrice));
    }
  };

  const handleSlotsCountChange = (newSlots: number) => {
    setSlotsCount(newSlots);
    if (pricePerSlot === '') {
      setTotalAmount('');
      setPaidAmount('');
      return;
    }
    const p = Number(pricePerSlot);
    const tot = cleanAmount(newSlots * p);
    setTotalAmount(tot);

    let nextPaidSlots = paidSlotsCount;
    if (paymentType === 'full') {
      nextPaidSlots = newSlots;
      setPaidSlotsCount(newSlots);
      setPaidAmount(tot);
    } else if (paidSlotsCount > newSlots) {
      nextPaidSlots = newSlots;
      setPaidSlotsCount(newSlots);
      setPaidAmount(cleanAmount(nextPaidSlots * p));
    } else {
      setPaidAmount(cleanAmount(nextPaidSlots * p));
    }
  };

  const handlePaidSlotsCountChange = (newPaidSlots: number) => {
    setPaidSlotsCount(newPaidSlots);
    if (pricePerSlot === '') {
      setPaidAmount('');
      return;
    }
    if ((paymentType === 'full' || newPaidSlots === slotsCount) && totalAmount !== '') {
      setPaidAmount(Number(totalAmount));
    } else {
      setPaidAmount(cleanAmount(newPaidSlots * Number(pricePerSlot)));
    }
  };

  // Ensure paid slots match when full payment or don't exceed total slots
  useEffect(() => {
    if (paymentType === 'full') {
      if (paidSlotsCount !== slotsCount) {
        setPaidSlotsCount(slotsCount);
      }
      if (pricePerSlot !== '' && Number(pricePerSlot) > 0) {
        setPaidAmount(cleanAmount(slotsCount * Number(pricePerSlot)));
      } else if (totalAmount !== '' && Number(totalAmount) > 0) {
        setPaidAmount(Number(totalAmount));
      }
    } else if (paidSlotsCount > slotsCount) {
      setPaidSlotsCount(slotsCount);
      if (pricePerSlot !== '') {
        setPaidAmount(cleanAmount(slotsCount * Number(pricePerSlot)));
      }
    }
  }, [paymentType, slotsCount, paidSlotsCount, pricePerSlot, totalAmount]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!paymentType) {
      setAmountError(lang === 'ru' ? 'Пожалуйста, выберите тип оплаты' : lang === 'uz' ? 'Iltimos, to‘lov turini tanlang' : 'Please select payment type');
      return;
    }

    if (paymentType === 'other') {
      if (otherAmount === '' || Number(otherAmount) <= 0) {
        setAmountError(lang === 'ru' ? 'Сумма не должна быть равна нулю' : lang === 'uz' ? 'Summa nolga teng bo‘lmasligi kerak' : 'Sum must not be equal to zero');
        return;
      }
      if (!destination.trim()) {
        setAmountError(lang === 'ru' ? 'Пожалуйста, укажите статью расходов' : lang === 'uz' ? 'Iltimos, xarajat moddasini kiriting' : 'Please specify expense destination');
        return;
      }
    } else {
      if (!platform) {
        setAmountError(lang === 'ru' ? 'Пожалуйста, выберите платформу' : lang === 'uz' ? 'Iltimos, platformani tanlang' : 'Please select platform');
        return;
      }
      if (!isMultiProject && !projectId) {
        setAmountError(lang === 'ru' ? 'Пожалуйста, выберите целевой проект' : lang === 'uz' ? 'Iltimos, maqsadli loyihani tanlang' : 'Please select target project');
        return;
      }
      if (pricePerSlot === '' || Number(pricePerSlot) <= 0) {
        setAmountError(lang === 'ru' ? 'Сумма не должна быть равна нулю' : lang === 'uz' ? 'Summa nolga teng bo‘lmasligi kerak' : 'Sum must not be equal to zero');
        return;
      }
      if (!channelBlogger.trim()) {
        setAmountError(lang === 'ru' ? 'Пожалуйста, укажите блогера или канал' : lang === 'uz' ? 'Iltimos, blogger yoki kanalni kiriting' : 'Please specify blogger or channel');
        return;
      }
      if (!bloggerPageLink.trim()) {
        setAmountError(lang === 'ru' ? 'Пожалуйста, укажите ссылку на страницу блогера' : lang === 'uz' ? 'Iltimos, blogger sahifasi havolasini kiriting' : 'Please provide blogger page link');
        return;
      }
    }
    setAmountError(null);
    if ((Boolean(currentIntegrationId) || userRole === 'financier') && receipts.length === 0) {
      setAmountError(
        lang === 'ru'
          ? 'Обязательно прикрепите фото чека, чтобы подтвердить оплату'
          : lang === 'uz'
            ? 'To‘lovni tasdiqlash uchun chek rasmini yuklash majburiy'
            : 'Receipt photo is required to submit payment'
      );
      return;
    }
    if (paymentType === 'other' && !destination.trim()) return;
    if (paymentType !== 'other' && ((!isMultiProject && !projectId) || !channelBlogger.trim() || !bloggerPageLink.trim())) return;

    if (paymentType !== 'other' && customizeSlots) {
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
    }

    if (paymentType !== 'other' && paymentType !== 'remaining' && existingBloggerReports.length > 0) {
      const lastRep = existingBloggerReports[0];
      const repCode = lastRep.formattedId || `#${lastRep.id}`;
      const creatorInfo = lastRep.createdBy ? ` (${lang === 'uz' ? 'yaratdi' : lang === 'en' ? 'by' : 'создал'}: ${lastRep.createdBy})` : '';
      const confirmDuplicateMsg = lang === 'ru'
        ? `Внимание! Для блогера "${channelBlogger}" в этом проекте уже есть отчет ${repCode} от ${lastRep.date} на сумму ${formatPrice(lastRep.totalAmount)} UZS${creatorInfo}.\n\nСоздание нового отчета прибавит слоты и сумму к существующей интеграции. Вы уверены, что хотите создать еще один отчет?`
        : lang === 'uz'
          ? `Diqqat! "${channelBlogger}" blogeri uchun ushbu loyihada ${repCode}-sonli hisobot (${lastRep.date}, ${formatPrice(lastRep.totalAmount)} UZS${creatorInfo}) allaqachon mavjud.\n\nYangi hisobot yaratish slotlar va summani mavjud integratsiyaga qo'shadi. Davom etishni xohlaysizmi?`
          : `Warning! A report ${repCode} (${lastRep.date}, ${formatPrice(lastRep.totalAmount)} UZS${creatorInfo}) already exists for "${channelBlogger}" in this project.\n\nCreating a new report will add slots and amount to the existing integration. Are you sure you want to proceed?`;
      if (!window.confirm(confirmDuplicateMsg)) {
        return;
      }
    }

    const linkedIntegration =
      !isMultiProject && currentIntegrationId
        ? integrations.find(
            (i) =>
              String(i.id) === String(currentIntegrationId) &&
              (!projectId || String(i.projectId) === String(projectId))
          )
        : undefined;
    const validIntegrationId = linkedIntegration ? String(linkedIntegration.id) : null;

    const payload: any = {
      date,
      destination: destination.trim(),
      comments,
      paymentType,
      commission: commission === '' ? 0 : Math.max(0, cleanAmount(commission)),
      receipt: receipts.length > 0 ? (receipts.length === 1 ? receipts[0] : JSON.stringify(receipts)) : null,
      receipts,
      lang,
      createdBy: currentUserName || currentUserEmail || undefined,
      ...(validIntegrationId ? { integrationId: validIntegrationId } : {})
    };

    if (paymentType === 'other') {
      payload.projectId = projectId || null;
      payload.amount = otherAmount === '' ? 0 : otherAmount;
      payload.channelBlogger = null;
      payload.bloggerPageLink = null;
      payload.platform = null;
      payload.slotsCount = null;
      payload.paidSlotsCount = null;
      payload.pricePerSlot = null;
      payload.slotsConfig = [];
    } else {
      payload.projectId = isMultiProject ? null : (projectId || null);
      payload.channelBlogger = channelBlogger;
      payload.bloggerPageLink = bloggerPageLink || null;
      payload.platform = platform;
      payload.slotsCount = slotsCount;
      payload.paidSlotsCount = paidSlotsCount;
      payload.pricePerSlot = pricePerSlot === '' ? 0 : pricePerSlot;
      payload.totalAmount = (totalAmount === '' || Number(totalAmount) <= 0)
        ? (pricePerSlot !== '' && Number(pricePerSlot) > 0 ? cleanAmount(slotsCount * Number(pricePerSlot)) : undefined)
        : cleanAmount(totalAmount);

      payload.paidAmount = (paymentType === 'full' && payload.totalAmount)
        ? payload.totalAmount
        : ((paidAmount === '' || Number(paidAmount) <= 0)
            ? (pricePerSlot !== '' && Number(pricePerSlot) > 0 ? cleanAmount(paidSlotsCount * Number(pricePerSlot)) : undefined)
            : cleanAmount(paidAmount));

      let finalSlotsConfig = slotsConfig;
      if (customizeSlots) {
        finalSlotsConfig = [];
        let slotIdx = 0;
        slotGroups.forEach(g => {
          for (let i = 0; i < g.quantity; i++) {
            finalSlotsConfig.push({
              platform: g.platform,
              format: g.format,
              projectId: isMultiProject ? (slotProjects[slotIdx] || null) : (projectId || null),
            });
            slotIdx++;
          }
        });
      } else {
        finalSlotsConfig = slotsConfig.map((s, idx) => ({
          ...s,
          projectId: isMultiProject ? (slotProjects[idx] || null) : (projectId || null),
        }));
      }
      payload.slotsConfig = finalSlotsConfig;
    }

    try {
      setIsSubmitting(true);
      const createdReport = await onAddReport(payload);

      // Resolve cabinet token: prefer response from backend, then fallback to project-matched current integration
      let effectiveCabinetToken = createdReport?.bloggerCabinetToken || null;
      if (!effectiveCabinetToken && validIntegrationId) {
        if (linkedIntegration?.bloggerCabinetToken) {
          effectiveCabinetToken = linkedIntegration.bloggerCabinetToken;
        }
      }

      if (createdReport) {
        setCreatedReportResult({
          ...createdReport,
          bloggerCabinetToken: effectiveCabinetToken || createdReport.bloggerCabinetToken
        });
      }

      // Flash Toast
      const toastSubject = paymentType === 'other' ? destination : channelBlogger;
      let cabinetLink: string | null = null;
      if (effectiveCabinetToken) {
        cabinetLink = getCabinetUrl(effectiveCabinetToken);
      }

      setSuccessToast({
        message: `${t.reportCreatedMsg} ${toastSubject}!`,
        link: cabinetLink
      });
      setTimeout(() => {
        setSuccessToast(null);
      }, 10000);

      // Reset inputs but preserve some logical constants
      setCurrentIntegrationId(null);
      setDestination('');
      setChannelBlogger('');
      setBloggerPageLink('');
      setSlotsCount(5);
      setPaidSlotsCount(3);
      setPricePerSlot('');
      setOtherAmount('');
      setCommission('');
      setTotalAmount('');
      setPaidAmount('');
      setComments('');
      setReceipts([]);
      setFileInputKey(prev => prev + 1);
      setPaymentType('');
      setProjectId('');
      setPlatform('');
    } catch (err: any) {
      console.error(err);
      const errorMessage = err?.message || String(err);
      setAmountError(errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className={`space-y-8 max-w-7xl mx-auto text-neutral-900 ${isWebApp ? 'p-0' : ''}`}>
      {/* View Header */}
      {!isWebApp && (
        <div className="hidden md:block border-b border-neutral-200 pb-5 text-left">
          <h2 className="text-xl font-black text-black tracking-tight">{t.miniAppReportsTitle}</h2>
          <p className="text-xs text-neutral-500">
            {t.miniAppReportsDesc}
          </p>
        </div>
      )}

      <div className="w-full">
        {/* Browser chrome wrapper */}
        <div className="w-full">
          <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden shadow-2xs">
            {/* Inner content area */}
            <div className={isWebApp ? 'w-full bg-white p-4' : 'p-6 text-left bg-neutral-50 min-h-[420px] flex flex-col justify-between'}>
              {/* Form Content */}
              <div className="space-y-3 w-full max-w-xl mx-auto">
                {createdReportResult ? (
                  <div className="bg-white border border-neutral-200 rounded-xl p-5 shadow-2xs text-center space-y-4">
                    <div className="w-10 h-10 rounded-full bg-black text-white flex items-center justify-center mx-auto shadow-sm">
                      <CheckCircle2 className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-black uppercase tracking-wider">
                        {lang === 'ru' ? 'Отчет отправлен!' : lang === 'uz' ? 'Hisobot yuborildi!' : 'Report Sent!'}
                      </h3>
                      <p className="text-[10px] text-neutral-500 mt-1">
                        {createdReportResult.paymentType === 'other'
                          ? (lang === 'ru' ? 'Прочие расходы сохранены в базе данных.' : lang === 'uz' ? 'Boshqa xarajatlar ma\'lumotlar bazasida saqlandi.' : 'Other expenses saved in database.')
                          : (lang === 'ru' ? `Отчет по покупке слотов у ${createdReportResult.channelBlogger} успешно обработан.` : lang === 'uz' ? `Blogger ${createdReportResult.channelBlogger} uchun slot xaridi hisoboti muvaffaqiyatli saqlandi.` : `Report for slots purchase from ${createdReportResult.channelBlogger} processed successfully.`)}
                      </p>
                    </div>

                    {/* Copyable Cabinet URL for blogger campaigns */}
                    {createdReportResult.bloggerCabinetToken && (
                      <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-lg text-left space-y-1.5">
                        <label className="block text-[8px] font-black text-neutral-400 uppercase tracking-wider">
                          {lang === 'ru' ? 'Ссылка на кабинет блогера:' : lang === 'uz' ? 'Blogger kabineti havolasi:' : 'Blogger Cabinet URL:'}
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            readOnly
                            value={getCabinetUrl(createdReportResult.bloggerCabinetToken)}
                            onClick={async (e) => {
                              const target = e.target as HTMLInputElement;
                              target.select();
                              const url = getCabinetUrl(createdReportResult.bloggerCabinetToken);
                              await copyToClipboard(url);
                              setIsCabinetCopied(true);
                              setTimeout(() => setIsCabinetCopied(false), 2000);
                            }}
                            className="flex-1 bg-white border border-neutral-200 rounded px-2 py-0.5 text-[9px] text-neutral-600 font-mono font-bold focus:outline-none select-all cursor-pointer"
                            title={lang === 'ru' ? 'Нажмите, чтобы скопировать' : lang === 'uz' ? 'Nusxalash uchun bosing' : 'Click to copy'}
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const url = getCabinetUrl(createdReportResult.bloggerCabinetToken);
                              await copyToClipboard(url);
                              setIsCabinetCopied(true);
                              setTimeout(() => setIsCabinetCopied(false), 2000);
                            }}
                            className={`px-2.5 py-0.5 rounded text-[9px] font-bold shrink-0 transition-all duration-150 flex items-center gap-1 cursor-pointer ${
                              isCabinetCopied
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                                : 'bg-black hover:bg-neutral-900 text-white'
                            }`}
                          >
                            {isCabinetCopied ? (
                              <>
                                <Check className="w-3 h-3 text-white" />
                                <span>{lang === 'ru' ? 'Скопировано!' : lang === 'uz' ? 'Nusxalandi!' : 'Copied!'}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3 text-white" />
                                <span>{lang === 'ru' ? 'Копия' : lang === 'uz' ? 'Nusxa' : 'Copy'}</span>
                              </>
                            )}
                          </button>
                        </div>
                        <p className="text-[8px] text-neutral-400">
                          {lang === 'ru' ? 'Перешлите эту ссылку блогеру для загрузки скриншотов / ссылок.' :
                            lang === 'uz' ? 'Bloggerga skrinshotlar / havolalarni yuklashi uchun ushbu havolani yuboring.' :
                              'Send this link to the blogger to upload screenshots / links.'}
                        </p>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setCreatedReportResult(null);
                        setCurrentIntegrationId(null);
                        setDestination('');
                        setChannelBlogger('');
                        setBloggerPageLink('');
                        setSlotsCount(5);
                        setPaidSlotsCount(3);
                        setPricePerSlot('');
                        setOtherAmount('');
                        setTotalAmount('');
                        setPaidAmount('');
                        setComments('');
                        setReceipts([]);
                        setPaymentType('');
                        setProjectId('');
                        setPlatform('');
                      }}
                      className="w-full py-2 bg-black hover:bg-neutral-900 text-white font-bold text-xs rounded-lg transition duration-150 shadow-xs"
                    >
                      {lang === 'ru' ? 'Создать новый отчет' : lang === 'uz' ? 'Yangi hisobot yaratish' : 'Create New Report'}
                    </button>
                  </div>
                ) : (
                  <div className="w-full bg-white border border-neutral-200 rounded-xl p-3.5 shadow-2xs">
                    <div className="flex items-center justify-between gap-2 mb-2.5 border-b border-neutral-100 pb-2">
                      <span className="text-[9px] uppercase font-bold text-black tracking-wider">
                        {t.reportForm}
                      </span>
                      <div className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-neutral-100 border border-neutral-200/80 rounded-lg text-[10px] text-neutral-600 font-medium">
                        <User className="w-3 h-3 text-neutral-500 shrink-0" />
                        <span>{t.creatingAsUser || 'Создает:'} <strong className="text-black font-bold">{currentUserName || currentUserEmail || 'Super Admin'}</strong></span>
                      </div>
                    </div>

                    {currentIntegrationId && existingBloggerReports.length === 0 && (
                      <div className="flex items-center justify-between p-2.5 bg-neutral-900 text-white rounded-xl text-[11px] mb-3">
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
                          <span>
                            {lang === 'ru' 
                              ? `Сделка блогера: ${channelBlogger || '—'} («Готов к оплате»). После создания отчёта статус сменится на «Оплачено / В работе».` 
                              : lang === 'uz'
                                ? `Bloger bitimi: ${channelBlogger || '—'} («To'lovga tayyor»). Hisobot yaratilgach «To'langan / Jarayonda» ga o'tadi.`
                                : `Deal for ${channelBlogger || '—'} ("Ready for payment"). After creating report, stage will advance to "Paid / In Progress".`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCurrentIntegrationId(null)}
                          className="text-neutral-400 hover:text-white font-bold ml-2 cursor-pointer"
                          title="Отвязать от сделки"
                        >
                          ✕
                        </button>
                      </div>
                    )}

                    {paymentType !== 'other' && paymentType !== 'remaining' && existingBloggerReports.length > 0 && (() => {
                      const lastRep = existingBloggerReports[0];
                      return (
                        <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-[11px] mb-3 space-y-1">
                          <div className="font-bold flex items-center gap-1.5 text-amber-800">
                            <span>⚠️</span>
                            <span>
                              {lang === 'ru'
                                ? `По блогеру ${channelBlogger} уже есть отчет ${lastRep.formattedId || `#${lastRep.id}`} в этом проекте!`
                                : lang === 'uz'
                                  ? `${channelBlogger} bo'yicha ushbu loyihada ${lastRep.formattedId || `#${lastRep.id}`} hisobot allaqachon mavjud!`
                                  : `Report ${lastRep.formattedId || `#${lastRep.id}`} already exists for ${channelBlogger} in this project!`}
                            </span>
                          </div>
                          <p className="text-[10px] text-amber-700 leading-relaxed">
                            {lang === 'ru'
                              ? `Дата: ${lastRep.date} • Слотов: ${lastRep.slotsCount || 1} • Сумма: ${formatPrice(lastRep.totalAmount)} UZS${lastRep.createdBy ? ` • Создал: ${lastRep.createdBy}` : ''}. Повторное создание отчета удвоит/суммирует слоты и бюджет в карточке интеграции.`
                              : lang === 'uz'
                                ? `Sana: ${lastRep.date} • Slotlar: ${lastRep.slotsCount || 1} • Summa: ${formatPrice(lastRep.totalAmount)} UZS${lastRep.createdBy ? ` • Yaratdi: ${lastRep.createdBy}` : ''}. Qayta hisobot yaratish integratsiya kartochkasida slot va summani qo'shib yuboradi.`
                                : `Date: ${lastRep.date} • Slots: ${lastRep.slotsCount || 1} • Total: ${formatPrice(lastRep.totalAmount)} UZS${lastRep.createdBy ? ` • Created by: ${lastRep.createdBy}` : ''}. Creating another report will sum slots and budget in the integration.`}
                          </p>
                        </div>
                      );
                    })()}

                    <form onSubmit={handleSubmit} className="space-y-3">
                      {/* Payment Type Selection */}
                      <div>
                        <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                          {t.paymentTypeLabel} *
                        </label>
                        <div className="grid grid-cols-2 gap-2 mb-1">
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentType('full');
                              setPaidSlotsCount(slotsCount);
                              if (pricePerSlot !== '' && Number(pricePerSlot) > 0) {
                                setPaidAmount(cleanAmount(slotsCount * Number(pricePerSlot)));
                              } else if (totalAmount !== '' && Number(totalAmount) > 0) {
                                setPaidAmount(Number(totalAmount));
                              }
                            }}
                            className={`py-2 rounded-lg border text-xs font-bold transition duration-100 cursor-pointer ${paymentType === 'full'
                                ? 'bg-black border-black text-white shadow-2xs'
                                : 'bg-white hover:bg-neutral-50 border-neutral-200 text-neutral-600'
                              }`}
                          >
                            {t.paymentFull}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentType('other');
                            }}
                            className={`py-2 rounded-lg border text-xs font-bold transition duration-100 cursor-pointer ${paymentType === 'other'
                                ? 'bg-black border-black text-white shadow-2xs'
                                : 'bg-white hover:bg-neutral-50 border-neutral-200 text-neutral-600'
                              }`}
                          >
                            {t.paymentOther}
                          </button>
                        </div>
                      </div>

                      {/* Date */}
                      <div>
                        <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                          {t.reportDateField} *
                        </label>
                        <input
                          type="date"
                          required
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-md text-[11px] focus:outline-none transition font-medium text-black"
                        />
                      </div>

                      {/* Project Select / Multi-project configurator */}
                      <div>
                        {paymentType !== 'other' && (
                          <div className="flex items-center justify-between mb-1">
                            <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide">
                              {t.targetProjectField} *
                            </label>
                          </div>
                        )}

                        {!isMultiProject ? (
                          <select
                            value={projectId}
                            required={paymentType !== 'other'}
                            onChange={(e) => handleProjectChange(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-md text-[11px] focus:outline-none transition font-medium text-black"
                          >
                            <option value="">
                              {paymentType === 'other'
                                ? (lang === 'ru' ? '(Необязательно) Выберите проект' : lang === 'uz' ? '(Ixtiyoriy) Loyihani tanlang' : '(Optional) Select Project')
                                : (lang === 'ru' ? 'Выберите проект *' : lang === 'uz' ? 'Loyihani tanlang *' : 'Select Project *')
                              }
                            </option>
                            {projects.map(p => (
                              <option key={p.id} value={p.id}>{p.name}</option>
                            ))}
                          </select>
                        ) : (
                          <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-lg space-y-2.5">
                            <p className="text-[9px] text-neutral-600 font-medium">
                              {lang === 'ru'
                                ? `Выберите проект для каждого из ${slotsCount} купленных слотов (цена слота: ${formatPrice(pricePerSlot === '' ? 0 : pricePerSlot)}):`
                                : lang === 'uz'
                                ? `Sotib olingan ${slotsCount} ta slotning har biri uchun loyihani tanlang (1 slot: ${formatPrice(pricePerSlot === '' ? 0 : pricePerSlot)}):`
                                : `Specify project for each of the ${slotsCount} slots (price/slot: ${formatPrice(pricePerSlot === '' ? 0 : pricePerSlot)}):`}
                            </p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                              {Array.from({ length: slotsCount }).map((_, idx) => {
                                const currentVal = slotProjects[idx] || '';
                                const unitPrice = pricePerSlot === '' ? 0 : pricePerSlot;
                                return (
                                  <div key={idx} className="p-2 bg-white border border-neutral-200 rounded-md flex flex-col gap-1 shadow-3xs">
                                    <div className="flex justify-between items-center text-[9px] font-bold">
                                      <span className="text-black">Слот #{idx + 1}</span>
                                      <span className="text-neutral-500">{formatPrice(unitPrice)}</span>
                                    </div>
                                    <select
                                      value={currentVal}
                                      onChange={(e) => {
                                        const newProj = e.target.value;
                                        setSlotProjects(prev => ({
                                          ...prev,
                                          [idx]: newProj,
                                        }));
                                      }}
                                      className="w-full px-2 py-1 bg-white border border-neutral-200 rounded text-[10px] font-medium text-black focus:outline-none focus:border-black"
                                    >
                                      <option value="">-- {lang === 'ru' ? 'Не распределен (Резерв)' : lang === 'uz' ? 'Taqsimlanmagan (Zahira)' : 'Unassigned (Reserve)'} --</option>
                                      {projects.map(p => (
                                        <option key={p.id} value={p.id}>{p.name}</option>
                                      ))}
                                    </select>
                                  </div>
                                );
                              })}
                            </div>

                            {/* Summary breakdown */}
                            <div className="p-2 bg-white border border-neutral-200 rounded-md text-[9px] space-y-1">
                              <span className="font-bold text-neutral-400 uppercase tracking-wider block">
                                {lang === 'ru' ? 'Итоговый бюджет по проектам:' : lang === 'uz' ? 'Loyihalar bo\'yicha yakuniy taqsimot:' : 'Budget per project:'}
                              </span>
                              {(() => {
                                const unitPrice = pricePerSlot === '' ? 0 : pricePerSlot;
                                const summary: { [name: string]: { slots: number; amount: number } } = {};
                                let reserveSlots = 0;

                                for (let i = 0; i < slotsCount; i++) {
                                  const pId = slotProjects[i];
                                  if (pId) {
                                    const projName = projects.find(p => String(p.id) === String(pId))?.name || `Project #${pId}`;
                                    if (!summary[projName]) {
                                      summary[projName] = { slots: 0, amount: 0 };
                                    }
                                    summary[projName].slots += 1;
                                    summary[projName].amount += unitPrice;
                                  } else {
                                    reserveSlots += 1;
                                  }
                                }

                                return (
                                  <div className="space-y-0.5 font-medium">
                                    {Object.entries(summary).map(([pName, data]) => (
                                      <div key={pName} className="flex justify-between items-center text-black">
                                        <span>{pName}: <strong>{data.slots} слотов</strong></span>
                                        <span className="font-bold">{formatPrice(data.amount)}</span>
                                      </div>
                                    ))}
                                    {reserveSlots > 0 && (
                                      <div className="flex justify-between items-center text-neutral-500 italic">
                                        <span>{lang === 'ru' ? 'Не распределено (Резерв)' : lang === 'uz' ? 'Zahira' : 'Reserve'}: <strong>{reserveSlots} слотов</strong></span>
                                        <span>{formatPrice(reserveSlots * unitPrice)}</span>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        )}
                      </div>

                      {paymentType === 'other' ? (
                        /* Fields for "Other" payment type */
                        <div className="space-y-4">
                          {/* Destination / Purpose */}
                          <div>
                            <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                              {t.purposeField} *
                            </label>
                            <input
                              type="text"
                              required
                              placeholder={lang === 'ru' ? 'например, Расходы на продакшн' : lang === 'uz' ? 'masalan, Ishlab chiqarish xarajatlari' : 'e.g. Production Expense'}
                              value={destination}
                              onChange={(e) => setDestination(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-md text-[11px] focus:outline-none transition font-medium text-black"
                            />
                          </div>

                          {/* Sum / Amount */}
                          <div>
                            <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                              {t.sumField} *
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              required
                              value={formatPrice(otherAmount)}
                              placeholder="0"
                              onFocus={(e) => {
                                if (e.target.value === '0') e.target.select();
                              }}
                              onChange={(e) => {
                                const val = parsePrice(e.target.value);
                                setOtherAmount(val);
                                if (val !== '' && Number(val) > 0) setAmountError(null);
                              }}
                              className={`w-full px-2.5 py-1 bg-white border rounded-md text-[11px] font-bold text-black focus:outline-none ${amountError ? 'border-red-500 ring-1 ring-red-500' : 'border-neutral-200 focus:border-black'}`}
                            />
                            {amountError && (
                              <p className="text-red-600 text-[11px] font-extrabold mt-1 animate-in fade-in">
                                {amountError}
                              </p>
                            )}
                          </div>

                          {/* Bank Commission for "other" */}
                          <div className="bg-neutral-50 border border-neutral-200/80 rounded-lg p-2.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-wide">
                                {lang === 'ru' ? 'Комиссия банка (UZS)' : lang === 'uz' ? 'Bank komissiyasi (UZS)' : 'Bank Commission (UZS)'}
                              </label>
                              <div className="flex items-center gap-1">
                                {[
                                  { label: '0', value: 0 },
                                  { label: '+0.5%', value: Math.round((Number(otherAmount) || 0) * 0.005) },
                                  { label: '+1%', value: Math.round((Number(otherAmount) || 0) * 0.01) },
                                ].map((preset) => (
                                  <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => setCommission(preset.value === 0 ? '' : preset.value)}
                                    className="px-1.5 py-0.5 rounded bg-white hover:bg-neutral-100 border border-neutral-200 text-[9px] font-bold text-neutral-700 cursor-pointer"
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={commission === '' ? '' : formatPrice(commission)}
                              placeholder="0"
                              onChange={(e) => {
                                const val = parsePrice(e.target.value);
                                setCommission(val === '' ? '' : Math.max(0, Number(val)));
                              }}
                              className="w-full px-2.5 py-1 bg-white border border-neutral-200 focus:border-black rounded-md text-[11px] font-bold text-black focus:outline-none"
                            />
                            {(Number(otherAmount) > 0 || Number(commission) > 0) && (
                              <div className="flex items-center justify-between text-[10px] pt-1 border-t border-neutral-200/70">
                                <span className="text-neutral-500 font-semibold">
                                  {lang === 'ru' ? 'Итого с комиссией:' : lang === 'uz' ? 'Komissiya bilan jami:' : 'Total w/ commission:'}
                                </span>
                                <span className="font-black text-black tabular-nums">
                                  {formatPrice((Number(otherAmount) || 0) + (Number(commission) || 0))} UZS
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        /* Fields for standard blogger campaign payment types */
                        <>
                          {/* Blogger Type Selection */}
                          {paymentType !== 'remaining' && (
                            <div>
                              <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                                {lang === 'ru' ? 'Тип блогера' : lang === 'uz' ? 'Blogger turi' : 'Blogger Type'} *
                              </label>
                              <div className="grid grid-cols-2 gap-1.5 mb-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBloggerType('existing');
                                    setChannelBlogger('');
                                    setCurrentIntegrationId(null);
                                  }}
                                  className={`py-1 rounded-lg border text-[9px] font-bold transition duration-100 ${bloggerType === 'existing'
                                      ? 'bg-black border-black text-white'
                                      : 'bg-white hover:bg-neutral-50 border-neutral-200 text-neutral-600'
                                    }`}
                                >
                                  {lang === 'ru' ? 'Существующий' : lang === 'uz' ? 'Mavjud' : 'Existing'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBloggerType('new');
                                    setChannelBlogger('');
                                    setCurrentIntegrationId(null);
                                  }}
                                  className={`py-1 rounded-lg border text-[9px] font-bold transition duration-100 ${bloggerType === 'new'
                                      ? 'bg-black border-black text-white'
                                      : 'bg-white hover:bg-neutral-50 border-neutral-200 text-neutral-600'
                                    }`}
                                >
                                  {lang === 'ru' ? 'Новый' : lang === 'uz' ? 'Yangi' : 'New'}
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Blogger Input with Auto-Suggestions */}
                          <div>
                            <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                              {t.bloggerColumn} *
                            </label>
                            <div className="relative">
                              {bloggerType === 'existing' ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBloggerSearch('');
                                      setIsBloggerModalOpen(true);
                                    }}
                                    className="w-full text-left px-2.5 py-1.5 bg-white border border-neutral-200 focus-within:border-black rounded-md text-[11px] font-medium text-black flex justify-between items-center cursor-pointer"
                                  >
                                    <span className={channelBlogger ? 'text-black' : 'text-neutral-400'}>
                                      {channelBlogger || (lang === 'ru' ? 'Выберите блогера...' : lang === 'uz' ? 'Bloggeri tanlang...' : 'Select blogger...')}
                                    </span>
                                    <ChevronDown className="w-3.5 h-3.5 text-neutral-400" />
                                  </button>
                                  <input type="hidden" required value={channelBlogger} />
                                </>
                              ) : (
                                <>
                                  <input
                                    type="text"
                                    required
                                    placeholder="e.g. @tech_geek_tg"
                                    value={channelBlogger}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setChannelBlogger(val);
                                      if (currentIntegrationId) {
                                        const linked = integrations.find(i => String(i.id) === String(currentIntegrationId));
                                        const cleanVal = val.replace(/[@#\s_\-.]+/g, '').toLowerCase();
                                        const cleanLinked = (linked?.bloggerName || '').replace(/[@#\s_\-.]+/g, '').toLowerCase();
                                        if (!linked || (cleanVal && cleanLinked && cleanVal !== cleanLinked) || !cleanVal) {
                                          setCurrentIntegrationId(null);
                                        }
                                      }
                                    }}
                                    className="w-full px-2.5 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-md text-[11px] focus:outline-none transition font-medium text-black"
                                  />
                                  {channelBlogger.trim().length >= 2 && (() => {
                                    const match = existingBloggers.find(name => 
                                      name.replace(/^[@#]/, '').toLowerCase() === channelBlogger.replace(/^[@#]/, '').toLowerCase()
                                    );
                                    if (!match) return null;
                                    return (
                                      <div className="mt-1.5 p-2 bg-neutral-50 border border-neutral-200 rounded-lg flex items-center justify-between text-[10px]">
                                        <span className="text-neutral-700">
                                          {lang === 'ru' ? 'Найден в базе:' : lang === 'uz' ? 'Bazada topildi:' : 'Found in DB:'}{' '}
                                          <strong className="text-black">{match}</strong>
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setBloggerType('existing');
                                            handleSelectBlogger(match);
                                          }}
                                          className="px-2 py-0.5 bg-black text-white rounded text-[9px] font-bold hover:bg-neutral-800 transition cursor-pointer"
                                        >
                                          {lang === 'ru' ? 'Подставить данные' : lang === 'uz' ? 'Ma\'lumotlarni to\'ldirish' : 'Auto-fill'}
                                        </button>
                                      </div>
                                    );
                                  })()}
                                </>
                              )}
                            </div>
                          </div>

                          {/* Blogger Page Link */}
                          <div>
                            <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                              {t.bloggerPageLinkLabel || (lang === 'ru' ? 'Ссылка на страницу блогера *' : lang === 'uz' ? 'Blogger sahifasi havolasi *' : 'Blogger Page Link *')}
                            </label>
                            <input
                              type="url"
                              required
                              placeholder={lang === 'ru' ? 'например, https://instagram.com/profile' : lang === 'uz' ? 'masalan, https://instagram.com/profile' : 'e.g. https://instagram.com/profile'}
                              value={bloggerPageLink}
                              onChange={(e) => setBloggerPageLink(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-md text-[11px] focus:outline-none transition font-medium text-black"
                            />
                          </div>

                          {/* Referral Link */}
                          <div>
                            <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                              {t.referralLinkField}
                            </label>
                            <input
                              type="text"
                              disabled={paymentType === 'remaining'}
                              placeholder="Ссылка от bulink.io"
                              value={destination}
                              onChange={(e) => setDestination(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-md text-[11px] focus:outline-none transition font-medium text-black disabled:bg-neutral-50 disabled:text-neutral-500 disabled:cursor-not-allowed"
                            />
                          </div>

                          {/* Platform Selector */}
                          <div>
                            <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                              {t.platformColumn} *
                            </label>
                            <select
                              value={platform}
                              required
                              disabled={paymentType === 'remaining'}
                              onChange={(e) => setPlatform(e.target.value as any)}
                              className="w-full px-2.5 py-1.5 bg-white border border-neutral-200 focus:border-black rounded-md text-[11px] focus:outline-none transition font-medium text-black disabled:bg-neutral-50 disabled:text-neutral-500 disabled:cursor-not-allowed"
                            >
                              <option value="">
                                {lang === 'ru' ? 'Выберите платформу *' : lang === 'uz' ? 'Platformani tanlang *' : 'Select Platform *'}
                              </option>
                              {(['Telegram', 'Instagram', 'YouTube', 'MAX', 'TikTok'] as const).map((plat) => (
                                <option
                                  key={plat}
                                  value={plat}
                                >
                                  {plat}
                                </option>
                              ))}
                            </select>
                          </div>

                          {paymentType === 'remaining' ? (
                            <div className="bg-neutral-50 p-2.5 rounded-lg border border-neutral-200 text-left space-y-2">
                              <div className="grid grid-cols-2 gap-2 text-[10px] border-b border-neutral-200 pb-1.5">
                                <div>
                                  <span className="text-neutral-400 font-bold uppercase tracking-wider text-[8px]">{lang === 'ru' ? 'Всего слотов:' : (lang === 'uz' ? 'Jami slotlar:' : 'Total Slots:')}</span>
                                  <div className="font-bold text-black text-xs mt-0.5">{activeIntegration?.slotsCount ?? 0}</div>
                                </div>
                                <div>
                                  <span className="text-neutral-400 font-bold uppercase tracking-wider text-[8px]">{lang === 'ru' ? 'Уже оплачено:' : (lang === 'uz' ? 'To‘langan:' : 'Already Paid:')}</span>
                                  <div className="font-bold text-black text-xs mt-0.5">{activeIntegration?.paidSlotsCount ?? 0}</div>
                                </div>
                              </div>
                              <div className="flex justify-between items-center">
                                <label className="block text-[9px] font-bold text-neutral-600 uppercase tracking-wide">
                                  {lang === 'ru' ? 'Доплатить за слотов:' : (lang === 'uz' ? 'Qo‘shimcha to‘lanadigan slotlar:' : 'Pay for remaining slots:')} *
                                </label>
                                <div className="w-24">
                                  <StepperInput
                                    value={paidSlotsCount}
                                    min={1}
                                    max={unpaidSlots}
                                    onChange={(val) => setPaidSlotsCount(val)}
                                  />
                                </div>
                              </div>
                            </div>
                          ) : (
                            <>
                              {/* Reactive Grid: Slots */}
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                                    {t.slotsCountField} *
                                  </label>
                                  <StepperInput
                                    value={slotsCount}
                                    min={1}
                                    onChange={(val) => handleSlotsCountChange(val)}
                                  />
                                </div>
                                <div>
                                  <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                                    {t.paidSuffix} *
                                  </label>
                                  <StepperInput
                                    value={paidSlotsCount}
                                    min={0}
                                    max={slotsCount}
                                    disabled={paymentType === 'full'}
                                    onChange={(val) => handlePaidSlotsCountChange(val)}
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
                                <div className="bg-neutral-50 p-2.5 rounded-lg border border-neutral-200 text-left space-y-2">
                                  <div className="flex justify-between items-center border-b border-neutral-200 pb-1">
                                    <label className="block text-[8px] font-black text-neutral-500 uppercase tracking-wider truncate">
                                      {t.configureSlotsTitle}
                                    </label>
                                    <span className="text-[9px] font-bold text-neutral-400 shrink-0 ml-2">
                                      {slotGroups.reduce((acc, g) => acc + g.quantity, 0)} / {slotsCount}
                                    </span>
                                  </div>

                                  <div className="space-y-1.5 max-h-[160px] overflow-y-auto pr-1">
                                    {slotGroups.map((group, index) => (
                                      <div key={index} className="flex items-center gap-1.5 p-1 bg-white border border-neutral-150 rounded text-[10px]">
                                        {/* Quantity select instead of typing */}
                                        <select
                                          value={group.quantity}
                                          onChange={(e) => {
                                            const val = Number(e.target.value);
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
                                          className="bg-neutral-50 border border-neutral-200 rounded px-1.5 py-0.5 text-[9px] font-bold text-black focus:outline-none"
                                        >
                                          {Array.from({ length: slotsCount }, (_, i) => i + 1).map(num => (
                                            <option key={num} value={num}>{num}</option>
                                          ))}
                                        </select>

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
                                          className="bg-neutral-50 border border-neutral-200 rounded px-1 py-0.5 text-[9px] font-bold text-black focus:outline-none"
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
                                          className="bg-neutral-50 border border-neutral-200 rounded px-1 py-0.5 text-[9px] font-bold text-black focus:outline-none flex-1 min-w-[70px] truncate"
                                        >
                                          {group.platform === 'Instagram' && (
                                            <>
                                              <option value="Stories">Stories</option>
                                              <option value="Reels">Reels</option>
                                              <option value="VideoBadge">{lang === 'ru' ? 'Плашка на видео' : lang === 'uz' ? 'Videodagi plashka' : 'Video badge'}</option>
                                            </>
                                          )}
                                          {group.platform === 'Telegram' && (
                                            <>
                                              <option value="Post">Post</option>
                                              <option value="Stories">Stories</option>
                                            </>
                                          )}
                                          {group.platform === 'YouTube' && (
                                            <>
                                              <option value="Shorts">Shorts</option>
                                              <option value="Integration">Integration</option>
                                            </>
                                          )}
                                          {group.platform === 'MAX' && (
                                            <>
                                              <option value="Post">Post</option>
                                            </>
                                          )}
                                          {group.platform === 'TikTok' && (
                                            <>
                                              <option value="VideoPost">{lang === 'ru' ? 'Видео-Пост' : lang === 'uz' ? 'Video-Post' : 'Video Post'}</option>
                                            </>
                                          )}
                                        </select>

                                        {/* Delete group button */}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSlotGroups(slotGroups.filter((_, idx) => idx !== index));
                                          }}
                                          className="text-red-500 hover:bg-neutral-100 p-1 rounded text-[9px] font-bold shrink-0"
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
                                    className="w-full py-1 text-[9px] font-extrabold text-neutral-600 hover:text-black border border-dashed border-neutral-300 rounded hover:border-neutral-400 bg-white transition"
                                  >
                                    + {lang === 'ru' ? 'Добавить группу слотов' : lang === 'uz' ? 'Slotlar guruhini qo‘shish' : 'Add Slot Group'}
                                  </button>
                                </div>
                              )}
                            </>
                          )}

                          {/* Price per slot */}
                          <div>
                            <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                              {t.pricePerSlotField} *
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              required
                              disabled={paymentType === 'remaining'}
                              value={formatPrice(pricePerSlot)}
                              placeholder="0"
                              onFocus={(e) => {
                                if (e.target.value === '0') e.target.select();
                              }}
                              onChange={(e) => {
                                const val = parsePrice(e.target.value);
                                handlePricePerSlotChange(val);
                                if (val !== '' && Number(val) > 0) setAmountError(null);
                              }}
                              className={`w-full px-2.5 py-1 bg-white border rounded-md text-[11px] font-bold text-black focus:outline-none disabled:bg-neutral-50 disabled:text-neutral-500 disabled:cursor-not-allowed ${amountError ? 'border-red-500 ring-1 ring-red-500' : 'border-neutral-200 focus:border-black'}`}
                            />
                            {amountError && (
                              <p className="text-red-600 text-[11px] font-extrabold mt-1 animate-in fade-in">
                                {amountError}
                              </p>
                            )}
                          </div>

                          {paymentType === 'remaining' ? (
                            <div className="pt-1 border-t border-neutral-100">
                              <label className="block text-[8px] font-bold text-neutral-400 uppercase tracking-wide mb-0.5">
                                {lang === 'ru' ? 'Сумма доплаты' : (lang === 'uz' ? 'Qo‘shimcha to‘lov summasi' : 'Payment Amount')}
                              </label>
                              <input
                                type="text"
                                disabled
                                value={pricePerSlot === '' ? '' : formatPrice(cleanAmount(paidSlotsCount * pricePerSlot))}
                                placeholder="0"
                                className="w-full px-2 py-1.5 bg-neutral-50 border border-neutral-200 rounded-md text-[11px] font-bold text-black text-center select-none"
                              />
                            </div>
                          ) : (
                            /* Calculated Sums Grid */
                            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-neutral-100">
                              <div>
                                <label className="block text-[8px] font-bold text-neutral-400 uppercase tracking-wide mb-0.5">
                                  {t.prepaidField}
                                </label>
                                <input
                                  type="text"
                                  disabled
                                  value={paidAmount === '' ? '' : formatPrice(paidAmount)}
                                  placeholder="0"
                                  className="w-full px-2 py-1.5 bg-neutral-50 border border-neutral-200 rounded-md text-[11px] font-bold text-black text-center select-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[8px] font-bold text-neutral-400 uppercase tracking-wide mb-0.5">
                                  {t.totalSumField}
                                </label>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  required
                                  value={formatPrice(totalAmount)}
                                  placeholder="0"
                                  onFocus={(e) => {
                                    if (e.target.value === '0') e.target.select();
                                  }}
                                  onChange={(e) => {
                                    const val = parsePrice(e.target.value);
                                    handleTotalAmountChange(val);
                                  }}
                                  className="w-full px-2 py-1.5 bg-white border border-neutral-200 rounded-md text-[11px] font-bold text-black text-center focus:outline-none focus:border-black"
                                />
                              </div>
                            </div>
                          )}

                          {/* Bank Commission for Integration Payment */}
                          <div className="bg-neutral-50 border border-neutral-200/80 rounded-lg p-2.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-wide">
                                {lang === 'ru' ? 'Комиссия банка (UZS)' : lang === 'uz' ? 'Bank komissiyasi (UZS)' : 'Bank Commission (UZS)'}
                              </label>
                              {(() => {
                                const baseForFee =
                                  paymentType === 'remaining'
                                    ? cleanAmount(paidSlotsCount * (Number(pricePerSlot) || 0))
                                    : (Number(paidAmount) || Number(totalAmount) || 0);
                                return (
                                  <div className="flex items-center gap-1">
                                    {[
                                      { label: '0', value: 0 },
                                      { label: '+0.5%', value: Math.round(baseForFee * 0.005) },
                                      { label: '+1%', value: Math.round(baseForFee * 0.01) },
                                    ].map((preset) => (
                                      <button
                                        key={preset.label}
                                        type="button"
                                        onClick={() => setCommission(preset.value === 0 ? '' : preset.value)}
                                        className="px-1.5 py-0.5 rounded bg-white hover:bg-neutral-100 border border-neutral-200 text-[9px] font-bold text-neutral-700 cursor-pointer"
                                      >
                                        {preset.label}
                                      </button>
                                    ))}
                                  </div>
                                );
                              })()}
                            </div>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={commission === '' ? '' : formatPrice(commission)}
                              placeholder="0"
                              onChange={(e) => {
                                const val = parsePrice(e.target.value);
                                setCommission(val === '' ? '' : Math.max(0, Number(val)));
                              }}
                              className="w-full px-2.5 py-1 bg-white border border-neutral-200 focus:border-black rounded-md text-[11px] font-bold text-black focus:outline-none"
                            />
                            {Number(commission) > 0 && (
                              <div className="flex items-center justify-between text-[10px] pt-1 border-t border-neutral-200/70">
                                <span className="text-neutral-500 font-semibold">
                                  {lang === 'ru' ? 'Итого с комиссией:' : lang === 'uz' ? 'Komissiya bilan jami:' : 'Total w/ commission:'}
                                </span>
                                <span className="font-black text-black tabular-nums">
                                  {formatPrice(
                                    (paymentType === 'remaining'
                                      ? cleanAmount(paidSlotsCount * (Number(pricePerSlot) || 0))
                                      : (Number(totalAmount) || 0)) + (Number(commission) || 0)
                                  )} UZS
                                </span>
                              </div>
                            )}
                          </div>
                        </>
                      )}

                      {/* Comments */}
                      <div>
                        <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide mb-1">
                          {t.campaignDescField}
                        </label>
                        <textarea
                          placeholder="Additional notes..."
                          value={comments}
                          onChange={(e) => setComments(e.target.value)}
                          rows={2}
                          className="w-full px-2.5 py-1 bg-white border border-neutral-200 focus:bg-white rounded-md text-[11px] focus:outline-none focus:border-black text-black"
                        />
                      </div>

                      {/* Attachment: Screenshot/Receipt */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wide">
                            {lang === 'ru' 
                              ? (receipts.length > 0 ? `Прикреплено чеков: ${receipts.length}` : 'Прикрепить чеки / скриншоты') 
                              : lang === 'uz' 
                                ? (receipts.length > 0 ? `Biriktirilgan cheklar: ${receipts.length}` : 'Cheklar / skrinshotlar biriktirish') 
                                : (receipts.length > 0 ? `Attached receipts: ${receipts.length}` : 'Attach receipts / screenshots')}
                          </label>
                          {receipts.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setReceipts([]);
                                setFileInputKey(prev => prev + 1);
                              }}
                              className="text-[9px] text-red-500 hover:text-red-700 font-bold hover:underline transition cursor-pointer"
                            >
                              {lang === 'ru' ? 'Очистить все' : lang === 'uz' ? 'Barchasini tozalash' : 'Clear all'}
                            </button>
                          )}
                        </div>

                        {/* Paste Notification Banner */}
                        {pasteNotification && (
                          <div className="mb-2 flex items-center justify-between gap-2 p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-[11px] font-bold animate-in fade-in">
                            <div className="flex items-center gap-1.5">
                              <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>{pasteNotification}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setPasteNotification(null)}
                              className="text-emerald-500 hover:text-emerald-800 text-xs font-bold leading-none cursor-pointer"
                            >
                              ✕
                            </button>
                          </div>
                        )}

                        {/* Drop and Paste Area (shown when no receipts attached yet) */}
                        {receipts.length === 0 && (
                          <div
                            tabIndex={0}
                            role="button"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                fileInputRef.current?.click();
                              }
                            }}
                            onClick={() => fileInputRef.current?.click()}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setIsDraggingOver(true);
                            }}
                            onDragEnter={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setIsDraggingOver(true);
                            }}
                            onDragLeave={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setIsDraggingOver(false);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setIsDraggingOver(false);
                              const files = extractImagesFromDataTransfer(e.dataTransfer);
                              if (files.length > 0) {
                                processImageFiles(files);
                              }
                            }}
                            className={`w-full p-4 rounded-xl border-2 border-dashed transition-all duration-150 cursor-pointer text-center select-none ${
                              isDraggingOver
                                ? 'border-black bg-neutral-100 scale-[1.005]'
                                : 'border-neutral-300 hover:border-black bg-white hover:bg-neutral-50/70 shadow-2xs'
                            }`}
                          >
                            <input
                              ref={fileInputRef}
                              type="file"
                              multiple
                              key={fileInputKey}
                              accept="image/*,image/jpeg,image/png,image/webp,image/heic,image/heif"
                              onChange={(e) => {
                                const files = Array.from(e.target.files || []);
                                processImageFiles(files);
                              }}
                              className="hidden"
                            />

                            <div className="flex flex-col items-center justify-center gap-1.5">
                              <div className="w-9 h-9 rounded-full bg-neutral-100 border border-neutral-200/80 flex items-center justify-center text-neutral-600">
                                <Upload className="w-4 h-4" />
                              </div>

                              <div>
                                <p className="text-xs font-bold text-neutral-900">
                                  {lang === 'ru' 
                                    ? 'Нажмите для выбора фото чека или перетащите файл' 
                                    : lang === 'uz' 
                                      ? 'Chek rasmini tanlash uchun bosing yoki faylni bu yerga torting' 
                                      : 'Click to choose receipt photo or drag and drop'}
                                </p>

                                <div className="mt-1.5 inline-flex items-center justify-center flex-wrap gap-1 text-[10px] text-neutral-600 font-medium">
                                  <span>{lang === 'ru' ? 'Или вставьте фото чек через' : lang === 'uz' ? 'Yoki chek rasmini qo‘ying:' : 'Or paste receipt photo via'}</span>
                                  <kbd className="px-1.5 py-0.5 bg-neutral-100 border border-neutral-300 rounded text-[9px] font-mono font-bold text-neutral-800 shadow-2xs">Ctrl + V</kbd>
                                  <span className="text-neutral-400">/</span>
                                  <kbd className="px-1.5 py-0.5 bg-neutral-100 border border-neutral-300 rounded text-[9px] font-mono font-bold text-neutral-800 shadow-2xs">⌘V</kbd>
                                </div>
                              </div>

                              <span className="text-[9px] text-neutral-400 font-medium mt-0.5">
                                PNG, JPG, JPEG, WEBP, HEIC (до 10 МБ)
                              </span>
                            </div>
                          </div>
                        )}

                        {/* Loading / Compressing indicator */}
                        {isCompressingReceipts && (
                          <div className="mt-2 flex items-center gap-2 p-2 bg-neutral-100 rounded-lg text-xs font-bold text-neutral-600 animate-pulse">
                            <span>⏳</span>
                            <span>
                              {lang === 'ru' ? 'Обработка фото чеков...' : lang === 'uz' ? 'Chek rasmlari qayta ishlanmoqda...' : 'Processing receipt photos...'}
                            </span>
                          </div>
                        )}

                        {/* Thumbnails grid when receipts are attached */}
                        {receipts.length > 0 && (
                          <div 
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setIsDraggingOver(true);
                            }}
                            onDragEnter={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setIsDraggingOver(true);
                            }}
                            onDragLeave={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setIsDraggingOver(false);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setIsDraggingOver(false);
                              const files = extractImagesFromDataTransfer(e.dataTransfer);
                              if (files.length > 0) {
                                processImageFiles(files);
                              }
                            }}
                            className={`p-2.5 bg-neutral-50 rounded-xl border transition-all duration-150 ${
                              isDraggingOver ? 'border-black bg-neutral-100' : 'border-neutral-200'
                            }`}
                          >
                            <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                              {receipts.map((r, idx) => (
                                <div key={idx} className="relative group aspect-square rounded-lg border border-neutral-200 overflow-hidden bg-white shadow-2xs">
                                  {r.startsWith('data:image/') && (
                                    <img 
                                      src={r} 
                                      alt={`Receipt ${idx + 1}`} 
                                      className="w-full h-full object-cover cursor-pointer hover:opacity-90 transition"
                                      onClick={() => {
                                        const w = window.open();
                                        if (w) w.document.write(`<img src="${r}" style="max-width:100%; height:auto;" />`);
                                      }}
                                      title={lang === 'ru' ? 'Нажмите для увеличения' : lang === 'uz' ? 'Kattalashtirish uchun bosing' : 'Click to enlarge'}
                                    />
                                  )}
                                  <div className="absolute bottom-1 left-1 bg-black/60 text-white text-[8px] font-black px-1.5 py-0.5 rounded backdrop-blur-xs pointer-events-none">
                                    {idx + 1}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setReceipts(prev => prev.filter((_, i) => i !== idx))}
                                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center text-[10px] font-black shadow-md transition cursor-pointer"
                                    title={lang === 'ru' ? 'Удалить этот чек' : lang === 'uz' ? 'Ushbu chekni o‘chirish' : 'Remove this receipt'}
                                  >
                                    ✕
                                  </button>
                                </div>
                              ))}

                              {/* Add more button */}
                              <label className="aspect-square rounded-lg border-2 border-dashed border-neutral-300 hover:border-black bg-white hover:bg-neutral-100 flex flex-col items-center justify-center cursor-pointer transition p-1 text-center group">
                                <span className="text-base font-bold text-neutral-400 group-hover:text-black leading-none mb-0.5">+</span>
                                <span className="text-[8px] font-bold text-neutral-500 group-hover:text-black leading-tight">
                                  {lang === 'ru' ? 'Еще фото' : lang === 'uz' ? 'Yana rasm' : 'Add more'}
                                </span>
                                <input
                                  type="file"
                                  multiple
                                  key={`add-more-${fileInputKey}`}
                                  accept="image/*,image/jpeg,image/png,image/webp,image/heic,image/heif"
                                  onChange={(e) => {
                                    const files = Array.from(e.target.files || []);
                                    processImageFiles(files);
                                  }}
                                  className="hidden"
                                />
                              </label>
                            </div>

                            {/* Helpful Hint */}
                            <div className="mt-2 pt-2 border-t border-neutral-200/60 flex items-center justify-between text-[9px] text-neutral-500 font-medium">
                              <span className="flex items-center gap-1">
                                <span>💡</span>
                                <span>
                                  {lang === 'ru' 
                                    ? 'Можно вставить еще фото через Ctrl + V / ⌘V' 
                                    : lang === 'uz' 
                                      ? 'Yana rasmlarni Ctrl + V / ⌘V orqali qo‘shish mumkin' 
                                      : 'You can paste more photos using Ctrl + V / ⌘V'}
                                </span>
                              </span>
                              <span className="text-neutral-400 font-mono text-[8px]">
                                {receipts.length} {lang === 'ru' ? 'шт.' : 'items'}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Submit inside TG Mini App */}
                      {amountError && (
                        <div className="p-2 bg-red-50 border border-red-200 rounded-lg text-red-600 text-[11px] font-bold text-center flex items-center justify-center gap-1.5 animate-in fade-in">
                          <span>⚠️</span>
                          <span>{amountError}</span>
                        </div>
                      )}
                      {(Boolean(currentIntegrationId) || userRole === 'financier') && receipts.length === 0 && (
                        <div className="p-2 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-[11px] font-bold text-center">
                          {lang === 'ru'
                            ? 'Без фото чека кнопка оплаты недоступна'
                            : lang === 'uz'
                              ? 'Chek rasmisiz to‘lov tugmasini bosib bo‘lmaydi'
                              : 'Receipt photo is required to enable payment'}
                        </div>
                      )}
                      <button
                        type="submit"
                        disabled={isSubmitting || ((Boolean(currentIntegrationId) || userRole === 'financier') && receipts.length === 0)}
                        className={`w-full mt-2 py-2 text-white font-bold text-xs rounded-lg flex items-center justify-center gap-1.5 shadow-2xs transition ${
                          isSubmitting || ((Boolean(currentIntegrationId) || userRole === 'financier') && receipts.length === 0)
                            ? 'bg-neutral-400 cursor-not-allowed'
                            : 'bg-black hover:bg-neutral-900 cursor-pointer'
                        }`}
                      >
                        {isSubmitting ? (
                          <>
                            <span className="animate-spin rounded-full h-3 w-3 border-2 border-white border-t-transparent"></span>
                            <span>{lang === 'ru' ? 'Отправка...' : lang === 'uz' ? 'Yuborilmoqda...' : 'Sending...'}</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3 h-3 text-white" />
                            <span>
                              {paymentType === 'other'
                                ? t.submitReportBtn
                                : bloggerType === 'new'
                                  ? t.addIntegrationBtn
                                  : t.submitReportBtn}
                            </span>
                          </>
                        )}
                      </button>
                    </form>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Dynamic Success Toast */}
      {successToast && (
        <div className="fixed bottom-6 right-6 bg-white border border-neutral-300 text-black p-4 rounded-xl shadow-lg flex items-center gap-3 z-50 animate-in fade-in slide-in-from-bottom-5 duration-200 max-w-sm">
          <div className="w-7 h-7 rounded-full bg-neutral-100 text-black flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4 text-black" />
          </div>
          <div className="text-left min-w-0">
            <p className="text-xs font-bold text-black">{t.dbSyncedToast}</p>
            <p className="text-[10px] text-neutral-500 break-words">{successToast.message}</p>
            {successToast.link && (
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={successToast.link}
                  onClick={async (e) => {
                    const target = e.target as HTMLInputElement;
                    target.select();
                    await copyToClipboard(successToast.link!);
                    setIsToastCopied(true);
                    setTimeout(() => setIsToastCopied(false), 2000);
                  }}
                  className="bg-neutral-50 border border-neutral-200 rounded px-1.5 py-0.5 text-[9px] text-neutral-600 focus:outline-none w-full select-all font-mono cursor-pointer"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await copyToClipboard(successToast.link!);
                    setIsToastCopied(true);
                    setTimeout(() => setIsToastCopied(false), 2000);
                  }}
                  className={`px-2 py-0.5 rounded text-[8px] font-bold shrink-0 transition-all duration-150 flex items-center gap-1 cursor-pointer ${
                    isToastCopied
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-black hover:bg-neutral-900 text-white'
                  }`}
                >
                  {isToastCopied ? (
                    <>
                      <Check className="w-2.5 h-2.5 text-white" />
                      <span>{lang === 'ru' ? 'Скопировано!' : lang === 'uz' ? 'Nusxalandi!' : 'Copied!'}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-2.5 h-2.5 text-white" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Searchable Blogger Selector Modal */}
      {isBloggerModalOpen && (
        <div
          onClick={() => setIsBloggerModalOpen(false)}
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4 transition-all duration-200 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-md bg-white rounded-t-2xl md:rounded-2xl shadow-xl flex flex-col max-h-[80vh] md:max-h-[600px] my-auto overflow-hidden text-left"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-neutral-100 bg-neutral-50/50">
              <span className="font-extrabold text-[13px] text-black uppercase tracking-tight">
                {lang === 'ru' ? 'Выбор блогера' : lang === 'uz' ? 'Blogger tanlash' : 'Select Blogger'}
              </span>
              <button
                type="button"
                onClick={() => setIsBloggerModalOpen(false)}
                className="p-1 rounded-full hover:bg-neutral-200 text-neutral-400 hover:text-black transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search Input Bar */}
            <div className="p-3 border-b border-neutral-100">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-neutral-400" />
                <input
                  type="text"
                  placeholder={lang === 'ru' ? 'Поиск блогера...' : lang === 'uz' ? 'Blogger qidirish...' : 'Search blogger...'}
                  value={bloggerSearch}
                  onChange={(e) => setBloggerSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs focus:outline-none focus:border-black focus:bg-white text-black transition"
                />
              </div>
            </div>

            {/* Scrollable Blogger List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {filteredExistingBloggers.length > 0 ? (
                filteredExistingBloggers.map((name) => {
                  const clean = name.replace(/^[@#]/, '').trim().toLowerCase();
                  const matchingInts = integrations.filter(
                    (i) => i.bloggerName && i.bloggerName.replace(/^[@#]/, '').trim().toLowerCase() === clean
                  );
                  const bestInt =
                    matchingInts.find(
                      (i) =>
                        projectId &&
                        String(i.projectId) === String(projectId) &&
                        (i.kanbanStage === 'ready_for_payment' || i.status === 'active')
                    ) ||
                    (projectId ? matchingInts.find((i) => String(i.projectId) === String(projectId)) : undefined) ||
                    matchingInts.find((i) => i.kanbanStage === 'ready_for_payment' || i.status === 'active') ||
                    matchingInts[matchingInts.length - 1];

                  const bestRep = (reports || []).slice().reverse().find(
                    (r) => r.channelBlogger && r.channelBlogger.replace(/^[@#]/, '').trim().toLowerCase() === clean
                  );

                  const plat = bestInt?.platform || bestRep?.platform;
                  const price = bestInt?.pricePerSlot || bestRep?.pricePerSlot;
                  const proj = projects.find((p) => String(p.id) === String(bestInt?.projectId || bestRep?.projectId));
                  const isReadyForPayment = bestInt?.kanbanStage === 'ready_for_payment';
                  const hasReq = !!(
                    bestInt?.requisites ||
                    (bloggerRequisitesList || []).some(
                      (br) =>
                        (br.bloggerName && br.bloggerName.replace(/^[@#]/, '').trim().toLowerCase() === clean) ||
                        (br.channelName && br.channelName.replace(/^[@#]/, '').trim().toLowerCase() === clean)
                    )
                  );

                  const isSelected = channelBlogger.toLowerCase().replace(/^[@#]/, '').trim() === clean;

                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => handleSelectBlogger(name)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl text-xs transition flex items-center justify-between border cursor-pointer ${
                        isSelected
                          ? 'bg-neutral-900 text-white border-neutral-900 shadow-xs'
                          : 'bg-white text-neutral-800 border-neutral-100 hover:border-neutral-300 hover:bg-neutral-50/80'
                      }`}
                    >
                      <div className="flex flex-col gap-1 min-w-0 flex-1 pr-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`font-bold text-xs ${isSelected ? 'text-white' : 'text-neutral-900'}`}>
                            {name}
                          </span>
                          {plat && (
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md ${
                              isSelected ? 'bg-white/20 text-white' : getPlatformBadgeClasses(plat)
                            }`}>
                              {plat}
                            </span>
                          )}
                          {isReadyForPayment && (
                            <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-md bg-amber-500 text-white shadow-2xs">
                              {lang === 'ru' ? 'Готов к оплате' : lang === 'uz' ? 'To‘lovga tayyor' : 'Ready for payment'}
                            </span>
                          )}
                          {hasReq && (
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md flex items-center gap-0.5 ${
                              isSelected ? 'bg-emerald-400/20 text-emerald-300' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}>
                              <Check className="w-2.5 h-2.5" />
                              {lang === 'ru' ? 'Реквизиты' : lang === 'uz' ? 'Rekvizitlar' : 'Requisites'}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-[10px] text-neutral-400">
                          {proj && (
                            <span className={isSelected ? 'text-neutral-300' : 'text-neutral-500'}>
                              📁 {proj.name}
                            </span>
                          )}
                          {price !== undefined && price !== null && Number(price) > 0 && (
                            <span className={`font-semibold ${isSelected ? 'text-neutral-200' : 'text-neutral-700'}`}>
                              💰 {formatPrice(Number(price))} UZS
                            </span>
                          )}
                        </div>
                      </div>

                      {isSelected ? (
                        <span className="w-5 h-5 rounded-full bg-white text-black flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 text-black stroke-[3]" />
                        </span>
                      ) : (
                        <span className="text-[11px] font-bold text-neutral-400">
                          →
                        </span>
                      )}
                    </button>
                  );
                })
              ) : (
                <div className="py-8 text-center text-neutral-400 text-xs font-medium">
                  {lang === 'ru' ? 'Блогеры не найдены' : lang === 'uz' ? 'Bloggerlar topilmadi' : 'No bloggers found'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
