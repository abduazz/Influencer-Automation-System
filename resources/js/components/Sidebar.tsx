/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { 
  FolderKanban, 
  Kanban,
  FilePlus, 
  FileText,
  UserSquare2, 
  Radio, 
  Layers,
  Globe,
  Shield,
  LogOut,
  User,
  Users,
  ChevronLeft,
  ChevronRight,
  Terminal,
  Receipt,
  ScrollText,
  ExternalLink,
  CalendarClock,
  ShieldCheck,
  Banknote,
  Wallet
} from 'lucide-react';
import { Language, translations } from '../translations';
import SecuritySettingsModal from './SecuritySettingsModal';

import { AllowedUser } from '../data/mockData';

interface SidebarProps {
  activeTab: 'projects' | 'timeline' | 'kanban' | 'requisites_directory' | 'bloggers' | 'reports' | 'reports_feed' | 'other_expenses' | 'other_payment_orders' | 'financier_workspace' | 'blogger' | 'code' | 'access' | 'logs';
  setActiveTab: (tab: 'projects' | 'timeline' | 'kanban' | 'requisites_directory' | 'bloggers' | 'reports' | 'reports_feed' | 'other_expenses' | 'other_payment_orders' | 'financier_workspace' | 'blogger' | 'code' | 'access' | 'logs') => void;
  projectsCount: number;
  integrationsCount: number;
  lang: Language;
  setLang: (lang: Language) => void;
  userEmail: string;
  userRole: AllowedUser['role'] | null;
  currentUser?: AllowedUser | null;
  onLogout: () => void;
  isCollapsed: boolean;
  setIsCollapsed: (collapsed: boolean) => void;
  allowedPages?: string[];
}

export default function Sidebar({ 
  activeTab, 
  setActiveTab, 
  projectsCount, 
  integrationsCount,
  lang,
  setLang,
  userEmail,
  userRole,
  currentUser,
  onLogout,
  isCollapsed,
  setIsCollapsed,
  allowedPages
}: SidebarProps) {
  const t = translations[lang];
  const [securityModalOpen, setSecurityModalOpen] = useState(false);

  const hasAccess = (pageKey: string) => {
    if (userRole === 'super_admin') return true;
    if (userRole === 'financier') {
      if (pageKey === 'financier_workspace' || pageKey === 'other_payment_orders') return true;
      return (allowedPages || ['financier_workspace', 'other_payment_orders', 'requisites_directory', 'reports', 'reports_feed', 'other_expenses']).includes(pageKey);
    }
    if (pageKey === 'timeline') return true;
    if (userRole === 'executive') {
      const execPages = allowedPages || ['projects', 'timeline', 'reports_feed'];
      return execPages.includes(pageKey);
    }
    if (pageKey === 'bloggers' || pageKey === 'kanban' || pageKey === 'requisites_directory') return true;
    if (pageKey === 'other_payment_orders') {
      const effectivePages = allowedPages || ['projects', 'timeline', 'kanban', 'requisites_directory', 'bloggers', 'reports', 'reports_feed', 'other_expenses', 'other_payment_orders', 'financier_workspace'];
      return effectivePages.includes(pageKey) || effectivePages.includes('reports') || effectivePages.includes('other_expenses') || effectivePages.includes('projects');
    }
    return (allowedPages || ['projects', 'timeline', 'kanban', 'requisites_directory', 'bloggers', 'reports', 'reports_feed', 'other_expenses', 'other_payment_orders', 'financier_workspace']).includes(pageKey);
  };

  const timelineExternalUrl = (() => {
    if (typeof window === 'undefined') return '/?page=timeline';
    const sub = new URLSearchParams(window.location.search).get('subdomain');
    return sub && sub !== 'timeline'
      ? `/?subdomain=${encodeURIComponent(sub)}&page=timeline`
      : '/?page=timeline';
  })();

  return (
    <aside className={`hidden md:flex bg-white border-r border-neutral-200 flex-col justify-between h-screen sticky top-0 text-neutral-800 transition-all duration-300 ease-in-out ${isCollapsed ? 'w-20' : 'w-80'}`}>
      {/* Upper Brand */}
      <div className={`p-6 ${isCollapsed ? 'flex flex-col items-center' : ''}`}>
        <div className={`flex ${isCollapsed ? 'flex-col gap-4' : 'items-center justify-between'} mb-8 w-full`}>
          {!isCollapsed ? (
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-md bg-black flex items-center justify-center font-bold text-white shrink-0">
                <Radio className="w-4 h-4 text-white" />
              </div>
              <div className="overflow-hidden">
                <h1 className="font-black text-black text-lg tracking-tight animate-pulse truncate">
                  Tezi.uz
                </h1>
                <p className="text-[9px] uppercase font-bold text-neutral-400 tracking-wider truncate">
                  Special TezPay ecosystem management system
                </p>
              </div>
            </div>
          ) : (
            <div className="w-8 h-8 rounded-md bg-black flex items-center justify-center font-bold text-white shrink-0">
              <Radio className="w-4 h-4 text-white" />
            </div>
          )}
          
          <button
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="p-1.5 hover:bg-neutral-100 rounded-lg text-neutral-400 hover:text-black transition duration-150 cursor-pointer"
            title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
          >
            {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
 
        {/* Main Navigation Menu */}
        <nav className="space-y-1.5 w-full">
          {!isCollapsed && (
            <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest pl-3 mb-2">
              {t.workspace}
            </p>
          )}

          {hasAccess('financier_workspace') && (
            <button
              id="nav-financier-workspace-btn"
              onClick={() => setActiveTab('financier_workspace')}
              className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group ${
                activeTab === 'financier_workspace'
                  ? 'bg-black text-white'
                  : 'hover:bg-neutral-100 text-neutral-600 hover:text-black'
              }`}
              title={t.pageFinancierWorkspace || 'Кабинет финансиста'}
            >
              <div className="flex items-center gap-3.5">
                <Wallet className={`w-4 h-4 ${activeTab === 'financier_workspace' ? 'text-white' : 'text-emerald-600'}`} />
                {!isCollapsed && <span>{t.pageFinancierWorkspace || 'Кабинет финансиста'}</span>}
              </div>
            </button>
          )}

          {hasAccess('projects') && (
            <button
              id="nav-projects-btn"
              onClick={() => setActiveTab('projects')}
              className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group ${
                activeTab === 'projects'
                  ? 'bg-black text-white'
                  : 'hover:bg-neutral-100 text-neutral-600 hover:text-black'
              }`}
              title={t.projectsAndIntegrations}
            >
              <div className="flex items-center gap-3.5">
                <FolderKanban className={`w-4 h-4 ${activeTab === 'projects' ? 'text-white' : 'text-black'}`} />
                {!isCollapsed && <span>{t.projectsAndIntegrations}</span>}
              </div>
              {!isCollapsed && (
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  activeTab === 'projects' ? 'bg-neutral-800 text-white' : 'bg-neutral-100 text-neutral-600'
                }`}>
                  {projectsCount}
                </span>
              )}
            </button>
          )}

          {hasAccess('timeline') && (
            <a
              id="nav-timeline-btn"
              href={timelineExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group hover:bg-neutral-100 text-neutral-600 hover:text-black`}
              title={lang === 'uz' ? 'Chiqishlar taymlayni (yangi oynada ochish)' : lang === 'en' ? 'Publication Timeline (open in new tab)' : 'Таймлайн выходов (открыть в новой вкладке)'}
            >
              <div className="flex items-center gap-3.5">
                <CalendarClock className="w-4 h-4 text-indigo-600 group-hover:text-indigo-700" />
                {!isCollapsed && (
                  <span>
                    {lang === 'uz' ? 'Chiqishlar taymlayni' : lang === 'en' ? 'Publication Timeline' : 'Таймлайн выходов'}
                  </span>
                )}
              </div>
              {!isCollapsed && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700">
                    SLA
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-neutral-400 group-hover:text-black transition-colors" />
                </div>
              )}
            </a>
          )}

          {hasAccess('kanban') && (
            <button
              id="nav-kanban-btn"
              onClick={() => setActiveTab('kanban')}
              className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group ${
                activeTab === 'kanban'
                  ? 'bg-black text-white'
                  : 'hover:bg-neutral-100 text-neutral-600 hover:text-black'
              }`}
              title={lang === 'uz' ? 'Jarayonlar Kanbani' : lang === 'en' ? 'Kanban Pipeline' : 'Канбан процессов'}
            >
              <div className="flex items-center gap-3.5">
                <Kanban className={`w-4 h-4 ${activeTab === 'kanban' ? 'text-white' : 'text-black'}`} />
                {!isCollapsed && <span>{lang === 'uz' ? 'Jarayonlar Kanbani' : lang === 'en' ? 'Kanban Pipeline' : 'Канбан процессов'}</span>}
              </div>
            </button>
          )}

          {hasAccess('requisites_directory') && (
            <button
              id="nav-requisites-directory-btn"
              onClick={() => setActiveTab('requisites_directory')}
              className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group ${
                activeTab === 'requisites_directory'
                  ? 'bg-black text-white'
                  : 'hover:bg-neutral-100 text-neutral-600 hover:text-black'
              }`}
              title={t.bloggerRequisitesNav || 'Реквизиты блогеров'}
            >
              <div className="flex items-center gap-3.5">
                <Receipt className={`w-4 h-4 ${activeTab === 'requisites_directory' ? 'text-white' : 'text-black'}`} />
                {!isCollapsed && <span>{t.bloggerRequisitesNav || 'Реквизиты блогеров'}</span>}
              </div>
            </button>
          )}

          {userRole !== 'product_manager' && hasAccess('reports') && (
            <button
              id="nav-reports-btn"
              onClick={() => setActiveTab('reports')}
              className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group ${
                activeTab === 'reports'
                  ? 'bg-black text-white'
                  : 'hover:bg-neutral-100 text-neutral-600 hover:text-black'
              }`}
              title={t.createReport}
            >
              <div className="flex items-center gap-3.5">
                <FilePlus className={`w-4 h-4 ${activeTab === 'reports' ? 'text-white' : 'text-black'}`} />
                {!isCollapsed && <span>{t.createReport}</span>}
              </div>
            </button>
          )}

          {userRole !== 'product_manager' && hasAccess('reports_feed') && (
            <button
              id="nav-reports-feed-btn"
              onClick={() => setActiveTab('reports_feed')}
              className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group ${
                activeTab === 'reports_feed'
                  ? 'bg-black text-white'
                  : 'hover:bg-neutral-100 text-neutral-600 hover:text-black'
              }`}
              title={t.reportsListTab || 'Reports List'}
            >
              <div className="flex items-center gap-3.5">
                <FileText className={`w-4 h-4 ${activeTab === 'reports_feed' ? 'text-white' : 'text-black'}`} />
                {!isCollapsed && <span>{t.reportsListTab || 'Reports List'}</span>}
              </div>
            </button>
          )}

          {hasAccess('other_payment_orders') && (
            <button
              id="nav-other-payment-orders-btn"
              onClick={() => setActiveTab('other_payment_orders')}
              className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group ${
                activeTab === 'other_payment_orders'
                  ? 'bg-black text-white'
                  : 'hover:bg-neutral-100 text-neutral-600 hover:text-black'
              }`}
              title={t.pageOtherPaymentOrders || 'Заказать платеж'}
            >
              <div className="flex items-center gap-3.5">
                <Banknote className={`w-4 h-4 ${activeTab === 'other_payment_orders' ? 'text-white' : 'text-black'}`} />
                {!isCollapsed && <span>{t.pageOtherPaymentOrders || 'Заказать платеж'}</span>}
              </div>
            </button>
          )}

          {hasAccess('bloggers') && (
            <button
              id="nav-bloggers-btn"
              onClick={() => setActiveTab('bloggers')}
              className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group ${
                activeTab === 'bloggers'
                  ? 'bg-black text-white'
                  : 'hover:bg-neutral-100 text-neutral-600 hover:text-black'
              }`}
              title={t.bloggersTab || (lang === 'ru' ? 'Блогеры' : lang === 'uz' ? 'Bloggerlar' : 'Bloggers')}
            >
              <div className="flex items-center gap-3.5">
                <Users className={`w-4 h-4 ${activeTab === 'bloggers' ? 'text-white' : 'text-black'}`} />
                {!isCollapsed && <span>{t.bloggersTab || (lang === 'ru' ? 'Блогеры' : lang === 'uz' ? 'Bloggerlar' : 'Bloggers')}</span>}
              </div>
            </button>
          )}

          {userRole === 'super_admin' && (
            <>
              <button
                id="nav-access-btn"
                onClick={() => setActiveTab('access')}
                className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group ${
                  activeTab === 'access'
                    ? 'bg-black text-white'
                    : 'hover:bg-neutral-100 text-neutral-600 hover:text-black'
                }`}
                title={t.accessTab}
              >
                <div className="flex items-center gap-3.5">
                  <Shield className={`w-4 h-4 ${activeTab === 'access' ? 'text-white' : 'text-black'}`} />
                  {!isCollapsed && <span>{t.accessTab}</span>}
                </div>
              </button>

              <a
                id="nav-logs-btn"
                href="/log-viewer"
                target="_blank"
                rel="noopener noreferrer"
                className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group hover:bg-neutral-100 text-neutral-600 hover:text-black`}
                title={lang === 'ru' ? 'Логи системы (открыть в новой вкладке)' : lang === 'uz' ? 'Tizim loglari (yangi oynada ochish)' : 'Log Viewer (open in new tab)'}
              >
                <div className="flex items-center gap-3.5">
                  <ScrollText className="w-4 h-4 text-black group-hover:text-black" />
                  {!isCollapsed && <span>Log Viewer</span>}
                </div>
                {!isCollapsed && (
                  <ExternalLink className="w-3.5 h-3.5 text-neutral-400 group-hover:text-black transition-colors" />
                )}
              </a>
            </>
          )}

          {userRole === 'super_admin' && (
            <>
              {!isCollapsed ? (
                <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest pl-3 pt-6 mb-2">
                  {t.bloggerPortal}
                </p>
              ) : (
                <div className="border-t border-neutral-100 my-4 w-full" />
              )}

              <button
                id="nav-blogger-btn"
                onClick={() => setActiveTab('blogger')}
                className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-4 py-2.5'} rounded-lg text-xs font-bold transition-all duration-150 group ${
                  activeTab === 'blogger'
                    ? 'bg-black text-white'
                    : 'hover:bg-neutral-100 text-neutral-600 hover:text-black'
                }`}
                title={t.bloggerWorkCabinet}
              >
                <div className="flex items-center gap-3.5">
                  <UserSquare2 className={`w-4 h-4 ${activeTab === 'blogger' ? 'text-white' : 'text-black'}`} />
                  {!isCollapsed && <span>{t.bloggerWorkCabinet}</span>}
                </div>
              </button>
            </>
          )}
        </nav>
      </div>

      <div>
        {/* Subdomain Switcher */}
        {!isCollapsed && userRole === 'super_admin' && (
          <div className="px-6 pt-3 pb-1 border-t border-neutral-100 bg-neutral-50/20">
            <div className="flex items-center justify-between text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-2">
              <span className="flex items-center gap-1">
                <Globe className="w-3.5 h-3.5 text-neutral-500" />
                {lang === 'ru' ? 'Субдомен' : 'Subdomen'}
              </span>
              <span className="text-black font-extrabold text-[11px]">
                {typeof window !== 'undefined' && (window.location.hostname.includes('2.tezi.uz') || new URLSearchParams(window.location.search).get('subdomain') === '2')
                  ? '2.tezi.uz'
                  : '1.tezi.uz'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1 bg-neutral-100 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  if (typeof window === 'undefined') return;
                  if (window.location.hostname.includes('tezi.uz')) {
                    window.location.href = `https://1.tezi.uz${window.location.pathname}${window.location.search}`;
                  } else {
                    const url = new URL(window.location.href);
                    url.searchParams.set('subdomain', '1');
                    window.location.href = url.toString();
                  }
                }}
                className={`py-1 text-[10px] font-black rounded-md transition cursor-pointer ${
                  (typeof window !== 'undefined' && (window.location.hostname.startsWith('1.') || new URLSearchParams(window.location.search).get('subdomain') === '1' || (!window.location.hostname.startsWith('2.') && !new URLSearchParams(window.location.search).get('subdomain'))))
                    ? 'bg-black text-white shadow-xs'
                    : 'text-neutral-600 hover:text-black hover:bg-neutral-200'
                }`}
              >
                1.tezi.uz
              </button>
              <button
                type="button"
                onClick={() => {
                  if (typeof window === 'undefined') return;
                  if (window.location.hostname.includes('tezi.uz')) {
                    window.location.href = `https://2.tezi.uz${window.location.pathname}${window.location.search}`;
                  } else {
                    const url = new URL(window.location.href);
                    url.searchParams.set('subdomain', '2');
                    window.location.href = url.toString();
                  }
                }}
                className={`py-1 text-[10px] font-black rounded-md transition cursor-pointer ${
                  (typeof window !== 'undefined' && (window.location.hostname.startsWith('2.') || new URLSearchParams(window.location.search).get('subdomain') === '2'))
                    ? 'bg-black text-white shadow-xs'
                    : 'text-neutral-600 hover:text-black hover:bg-neutral-200'
                }`}
              >
                2.tezi.uz
              </button>
            </div>
          </div>
        )}

        {/* Language Switcher */}
        <div className={`py-4 border-t border-neutral-100 bg-neutral-50/30 ${isCollapsed ? 'px-2' : 'px-6'}`}>
          {!isCollapsed && (
            <div className="flex items-center gap-1.5 text-[10px] font-bold text-neutral-400 uppercase tracking-widest mb-2.5">
              <Globe className="w-3.5 h-3.5" />
              <span>{t.language}</span>
            </div>
          )}
          <div className={`grid ${isCollapsed ? 'grid-cols-1 gap-1' : 'grid-cols-3 gap-1'} bg-neutral-100 p-1 rounded-lg`}>
            {(['ru', 'uz', 'en'] as const).map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                className={`py-1 text-[10px] font-extrabold uppercase rounded-md transition ${
                  lang === l
                    ? 'bg-black text-white shadow-xs'
                    : 'text-neutral-500 hover:text-black hover:bg-neutral-200'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        {/* Profile Card and Logout */}
        <div className={`p-4 border-t border-neutral-100 bg-neutral-50/50 text-left ${isCollapsed ? 'flex flex-col items-center gap-3' : ''}`}>
          {isCollapsed ? (
            <div className="flex flex-col items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-black text-white flex items-center justify-center font-bold shrink-0" title={userEmail}>
                <User className="w-4 h-4" />
              </div>
              <button
                onClick={onLogout}
                className="p-1.5 text-neutral-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition duration-150 shrink-0 cursor-pointer"
                title={t.logoutBtn}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 bg-white border border-neutral-200/60 p-3 rounded-xl shadow-2xs">
                <div className="flex items-center gap-2.5 overflow-hidden">
                  <div className="w-8 h-8 rounded-lg bg-black text-white flex items-center justify-center font-bold shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                  <div className="overflow-hidden">
                    <h4 className="text-[11px] font-black text-neutral-900 truncate leading-tight" title={currentUser?.telegramUsername || userEmail}>
                      {currentUser?.telegramUsername || userEmail}
                    </h4>
                    <div className="flex items-center gap-1.5 mt-1">
                      <p className="text-[9px] font-bold text-neutral-500 uppercase tracking-wider leading-none">
                        {userRole === 'super_admin'
                          ? t.roleSuperAdmin
                          : userRole === 'pr_manager'
                            ? 'PR Manager'
                            : userRole === 'financier'
                              ? (lang === 'ru' ? 'Финансист' : lang === 'uz' ? 'Moliyachi' : 'Financier')
                              : userRole === 'executive'
                                ? (lang === 'ru' ? 'Руководство' : lang === 'uz' ? 'Rahbariyat' : 'Executive')
                                : 'Product'}
                      </p>
                    </div>
                  </div>
                </div>
                <button
                  onClick={onLogout}
                  className="p-1.5 text-neutral-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition duration-150 shrink-0 cursor-pointer"
                  title={t.logoutBtn}
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>

              {currentUser && (
                <button
                  type="button"
                  onClick={() => setSecurityModalOpen(true)}
                  className="w-full py-2 px-3 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-200 text-neutral-700 font-extrabold text-[10px] flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-black" />
                  <span>
                    {lang === 'ru'
                      ? 'Активные устройства'
                      : lang === 'uz'
                        ? 'Faol qurilmalar'
                        : 'Active sessions'}
                  </span>
                </button>
              )}
            </div>
          )}
          
          {!isCollapsed && (
            <div className="flex items-center gap-2 text-[9px] font-bold text-neutral-400 uppercase tracking-wider mt-3 pl-1">
              <Layers className="w-3.5 h-3.5 text-neutral-400" />
              <span>{t.systemActive}</span>
            </div>
          )}
        </div>
      </div>

      {currentUser && (
        <SecuritySettingsModal
          isOpen={securityModalOpen}
          onClose={() => setSecurityModalOpen(false)}
          user={currentUser}
          lang={lang}
        />
      )}
    </aside>
  );
}
