/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Project {
  id: string;
  name: string;
  prefix?: string;
  description: string;
  telegramThreadId?: string;
  telegramSubmissionsThreadId?: string;
  telegramChatId?: string;
  telegramTopicId?: string;
  telegramSubmissionsTopicId?: string;
  createdAt: string;
  monthlyLimit?: number | null;
  subdomain?: string;
}

export interface SlotConfig {
  slot?: number;
  platform: 'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok';
  format: string; // "Reels", "Stories", "Post", "Release", etc.
  projectId?: string | null;
  allocatedAt?: string | null;
  scheduledDate?: string | null; // YYYY-MM-DD
  scheduledTime?: string | null; // HH:mm
  prManager?: string | null;
  topic?: string | null;
  stage?: 'planned' | 'review' | 'published';
  isPublished?: boolean;
  publishedUrl?: string | null;
  publishedAt?: string | null; // YYYY-MM-DD or YYYY-MM-DD HH:mm
  notes?: string | null;
}

export type KanbanStage = string;

export interface KanbanColumn {
  id: string;
  title: string;
  color: string;
  hidden?: boolean;
}

export const INITIAL_KANBAN_COLUMNS: KanbanColumn[] = [
  { id: 'wishlist', title: 'Желаемые', color: 'purple' },
  { id: 'negotiation', title: 'Обговорить', color: 'amber' },
  { id: 'requisites_pending', title: 'Получить реквизиты', color: 'blue' },
  { id: 'ready_for_payment', title: 'Готов к оплате', color: 'indigo' },
  { id: 'paid_in_progress', title: 'Оплачено / В работе', color: 'emerald' },
  { id: 'completed', title: 'Завершено', color: 'neutral' },
  { id: 'backlog', title: 'Backlog', color: 'slate', hidden: true },
];

export interface BloggerRequisites {
  id: string;
  integrationId: string;
  bloggerName: string;
  taxStatus: 'card_transfer' | 'contract' | string;
  fullName: string;
  passportSeriesNumber?: string;
  pinflOrTin?: string;
  passportIssueDate?: string;
  passportIssuedBy?: string;
  registrationAddress?: string;
  passportFrontScan?: string;
  passportBackScan?: string;
  cardNumberOrIban: string;
  bankName?: string;
  bankInn?: string;
  mfo?: string;
  transitAccount?: string;
  recipientName?: string;
  phone?: string;
  telegramHandle?: string;
  submittedAt: string;
  status: 'submitted' | 'verified' | 'rejected';
}

export interface OneTimePayment {
  id: string;
  formattedId?: string;
  recipient: string;
  cardOrRequisites: string;
  purpose: string;
  status: 'new' | 'ordered' | 'paid' | 'archived' | string;
  createdBy?: string | null;
  submittedAt: string;
}

export interface OtherPaymentOrder {
  id: string;
  formattedId?: string;
  projectId?: string | null;
  projectName?: string | null;
  oneTimePaymentId?: string | null;
  recipient: string;
  cardOrRequisites: string;
  purpose: string;
  amount: number;
  commission?: number;
  totalWithCommission?: number;
  desiredDate?: string | null;
  priority: 'normal' | 'urgent' | string;
  comments?: string | null;
  receipt?: string | null;
  hasReceipt?: boolean;
  status: 'pending' | 'approved' | 'paid' | 'rejected' | string;
  createdBy?: string | null;
  paidBy?: string | null;
  paidAt?: string | null;
  reportId?: string | null;
  createdAt: string;
}

export interface DealComment {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface SubscriberHistoryItem {
  date: string;
  count: number;
  source?: 'api' | 'manual' | 'historical' | string;
  note?: string | null;
}

export interface ChatMessage {
  id: string;
  integrationId: string;
  senderType: 'manager' | 'blogger' | 'system';
  senderName?: string | null;
  text: string;
  telegramMessageId?: number | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
  sentAt?: string | null;
  receivedAt?: string | null;
  readAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  isEdited?: boolean;
}

export interface SiblingBlogger {
  id: string;
  bloggerName: string;
  platform: string;
  kanbanStage?: string;
}

export interface ChatResponse {
  integration: {
    id: string;
    bloggerName: string;
    telegramUsername?: string;
    telegramChatId?: string | null;
    chatUrl: string;
  };
  botUsername?: string | null;
  siblingBloggers?: SiblingBlogger[];
  messages: ChatMessage[];
}

export interface Integration {
  id: string;
  projectId: string;
  bloggerName: string;
  bloggerPageLink?: string;
  telegramUsername?: string | null;
  telegramChatId?: string | null;
  startDate?: string;
  platform: 'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok';
  referralLink?: string;
  pricePerSlot: number;
  slotsCount: number;
  paidSlotsCount?: number;
  paidAmount?: number;
  totalAmount: number; // calculated: pricePerSlot * slotsCount
  currency?: 'UZS' | 'USD' | 'RUB' | 'TJS' | 'KGS' | 'KZT' | string;
  endDate?: string;
  status: 'active' | 'completed' | 'paused';
  kanbanStage?: KanbanStage;
  createdBy?: string | null;
  bloggerCabinetToken?: string;
  requisites?: BloggerRequisites;
  pendingReceipt?: string | null;
  pendingCommission?: number;
  slotsConfig?: SlotConfig[];
  comments?: string | DealComment[];
  subscribersCount?: number | null;
  subscribersUpdatedAt?: string | null;
  subscribersHistory?: SubscriberHistoryItem[];
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface Report {
  id: string;
  formattedId?: string;
  date: string;
  projectId: string;
  projectName?: string; // resolved for display
  destination: string;
  channelBlogger: string | null;
  bloggerPageLink?: string | null;
  platform: 'Telegram' | 'Instagram' | 'YouTube' | 'MAX' | 'TikTok' | null;
  slotsCount: number | null;
  paidSlotsCount: number | null;
  pricePerSlot: number | null;
  paidAmount: number;
  commission?: number;
  totalAmount: number; // calculated
  comments: string;
  slotsConfig?: SlotConfig[];
  paymentType?: 'prepaid' | 'full' | 'other' | 'remaining';
  amount?: number;
  receipt?: string | null;
  receipts?: string[] | null;
  lang?: string;
  bloggerCabinetToken?: string | null;
  telegramMessageUrl?: string | null;
  telegramDuplicateMessageUrl?: string | null;
  createdBy?: string | null;
}

export interface BloggerSubmission {
  id: string;
  integrationId: string;
  submittedAt: string;
  status: 'pending' | 'approved' | 'rejected';
  data: {
    [key: string]: string; // Key "slot_1", "slot_2" mapped to URLs or mock file paths
  };
}

export interface SubdomainProjectSummary {
  id: string;
  name: string;
  subdomain?: string;
  monthlyLimit?: number | null;
}

export interface SubdomainItem {
  id: string;
  slug: string;
  name: string;
  description?: string;
  projectsCount?: number;
  projects?: SubdomainProjectSummary[];
  createdAt?: string;
}

export interface AllowedUser {
  id: string;
  name: string;
  email: string;
  role: 'super_admin' | 'pr_manager' | 'product_manager' | 'financier' | 'executive';
  telegramId?: string | null;
  telegramUsername?: string | null;
  hasTelegramLinked?: boolean;
  mustChangePassword?: boolean;
  passkeysCount?: number;
  createdAt: string;
  allowedMetrics?: string[];
  allowedPages?: string[];
  allowedProjects?: string[];
  allowedSubdomains?: string[];
}

export const INITIAL_ALLOWED_USERS: AllowedUser[] = [
  {
    id: '1',
    name: 'Abduaziz',
    email: 'abduazizmurodqosimov@gmail.com',
    role: 'super_admin',
    createdAt: '2026-07-10',
    allowedMetrics: ['deals', 'spend', 'total_slots', 'slots_published', 'slots_remaining', 'financial_metrics'],
    allowedPages: ['projects', 'timeline', 'kanban', 'requisites_directory', 'bloggers', 'reports', 'reports_feed', 'other_expenses', 'other_payment_orders', 'financier_workspace', 'access', 'logs', 'code'],
  },
  {
    id: '2',
    name: 'Khalilov',
    email: 'khalilovdev@gmail.com',
    role: 'super_admin',
    createdAt: '2026-07-10',
    allowedMetrics: ['deals', 'spend', 'total_slots', 'slots_published', 'slots_remaining', 'financial_metrics'],
    allowedPages: ['projects', 'timeline', 'kanban', 'requisites_directory', 'bloggers', 'reports', 'reports_feed', 'other_expenses', 'other_payment_orders', 'financier_workspace', 'access', 'logs', 'code'],
  },
  {
    id: '4',
    name: 'Chief 1',
    email: 'chief1@tezi.uz',
    role: 'executive',
    createdAt: '2026-08-27',
    allowedMetrics: ['spend', 'set_limit'],
    allowedPages: ['projects', 'timeline'],
  },
];

export const INITIAL_PROJECTS: Project[] = [];

export const INITIAL_INTEGRATIONS: Integration[] = [];

export const INITIAL_REPORTS: Report[] = [];

export const INITIAL_SUBMISSIONS: BloggerSubmission[] = [];
