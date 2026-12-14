import { Project, Integration, Report, BloggerSubmission, AllowedUser, KanbanColumn, BloggerRequisites, OneTimePayment, OtherPaymentOrder, ChatMessage, ChatResponse, SubdomainItem } from '../data/mockData';

const AUTH_TOKEN_KEY = 'tezi_auth_token';

export function getStoredAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {}
}

let unauthorizedHandler: (() => void) | null = null;
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

// Fetch helper that handles errors
async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const authToken = getStoredAuthToken();
  let activeSubdomainHeader: string | null = null;
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('subdomain')) {
      activeSubdomainHeader = params.get('subdomain');
    }
  }

  const isFormData = typeof FormData !== 'undefined' && options?.body instanceof FormData;
  const headers: Record<string, string> = {
    'Accept': 'application/json',
    ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {}),
    ...(activeSubdomainHeader ? { 'X-Subdomain': activeSubdomainHeader } : {}),
    ...(options?.headers as Record<string, string> || {}),
  };
  if (!isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers,
  });

  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth/') && !url.startsWith('/api/login')) {
      unauthorizedHandler?.();
    }

    let errMsg = '';
    let errData: any = null;
    try {
      errData = await res.json();
      if (errData.errors && typeof errData.errors === 'object') {
        const errorList = Object.values(errData.errors).flat().join(' ');
        errMsg = errorList || errData.message || errData.error || res.statusText || 'Validation Failed';
      } else {
        errMsg = errData.message || errData.error || res.statusText || 'Unknown Server Error';
      }
    } catch {
      errMsg = res.statusText || `Server Error (Status ${res.status})`;
    }
    const err = new Error(errMsg) as Error & { status?: number; data?: any };
    err.status = res.status;
    err.data = errData;
    throw err;
  }

  if (res.status === 204) {
    return null as unknown as T;
  }

  return res.json();
}

// Bootstrap API (loads all initial core data in a single ultra-fast HTTP request)
export interface BootstrapData {
  users: AllowedUser[];
  projects: Project[];
  allProjects?: Project[];
  subdomains?: SubdomainItem[];
  activeSubdomain?: string | null;
  integrations: Integration[];
  reports: Report[];
  submissions: BloggerSubmission[];
  kanbanColumns: KanbanColumn[];
  bloggerRequisites: BloggerRequisites[];
  oneTimePayments?: OneTimePayment[];
  otherPaymentOrders?: OtherPaymentOrder[];
  currentUser?: AllowedUser | null;
}

const BOOTSTRAP_CACHE_KEY = 'tezi_bootstrap_cache_v1';

export function getInitialBootstrapData(): Partial<BootstrapData> | null {
  if (typeof window === 'undefined') return null;

  let cachedData: Partial<BootstrapData> | null = null;
  try {
    const cached = localStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && typeof parsed === 'object') {
        cachedData = parsed;
      }
    }
  } catch (err) {
    console.warn('Failed to parse local bootstrap cache', err);
  }

  // 1. First priority: Server-inlined script tag (rendered in initial HTML, 0 network latency)
  try {
    const serverScript = document.getElementById('server-bootstrap-data');
    if (serverScript && serverScript.textContent) {
      const serverData = JSON.parse(serverScript.textContent);
      if (serverData && typeof serverData === 'object') {
        // Full SSR payload (e.g. guest cabinet/requisites) takes precedence as-is
        if (Array.isArray(serverData.integrations)) {
          return serverData;
        }
        // Shell SSR payload (currentUser, projects, users, subdomains, kanbanColumns):
        // merge with cached lists only if they belong to the same authenticated user
        const sameCachedUser =
          cachedData &&
          Array.isArray(cachedData.integrations) &&
          (!cachedData.currentUser?.id ||
            !serverData.currentUser?.id ||
            String(cachedData.currentUser.id) === String(serverData.currentUser.id));

        return sameCachedUser ? { ...cachedData, ...serverData } : serverData;
      }
    }
  } catch (err) {
    console.warn('Failed to parse server bootstrap data', err);
  }

  // 2. Second priority: LocalStorage cache (instant hydration on subsequent visits/reloads)
  return cachedData;
}

export function saveBootstrapCache(data: BootstrapData): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(data));
  } catch (err) {
    console.warn('Failed to write bootstrap cache', err);
  }
}

export function clearBootstrapCache(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(BOOTSTRAP_CACHE_KEY);
  } catch {}
}

export function fetchBootstrapData(): Promise<BootstrapData> {
  return request<BootstrapData>('/api/bootstrap');
}

// Projects API
export function fetchProjects(): Promise<Project[]> {
  return request<Project[]>('/api/projects');
}
export function createProject(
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
): Promise<Project> {
  return request<Project>('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      name,
      description,
      telegramThreadId,
      monthlyLimit,
      subdomain,
      prefix,
      telegramChatId,
      telegramTopicId,
      telegramSubmissionsThreadId,
      telegramSubmissionsTopicId,
    }),
  });
}
export function updateProject(
  id: string,
  name: string,
  description: string,
  telegramThreadId?: string,
  monthlyLimit?: number | null,
  userEmail?: string,
  subdomain?: string,
  prefix?: string,
  telegramChatId?: string,
  telegramTopicId?: string,
  telegramSubmissionsThreadId?: string,
  telegramSubmissionsTopicId?: string
): Promise<Project> {
  const headers = userEmail ? { 'X-User-Email': userEmail } : undefined;
  return request<Project>(`/api/projects/${id}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      name,
      description,
      telegramThreadId,
      monthlyLimit,
      subdomain,
      prefix,
      telegramChatId,
      telegramTopicId,
      telegramSubmissionsThreadId,
      telegramSubmissionsTopicId,
    }),
  });
}
export function deleteProject(id: string, userEmail?: string): Promise<void> {
  const headers = userEmail ? { 'X-User-Email': userEmail } : undefined;
  return request<void>(`/api/projects/${id}`, { method: 'DELETE', headers });
}

// Integrations API
export function fetchIntegrations(): Promise<Integration[]> {
  return request<Integration[]>('/api/integrations');
}
export function createIntegration(
  data: Omit<Integration, 'id' | 'paidAmount' | 'bloggerCabinetToken'> & { totalAmount?: number; paidAmount?: number },
  userEmail?: string
): Promise<Integration> {
  const headers = userEmail ? { 'X-User-Email': userEmail } : undefined;
  return request<Integration>('/api/integrations', {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
  });
}
export async function updateIntegration(
  id: string,
  data: Partial<Integration>,
  userEmail?: string
): Promise<Integration> {
  const headers = userEmail ? { 'X-User-Email': userEmail } : undefined;
  const res = await request<any>(`/api/integrations/${id}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(data),
  });
  return (res && res.integration) ? res.integration : (res as Integration);
}
export function deleteIntegration(id: string): Promise<void> {
  return request<void>(`/api/integrations/${id}`, { method: 'DELETE' });
}

export function updateIntegrationSlotSchedule(
  integrationId: string,
  slotNumber: number,
  data: {
    scheduledDate?: string | null;
    scheduledTime?: string | null;
    prManager?: string | null;
    platform?: string | null;
    format?: string | null;
    projectId?: string | null;
    topic?: string | null;
    stage?: 'planned' | 'review' | 'published' | null;
    isPublished?: boolean | null;
    publishedUrl?: string | null;
    publishedAt?: string | null;
    notes?: string | null;
  }
): Promise<{ success: boolean; integration: Integration; submission: BloggerSubmission | null }> {
  return request<{ success: boolean; integration: Integration; submission: BloggerSubmission | null }>(
    `/api/integrations/${integrationId}/slots/${slotNumber}/schedule`,
    {
      method: 'PUT',
      body: JSON.stringify(data),
    }
  );
}

export function refreshIntegrationSubscribers(
  id: string,
  overrides?: {
    handle?: string;
    platform?: string;
    bloggerName?: string;
    bloggerPageLink?: string;
    telegramUsername?: string;
  }
): Promise<{ success: boolean; message: string; integration: Integration }> {
  return request<{ success: boolean; message: string; integration: Integration }>(`/api/integrations/${id}/refresh-subscribers`, {
    method: 'POST',
    body: overrides ? JSON.stringify(overrides) : undefined,
  });
}

export function resetIntegrationSubscribersHistory(id: string): Promise<{ success: boolean; message: string; integration: Integration }> {
  return request<{ success: boolean; message: string; integration: Integration }>(`/api/integrations/${id}/reset-subscribers-history`, {
    method: 'POST',
  });
}

export function addIntegrationSubscriberHistory(
  id: string,
  data: { date: string; count: number; note?: string }
): Promise<{ success: boolean; integration: Integration }> {
  return request<{ success: boolean; integration: Integration }>(`/api/integrations/${id}/subscribers-history`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// Kanban Columns API
export function fetchKanbanColumns(): Promise<KanbanColumn[]> {
  return request<KanbanColumn[]>('/api/kanban-columns');
}
export function saveKanbanColumns(columns: KanbanColumn[]): Promise<KanbanColumn[]> {
  return request<KanbanColumn[]>('/api/kanban-columns', {
    method: 'POST',
    body: JSON.stringify({ columns }),
  });
}
export function clearKanbanStageApi(stage: string, projectId?: string): Promise<{ success: boolean; cleared_count?: number }> {
  return request<{ success: boolean; cleared_count?: number }>('/api/kanban-columns/clear-stage', {
    method: 'POST',
    body: JSON.stringify({
      stage,
      projectId: (projectId && projectId !== 'all') ? projectId : undefined,
    }),
  });
}

// Reports API
export function fetchReports(): Promise<Report[]> {
  return request<Report[]>('/api/reports');
}
export function createReport(data: Omit<Report, 'id' | 'totalAmount' | 'paidAmount' | 'projectName'>, userEmail?: string): Promise<Report> {
  const headers = userEmail ? { 'X-User-Email': userEmail } : undefined;
  return request<Report>('/api/reports', {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
  });
}
export function updateReport(
  id: string,
  data: Partial<Report> & { amount?: number },
  userEmail?: string
): Promise<Report> {
  const headers = userEmail ? { 'X-User-Email': userEmail } : undefined;
  return request<Report>(`/api/reports/${id}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(data),
  });
}
export function deleteReport(id: string): Promise<void> {
  return request<void>(`/api/reports/${id}`, { method: 'DELETE' });
}

// Submissions API
export function fetchSubmissions(): Promise<BloggerSubmission[]> {
  return request<BloggerSubmission[]>('/api/blogger-submissions');
}
export function createSubmission(integrationId: string, data: Record<string, string>, lang?: string): Promise<BloggerSubmission & { integration?: Integration | null }> {
  return request<BloggerSubmission & { integration?: Integration | null }>('/api/blogger-submissions', {
    method: 'POST',
    body: JSON.stringify({ integrationId, data, lang }),
  });
}

// Whitelisted Users & Auth API
export interface AuthSessionResponse {
  user: AllowedUser;
  token: string;
}

export interface LocalDevUser {
  id: string;
  name: string;
  email: string;
  role: string;
  roleLabel: string;
  telegramUsername?: string | null;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: AllowedUser | null;
  token?: string;
  localLoginEnabled?: boolean;
  localUsers?: LocalDevUser[];
}

export interface UserSessionItem {
  id: string;
  authMethod: string;
  ipAddress: string | null;
  userAgent: string | null;
  isCurrent: boolean;
  lastUsedAt: string | null;
  createdAt: string | null;
  expiresAt: string | null;
}

export function fetchAuthMe(): Promise<AuthMeResponse> {
  return request<AuthMeResponse>('/api/auth/me');
}

export function loginLocalDev(userId?: string): Promise<AuthSessionResponse> {
  return request<AuthSessionResponse>('/api/auth/local-login', {
    method: 'POST',
    body: JSON.stringify(userId ? { userId: Number(userId) } : {}),
  });
}

export function migrateLegacySession(email: string): Promise<AuthSessionResponse> {
  return request<AuthSessionResponse>('/api/auth/migrate-legacy', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function requestTelegramCode(username: string): Promise<{
  challengeToken: string;
  needsBotStart: boolean;
  botUsername: string;
  botUrl?: string;
  expiresIn: number;
}> {
  return request('/api/auth/telegram/request-code', {
    method: 'POST',
    body: JSON.stringify({ username }),
  });
}

export function pollTelegramOtpStatus(token: string): Promise<{
  status: 'waiting_start' | 'code_sent' | 'expired';
  remoteWebhookUrl?: string | null;
}> {
  return request(`/api/auth/telegram/otp-status/${encodeURIComponent(token)}`);
}

export function verifyTelegramCode(challengeToken: string, code: string): Promise<AuthSessionResponse> {
  return request<AuthSessionResponse>('/api/auth/telegram/verify-code', {
    method: 'POST',
    body: JSON.stringify({ challengeToken, code }),
  });
}

export function logoutApi(allDevices = false): Promise<{ success: boolean }> {
  return request<{ success: boolean }>('/api/auth/logout', {
    method: 'POST',
    body: JSON.stringify({ allDevices }),
  });
}

export function fetchUserSessions(): Promise<UserSessionItem[]> {
  return request<UserSessionItem[]>('/api/auth/sessions');
}

export function revokeUserSession(sessionId: string): Promise<{ success: boolean }> {
  return request(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export function loginWithTelegramWebApp(initData: string): Promise<AuthSessionResponse> {
  return request<AuthSessionResponse>('/api/auth/telegram/webapp', {
    method: 'POST',
    body: JSON.stringify({ initData }),
  });
}

export function fetchAllowedUsers(): Promise<AllowedUser[]> {
  return request<AllowedUser[]>('/api/allowed-users');
}
export function createAllowedUser(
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
): Promise<AllowedUser> {
  return request<AllowedUser>('/api/allowed-users', {
    method: 'POST',
    body: JSON.stringify({
      name,
      email,
      role,
      allowedMetrics,
      allowedPages,
      allowedProjects,
      password,
      allowedSubdomains,
      overwrite,
      telegramUsername,
    }),
  });
}
export function deleteAllowedUser(id: string): Promise<void> {
  return request<void>(`/api/allowed-users/${id}`, { method: 'DELETE' });
}
export function resetUserTelegramBinding(id: string): Promise<AllowedUser> {
  return request<AllowedUser>(`/api/allowed-users/${id}/reset-telegram`, {
    method: 'POST',
  });
}
export function updateAllowedUser(
  id: string,
  name: string,
  role: AllowedUser['role'],
  allowedMetrics?: string[],
  allowedPages?: string[],
  allowedProjects?: string[],
  allowedSubdomains?: string[],
  telegramUsername?: string
): Promise<AllowedUser> {
  return request<AllowedUser>(`/api/allowed-users/${id}`, {
    method: 'PUT',
    body: JSON.stringify({
      name,
      role,
      allowedMetrics,
      allowedPages,
      allowedProjects,
      allowedSubdomains,
      telegramUsername,
    }),
  });
}
export function updateUserPassword(id: string, password: string): Promise<{ success: boolean; message: string }> {
  return request<{ success: boolean; message: string }>(`/api/allowed-users/${id}/password`, {
    method: 'PUT',
    body: JSON.stringify({ password }),
  });
}

// Subdomains API
export function fetchSubdomains(): Promise<SubdomainItem[]> {
  return request<SubdomainItem[]>('/api/subdomains');
}

export function createSubdomain(data: {
  slug: string;
  name: string;
  description?: string;
  projectIds?: (number | string)[];
}): Promise<SubdomainItem> {
  return request<SubdomainItem>('/api/subdomains', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updateSubdomain(
  id: string,
  data: {
    slug?: string;
    name: string;
    description?: string;
    projectIds?: (number | string)[];
  }
): Promise<SubdomainItem> {
  return request<SubdomainItem>(`/api/subdomains/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function deleteSubdomain(id: string): Promise<{ success: boolean; message: string }> {
  return request<{ success: boolean; message: string }>(`/api/subdomains/${id}`, {
    method: 'DELETE',
  });
}

export function moveProjectSubdomain(
  projectId: number | string,
  targetSubdomain: string
): Promise<{ success: boolean; message: string; project: any }> {
  return request<{ success: boolean; message: string; project: any }>('/api/subdomains/move-project', {
    method: 'POST',
    body: JSON.stringify({ projectId, targetSubdomain }),
  });
}

export async function shortenUrl(longUrl: string): Promise<string> {
  try {
    const data = await request<{ short_url: string }>(`/api/shorten-url?url=${encodeURIComponent(longUrl)}`);
    return data.short_url;
  } catch (e) {
    console.error("Shorten API failed, fallback to original", e);
    return longUrl;
  }
}



// Blogger Requisites API
export function fetchBloggerRequisites(): Promise<BloggerRequisites[]> {
  return request<BloggerRequisites[]>('/api/blogger-requisites');
}

export function submitBloggerRequisites(data: {
  integrationId: string;
  [key: string]: any;
}): Promise<{ success: boolean; message: string; integration: Integration; requisites: BloggerRequisites }> {
  return request<{ success: boolean; message: string; integration: Integration; requisites: BloggerRequisites }>('/api/blogger-requisites', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// Telegram Live Chat API
export function fetchChatMessages(integrationId: string, sinceId?: string, forceSync?: boolean): Promise<ChatResponse> {
  const params = new URLSearchParams();
  if (sinceId) params.append('since_id', sinceId);
  if (forceSync) params.append('force_sync', '1');
  const qs = params.toString();
  const url = `/api/integrations/${integrationId}/messages${qs ? `?${qs}` : ''}`;
  return request<ChatResponse>(url);
}

export function sendChatMessage(
  integrationId: string, 
  text: string, 
  senderName?: string,
  file?: File | Blob | null,
  isVoice?: boolean
): Promise<{
  message: ChatMessage;
  delivered: boolean;
  hasChatId: boolean;
  telegramError?: string | null;
  chatUrl: string;
}> {
  if (file) {
    const formData = new FormData();
    formData.append('text', text || '');
    if (senderName) formData.append('senderName', senderName);
    const fileName = isVoice 
      ? 'voice_message.ogg' 
      : ((file instanceof File && file.name) ? file.name : 'attachment.bin');
    formData.append('file', file, fileName);
    if (isVoice) {
      formData.append('isVoice', '1');
      formData.append('mediaType', 'voice');
    }

    return request<{
      message: ChatMessage;
      delivered: boolean;
      hasChatId: boolean;
      telegramError?: string | null;
      chatUrl: string;
    }>(`/api/integrations/${integrationId}/messages`, {
      method: 'POST',
      body: formData,
    });
  }

  return request<{
    message: ChatMessage;
    delivered: boolean;
    hasChatId: boolean;
    telegramError?: string | null;
    chatUrl: string;
  }>(`/api/integrations/${integrationId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text, senderName }),
  });
}

export function editChatMessage(
  integrationId: string, 
  messageId: string, 
  text: string,
  userRole?: string | null,
  userEmail?: string | null
): Promise<{ success: boolean; message: ChatMessage }> {
  return request<{ success: boolean; message: ChatMessage }>(
    `/api/integrations/${integrationId}/messages/${messageId}`,
    {
      method: 'PUT',
      headers: {
        ...(userRole ? { 'X-User-Role': userRole } : {}),
        ...(userEmail ? { 'X-User-Email': userEmail } : {}),
      },
      body: JSON.stringify({ text, userRole, userEmail }),
    }
  );
}

export function deleteChatMessage(
  integrationId: string, 
  messageId: string, 
  revoke: boolean = false,
  userRole?: string | null,
  userEmail?: string | null
): Promise<{ success: boolean; messageId: string; revoke: boolean }> {
  return request<{ success: boolean; messageId: string; revoke: boolean }>(
    `/api/integrations/${integrationId}/messages/${messageId}`,
    {
      method: 'DELETE',
      headers: {
        ...(userRole ? { 'X-User-Role': userRole } : {}),
        ...(userEmail ? { 'X-User-Email': userEmail } : {}),
      },
      body: JSON.stringify({ revoke, userRole, userEmail }),
    }
  );
}

export function updateIntegrationChatSettings(
  integrationId: string,
  telegramChatId?: string | null,
  telegramUsername?: string | null
): Promise<{
  success: boolean;
  telegramChatId: string | null;
  telegramUsername?: string | null;
}> {
  return request<{
    success: boolean;
    telegramChatId: string | null;
    telegramUsername?: string | null;
  }>(`/api/integrations/${integrationId}/chat-settings`, {
    method: 'PUT',
    body: JSON.stringify({ telegramChatId, telegramUsername }),
  });
}

export function fetchTelegramWebhookStatus(): Promise<{
  info: any;
  botUsername: string | null;
  expectedUrl: string;
}> {
  return request<{
    info: any;
    botUsername: string | null;
    expectedUrl: string;
  }>('/api/telegram/webhook-status');
}

export function setupTelegramWebhook(url?: string): Promise<{
  result: any;
  webhookUrl: string;
}> {
  return request<{
    result: any;
    webhookUrl: string;
  }>('/api/telegram/setup-webhook', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

// Telegram Personal MTProto Gateway API (QR Login)
export interface TelegramGatewayStatus {
  isRunning: boolean;
  isAuthorized: boolean;
  user?: {
    id: string;
    firstName: string;
    lastName: string;
    username?: string | null;
    phone?: string | null;
  } | null;
  qr?: {
    tgUrl: string;
    dataUrl: string;
    expires?: number;
  } | null;
  qrLoginActive?: boolean;
  sessionLost?: boolean;
}

export function fetchTelegramGatewayStatus(): Promise<TelegramGatewayStatus> {
  return request<TelegramGatewayStatus>('/api/telegram-gateway/status');
}

export function startTelegramGatewayQr(): Promise<{
  isAuthorized?: boolean;
  qr?: { tgUrl: string; dataUrl: string; expires?: number };
  user?: any;
}> {
  return request<{
    isAuthorized?: boolean;
    qr?: { tgUrl: string; dataUrl: string; expires?: number };
    user?: any;
  }>('/api/telegram-gateway/qr', { method: 'POST' });
}

export function logoutTelegramGateway(): Promise<{ success: boolean }> {
  return request<{ success: boolean }>('/api/telegram-gateway/logout', { method: 'POST' });
}

export function restartTelegramGateway(): Promise<{ success: boolean; message?: string }> {
  return request<{ success: boolean; message?: string }>('/api/telegram-gateway/restart', { method: 'POST' });
}

// One-Time Payments API (simple 3-field public/internal form)
export function fetchOneTimePayments(): Promise<OneTimePayment[]> {
  return request<OneTimePayment[]>('/api/one-time-payments');
}

export function createOneTimePayment(data: {
  recipient: string;
  cardOrRequisites: string;
  purpose: string;
  lang?: string;
}): Promise<{ success: boolean; payment: OneTimePayment }> {
  return request<{ success: boolean; payment: OneTimePayment }>('/api/one-time-payments', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updateOneTimePaymentStatus(
  id: string,
  status: OneTimePayment['status']
): Promise<OneTimePayment> {
  return request<OneTimePayment>(`/api/one-time-payments/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  });
}

export function deleteOneTimePayment(id: string): Promise<{ success: boolean }> {
  return request<{ success: boolean }>(`/api/one-time-payments/${id}`, {
    method: 'DELETE',
  });
}

// Other Payment Orders API
export function fetchOtherPaymentOrders(): Promise<OtherPaymentOrder[]> {
  return request<OtherPaymentOrder[]>('/api/other-payment-orders');
}

export function createOtherPaymentOrder(data: {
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
}): Promise<OtherPaymentOrder> {
  return request<OtherPaymentOrder>('/api/other-payment-orders', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updateOtherPaymentOrder(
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
    commission: number;
    status: OtherPaymentOrder['status'];
    reportId: string | null;
    lang: string;
  }>
): Promise<OtherPaymentOrder> {
  return request<OtherPaymentOrder>(`/api/other-payment-orders/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function deleteOtherPaymentOrder(id: string): Promise<{ success: boolean }> {
  return request<{ success: boolean }>(`/api/other-payment-orders/${id}`, {
    method: 'DELETE',
  });
}

export function payIntegration(
  id: string,
  data: {
    receipt?: string | null;
    date?: string;
    comments?: string | null;
    amount?: number;
    lang?: string;
  }
): Promise<{ integration: Integration; report: Report }> {
  return request<{ integration: Integration; report: Report }>(`/api/integrations/${id}/pay`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function payOtherPaymentOrder(
  id: string,
  data: {
    receipt?: string | null;
    date?: string;
    projectId?: string | null;
    comments?: string | null;
    amount?: number;
    createExpenseReport?: boolean;
    lang?: string;
  }
): Promise<{ order: OtherPaymentOrder; report: Report | null }> {
  return request<{ order: OtherPaymentOrder; report: Report | null }>(`/api/other-payment-orders/${id}/pay`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function downloadDatabaseBackupUrl(): string {
  return '/api/database/backup/download';
}

export function sendDatabaseBackupToTelegram(): Promise<{
  success: boolean;
  message: string;
  data?: any;
}> {
  return request<{
    success: boolean;
    message: string;
    data?: any;
  }>('/api/database/backup/telegram', { method: 'POST' });
}


