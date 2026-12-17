import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Building2,
  Users,
  TrendingUp,
  Receipt,
  Landmark,
  ArrowLeftRight,
  FileSpreadsheet,
  BarChart3,
  ShieldCheck,
  Settings,
  LogOut,
  Menu,
  X,
  User as UserIcon,
  Layers,
  FileText,
  Coins,
  BookOpen,
  Sparkles,
  MessagesSquare,
  Bell,
  Database,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { hasPermission, isAdmin, isVerifier, isDataEntry, PERMISSIONS } from '../utils/permissions.js';
import { verificationAPI } from '../services/api.js';
import { useCommunications } from '../communications/CommunicationsProvider.jsx';
import logo from '../assets/image/logo.png';

export function MainLayout({
  user,
  currentView,
  onViewChange,
  onLogout,
  onOpenTerminal,
  sidebarHidden = false,
  onToggleSidebar,
  children,
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [portalBtnHover, setPortalBtnHover] = useState(false);
  const [communicationNotificationsOpen, setCommunicationNotificationsOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const userIsAdmin = isAdmin(user);
  const userIsVerifier = isVerifier(user);
  const userIsDataEntry = isDataEntry(user);
  const {
    authorized: communicationsAuthorized,
    unreadCount: communicationsUnread,
    toast: communicationToast,
    notifications: communicationNotifications = [],
  } = useCommunications();
  const canEnterData = hasPermission(user, PERMISSIONS.ENTER_DATA);
  const canManageSettings = hasPermission(user, PERMISSIONS.MANAGE_SETTINGS);

  useEffect(() => {
    if (!userIsAdmin && !userIsVerifier) return;

    let isMounted = true;
    const fetchPendingCount = async () => {
      try {
        const sumRes = await verificationAPI.getSummary({ silentLoading: true });
        const data = sumRes.data || sumRes || {};
        const count = typeof data.totalPendingCount === 'number' ? data.totalPendingCount : 0;
        if (isMounted) {
          setPendingCount(count);
        }
      } catch (err) {
        // Silently fail if unauthorized or network error
      }
    };

    fetchPendingCount();
    const interval = setInterval(fetchPendingCount, 15000); // refresh every 15s
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [userIsAdmin, userIsVerifier]);

  const navigationItems = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      status: 'active',
      badge: 'Core',
      badgeColor: 'bg-blue-100 text-blue-800 border-blue-200',
    },
    ...(communicationsAuthorized
      ? [{
          id: 'communications',
          label: 'Messages & Calls',
          icon: MessagesSquare,
          status: 'active',
          badge: communicationsUnread > 0
            ? `${communicationsUnread} unread`
            : communicationToast
              ? 'New message'
              : '',
          badgeColor: 'bg-rose-100 text-rose-700 border-rose-200',
        }]
      : []),
    {
      id: 'ledgers',
      label: 'Ledgers',
      icon: BookOpen,
      status: 'active',
      permission: PERMISSIONS.VIEW_FINANCIALS,
      badge: 'Journal',
      badgeColor: 'bg-blue-100 text-blue-800 border-blue-200',
    },
    ...(userIsAdmin || userIsDataEntry
      ? [
          {
            id: 'staff',
            label: 'Staff HR',
            icon: Users,
            status: 'active',
            permission: userIsAdmin ? PERMISSIONS.MANAGE_USERS : PERMISSIONS.ENTER_DATA,
            badge: 'HR / Payroll',
            badgeColor: 'bg-purple-100 text-purple-800 border-purple-200',
          },
        ]
      : []),
    ...(userIsAdmin
      ? [
          {
            id: 'chart-of-accounts',
            label: 'Chart of Accounts',
            icon: Layers,
            status: 'active',
            badge: 'Admin',
            badgeColor: 'bg-teal-100 text-teal-800 border-teal-200',
          },
        ]
      : []),
    ...(userIsVerifier || userIsAdmin
      ? [
          {
            id: 'verification',
            label: 'Verification Queue',
            icon: ShieldCheck,
            status: 'active',
            badge: pendingCount > 0 ? `${pendingCount} Pending` : '0 Pending',
            badgeColor: pendingCount > 0
              ? 'bg-rose-500 text-white border-rose-600 font-extrabold animate-pulse text-white-keep'
              : 'bg-amber-100 text-amber-800 border-amber-200',
          },
        ]
      : []),
    ...(userIsDataEntry || userIsAdmin || userIsVerifier
      ? [
          {
            id: 'operational',
            label: 'Accountant (Data Entry) Terminal',
            icon: Receipt,
            status: 'active',
            badge: 'Operator',
            badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200',
          },
        ]
      : []),
    {
      id: 'properties',
      label: 'Properties',
      icon: Building2,
      status: 'active',
      permission: PERMISSIONS.VIEW_FINANCIALS,
      badge: 'Portfolio',
      badgeColor: 'bg-slate-100 text-slate-700 border-slate-200',
    },
    ...(userIsDataEntry && !hasPermission(user, PERMISSIONS.VIEW_FINANCIALS)
      ? [
          {
            id: 'tenants',
            label: 'Tenants',
            icon: Users,
            status: 'active',
            // No permission guard needed — the spread condition already restricts it
            badge: 'Active',
            badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200',
          },
        ]
      : [
          {
            id: 'tenants',
            label: 'Tenants',
            icon: Users,
            status: 'active',
            permission: PERMISSIONS.VIEW_FINANCIALS,
            badge: 'Active',
            badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200',
          },
        ]),
    {
      id: 'agreements',
      label: 'Agreements',
      icon: FileText,
      status: 'active',
      permission: PERMISSIONS.VIEW_FINANCIALS,
      badge: 'Active',
      badgeColor: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    },
    {
      id: 'rent-due',
      label: 'Rent Due',
      icon: Receipt,
      status: 'active',
      permission: (userIsDataEntry || userIsAdmin || userIsVerifier) ? undefined : PERMISSIONS.VIEW_FINANCIALS,
      badge: 'Billing',
      badgeColor: 'bg-amber-100 text-amber-800 border-amber-200',
    },
    {
      id: 'income',
      label: 'Rent Received',
      icon: TrendingUp,
      status: 'active',
      permission: (userIsDataEntry || userIsAdmin || userIsVerifier) ? undefined : PERMISSIONS.VIEW_FINANCIALS,
      badge: 'Active',
      badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    },
    {
      id: 'other-income',
      label: 'Other Income',
      icon: Coins,
      status: 'active',
      permission: PERMISSIONS.ENTER_DATA,
      badge: 'Active',
      badgeColor: 'bg-teal-100 text-teal-800 border-teal-200',
    },
    {
      id: 'accounts',
      label: 'Accounts',
      icon: Landmark,
      status: 'active',
      permission: (userIsDataEntry || userIsAdmin || userIsVerifier) ? undefined : PERMISSIONS.MANAGE_MASTER_DATA,
      badge: 'Active',
      badgeColor: 'bg-blue-100 text-blue-800 border-blue-200',
    },
    {
      id: 'transfers',
      label: 'Transfers',
      icon: ArrowLeftRight,
      status: 'active',
      permission: PERMISSIONS.ENTER_DATA,
      badge: 'Active',
      badgeColor: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    },
    {
      id: 'transactions',
      label: 'Transactions',
      icon: FileSpreadsheet,
      status: 'active',
      permission: PERMISSIONS.VIEW_FINANCIALS,
      badge: 'Ledger',
      badgeColor: 'bg-slate-100 text-slate-700 border-slate-200',
    },
    {
      id: 'reports',
      label: 'Reports',
      icon: BarChart3,
      status: 'active',
      permission: PERMISSIONS.VIEW_FINANCIALS,
      badge: 'Financial',
      badgeColor: 'bg-violet-100 text-violet-800 border-violet-200',
    },
    {
      id: 'ai-finance-assistant',
      label: 'AI Finance Assistant',
      icon: Sparkles,
      status: 'active',
      permission: PERMISSIONS.VIEW_FINANCIALS,
      badge: 'AI',
      badgeColor: 'bg-indigo-600 text-white font-bold',
    },
    {
      id: 'monthly-reports',
      label: 'Monthly Reports',
      icon: FileText,
      status: 'active',
      permission: PERMISSIONS.EXPORT_REPORTS,
      badge: 'Publish',
      badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    },
    {
      id: 'users',
      label: 'Users',
      icon: ShieldCheck,
      status: userIsAdmin ? 'active' : 'locked',
      badge: userIsAdmin ? 'Admin' : 'Restricted',
      badgeColor: userIsAdmin
        ? 'bg-indigo-100 text-indigo-800 border-indigo-200'
        : 'bg-slate-100 text-slate-400 border-slate-200',
      permission: PERMISSIONS.MANAGE_USERS,
    },
    ...(userIsAdmin
      ? [
          {
            id: 'backup',
            label: 'Database Backup',
            icon: Database,
            status: 'active',
            badge: 'Admin',
            badgeColor: 'bg-purple-100 text-purple-800 border-purple-200',
            permission: PERMISSIONS.MANAGE_SETTINGS,
          },
        ]
      : []),
  ];

  const visibleNavigationItems = navigationItems.filter(
    (item) => !item.permission || hasPermission(user, item.permission)
  );

  const handleNavClick = (item) => {
    if (item.status === 'active') {
      onViewChange(item.id);
      setMobileMenuOpen(false);
    }
  };

  const handleBackToPortal = () => {
    const PORTAL_URL = 'https://pixxtech.vercel.app';

    // If inside Central Portal iframe, notify parent portal and redirect the main window
    if (window.top && window.top !== window.self) {
      try {
        window.top.postMessage('PIXXTECH_RETURN', '*');
        window.top.location.href = PORTAL_URL;
      } catch (e) {
        window.location.href = PORTAL_URL;
      }
    } else {
      // If opened directly in a browser tab
      window.location.href = PORTAL_URL;
    }
  };

  return (
    <div className="h-screen overflow-hidden bg-slate-50 text-slate-900 flex flex-col font-sans">
      {/* Top Header */}
      <header className="shrink-0 sticky top-0 z-40 h-16 sm:h-20 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-2.5 sm:px-6 lg:px-8 py-0 flex items-center justify-between shadow-2xs">
        {/* Left Branding */}
        <div className="flex items-center gap-2 sm:gap-3.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 rounded-xl bg-slate-100 text-slate-700 hover:text-slate-900 hover:bg-slate-200/80 transition"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="h-10 w-10 sm:h-14 sm:w-14 rounded-xl sm:rounded-2xl p-1 bg-gradient-to-b from-slate-50 to-slate-100 border border-slate-200/80 shadow-2xs flex items-center justify-center shrink-0">
              <img
                src={logo}
                alt="Pixx Technologies logo"
                className="pixx-logo-spin h-full w-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <h1 className="text-xs sm:text-base font-black text-slate-900 tracking-tight leading-none">
                  Pakistan Expense Tracker
                </h1>
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200/80 hidden xl:inline-block">
                  PK ERP
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500 mt-1 hidden sm:block">
                Corporate Expense Tracker & Enterprise Ledger System &bull; by Pixx Technologies
              </p>
            </div>
          </div>

          {/* Desktop Toggle Sidebar Button */}
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition shadow-2xs active:scale-95 cursor-pointer whitespace-nowrap ml-1 ${
                sidebarHidden
                  ? 'bg-sky-50 text-sky-700 border-sky-300 hover:bg-sky-100'
                  : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
              }`}
              title={sidebarHidden ? 'Show Sidebar Navigation' : 'Hide Sidebar Navigation'}
            >
              {sidebarHidden ? (
                <>
                  <PanelLeftOpen size={16} className="text-sky-600" />
                  <span className="hidden xl:inline">Show Sidebar</span>
                </>
              ) : (
                <>
                  <PanelLeftClose size={16} className="text-slate-600" />
                  <span className="hidden xl:inline">Hide Sidebar</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Right User & Actions */}
        <div className="flex items-center gap-1.5 sm:gap-3.5">
          {/* Status Indicator */}
          <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-xs font-bold text-emerald-800 shadow-2xs">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <span>API Online</span>
          </div>

          {/* Operational Tools Jump */}
          {onOpenTerminal && (
            <button
              onClick={onOpenTerminal}
              className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-700 hover:to-indigo-800 text-white shadow-sm hover:shadow transition transform active:scale-95 text-white-keep"
              title="Open operational voucher entry & reporting terminal"
            >
              <Sparkles size={14} className="text-amber-300" />
              <span className="hidden md:inline">
                Voucher Entry Terminal
              </span>
              <span className="md:hidden">Terminal</span>
            </button>
          )}

          {communicationsAuthorized && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setCommunicationNotificationsOpen((open) => !open)}
                className="relative rounded-xl p-2.5 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                aria-label={`Open communication notifications${communicationsUnread ? `, ${communicationsUnread} unread messages` : ''}`}
                aria-expanded={communicationNotificationsOpen}
                title="Communication notifications"
              >
                <Bell size={20} />
                {communicationsUnread > 0 && (
                  <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {communicationsUnread > 99 ? '99+' : communicationsUnread}
                  </span>
                )}
              </button>
              {communicationNotificationsOpen && (
                <div className="absolute right-0 top-full z-50 mt-2 w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <h2 className="text-sm font-bold text-slate-900">Messages & Calls</h2>
                    <button type="button" onClick={() => {
                      setCommunicationNotificationsOpen(false);
                      onViewChange('communications');
                    }} className="text-xs font-semibold text-indigo-600 hover:text-indigo-800">
                      Open chat
                    </button>
                  </div>
                  {communicationNotifications.length ? (
                    <ul className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {communicationNotifications.map((notification) => (
                        <li key={notification.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setCommunicationNotificationsOpen(false);
                              onViewChange('communications');
                            }}
                            className="block w-full px-4 py-3 text-left hover:bg-slate-50"
                          >
                            <span className="flex items-center justify-between gap-3">
                              <span className="truncate text-sm font-semibold text-slate-800">{notification.title}</span>
                              <time className="shrink-0 text-[10px] text-slate-400" dateTime={notification.createdAt}>
                                {notification.createdAt ? new Date(notification.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}
                              </time>
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-slate-500">{notification.body}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-4 py-5 text-center text-sm text-slate-500">No new message notifications.</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* User Profile Pill */}
          <div className="flex items-center gap-2.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200/80 px-3 py-1.5 rounded-xl transition shadow-2xs">
            <div className="h-8 w-8 rounded-lg bg-gradient-to-tr from-slate-900 via-slate-800 to-blue-900 text-white font-black text-xs shadow-2xs flex items-center justify-center border border-slate-300/40 shrink-0">
              <UserIcon size={15} className="text-white-keep" />
            </div>
            <div className="text-left hidden sm:block">
              <div className="text-xs font-black text-slate-900 leading-tight">
                {user?.name || 'Authorized User'}
              </div>
              <div className="flex items-center gap-1 mt-0.5">
                <span
                  className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                    userIsAdmin
                      ? 'bg-indigo-50 text-indigo-800 border-indigo-200/90'
                      : userIsVerifier
                      ? 'bg-amber-50 text-amber-800 border-amber-200/90'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200/90'
                  }`}
                >
                  {userIsAdmin ? 'ADMINISTRATOR' : userIsVerifier ? 'VERIFIER' : 'ACCOUNTANT (DATA ENTRY)'}
                </span>
              </div>
            </div>
          </div>

          {/* Back to Central Portal Button */}
          <button
            type="button"
            onClick={handleBackToPortal}
            onMouseEnter={() => setPortalBtnHover(true)}
            onMouseLeave={() => setPortalBtnHover(false)}
            className="flex items-center gap-1.5 transition active:scale-95 cursor-pointer whitespace-nowrap shadow-2xs"
            style={{
              backgroundColor: portalBtnHover ? 'rgba(56, 189, 248, 0.22)' : 'rgba(56, 189, 248, 0.12)',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              color: '#38BDF8',
              padding: '6px 14px',
              fontSize: '12px',
              fontWeight: 600,
              borderRadius: '8px',
              transition: 'all 0.15s ease',
            }}
            title="Return to Pixx Technologies Central Portal"
          >
            <span>← PixxTech Portal</span>
          </button>

          {/* Logout Button */}
          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100/90 text-rose-700 border border-rose-200/80 text-xs font-bold transition shadow-2xs hover:shadow-xs active:scale-95"
            title="Sign out of system"
          >
            <LogOut size={15} />
            <span className="hidden md:inline">Logout</span>
          </button>
        </div>
      </header>

      {/* Body: Sidebar + Main Content */}
      <div className="min-h-0 flex-1 flex overflow-hidden">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden md:flex flex-col bg-white border-r border-slate-200 shrink-0 shadow-xs transition-all duration-300 ease-in-out ${
            sidebarHidden ? 'w-0 overflow-hidden border-none opacity-0 pointer-events-none' : 'w-72 opacity-100'
          }`}
          aria-hidden={sidebarHidden}
        >
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div className="text-xs uppercase font-black tracking-wider text-slate-700 flex items-center gap-2">
              <Layers size={16} className="text-blue-600" />
              Navigation Modules
            </div>
            {onToggleSidebar && (
              <button
                type="button"
                onClick={onToggleSidebar}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                title="Hide Sidebar Navigation"
              >
                <PanelLeftClose size={16} />
              </button>
            )}
          </div>

          <nav className="flex-1 overflow-y-auto p-3 space-y-1.5">
            {visibleNavigationItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentView === item.id;
              const isItemActive = item.status === 'active';

              return (
                <button
                  key={item.id}
                  disabled={!isItemActive}
                  onClick={() => handleNavClick(item)}
                  className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-bold transition min-h-[50px] ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-md font-black text-white-keep'
                      : isItemActive
                      ? 'text-slate-900 hover:bg-slate-100 hover:text-blue-700 font-bold'
                      : 'text-slate-400 cursor-not-allowed opacity-60 hover:bg-transparent'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <span className="relative">
                      <Icon size={21} className={isActive ? 'text-white-keep' : isItemActive ? 'text-slate-700' : 'text-slate-400'} />
                      {item.id === 'communications' && communicationToast && (
                        <span className="absolute -right-1 -top-1 h-2.5 w-2.5 animate-ping rounded-full bg-rose-500" />
                      )}
                    </span>
                    <span className="text-[15px] font-bold leading-none">{item.label}</span>
                  </div>

                  {item.badge && (
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-md border ${
                        isActive
                          ? item.id === 'verification' && pendingCount > 0
                            ? 'bg-rose-500 text-white border-rose-400 font-extrabold text-white-keep animate-pulse'
                            : 'bg-blue-700 text-white border-blue-500 text-white-keep'
                          : item.badgeColor
                      } ${item.id === 'communications' && (communicationsUnread > 0 || communicationToast) ? 'animate-pulse' : ''}`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Sidebar Footer */}
          <div className="p-4 border-t border-slate-200 bg-slate-50 text-xs text-slate-600">
            <div>
              <div className="text-[11px] uppercase font-bold tracking-wider text-slate-500">Software Developer</div>
              <div className="text-sm font-black text-slate-900">Rizwan Ullah</div>
              <div className="text-xs font-bold text-blue-700">by Pixx Technologies</div>
            </div>
          </div>
        </aside>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            {/* Backdrop */}
            <div
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />

            {/* Slide-over Drawer */}
            <div className="relative w-72 max-w-[85%] bg-white border-r border-slate-200 flex flex-col z-10 shadow-xl">
              <div className="p-4 border-b border-slate-200 flex items-center justify-between">
                <div className="text-sm font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
                  <Layers size={18} className="text-blue-600" />
                  Navigation
                </div>
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1 rounded bg-slate-100 text-slate-600 hover:text-slate-900"
                >
                  <X size={20} />
                </button>
              </div>

              <nav className="flex-1 overflow-y-auto p-3 space-y-1.5">
                {visibleNavigationItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentView === item.id;
                  const isItemActive = item.status === 'active';

                  return (
                    <button
                      key={item.id}
                      disabled={!isItemActive}
                      onClick={() => handleNavClick(item)}
                      className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-bold transition min-h-[48px] ${
                        isActive
                          ? 'bg-blue-600 text-white font-black text-white-keep'
                          : isItemActive
                          ? 'text-slate-900 hover:bg-slate-100'
                          : 'text-slate-400 cursor-not-allowed opacity-60'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="relative">
                          <Icon size={20} />
                          {item.id === 'communications' && communicationToast && (
                            <span className="absolute -right-1 -top-1 h-2.5 w-2.5 animate-ping rounded-full bg-rose-500" />
                          )}
                        </span>
                        <span className="text-[15px] font-bold">{item.label}</span>
                      </div>
                      {item.badge && (
                        <span className={`text-xs font-bold px-2.5 py-0.5 rounded-md border ${
                          isActive
                            ? item.id === 'verification' && pendingCount > 0
                              ? 'bg-rose-500 text-white border-rose-400 font-extrabold text-white-keep animate-pulse'
                              : 'bg-blue-700 text-white border-blue-500 text-white-keep'
                            : item.badgeColor
                        } ${item.id === 'communications' && (communicationsUnread > 0 || communicationToast) ? 'animate-pulse' : ''}`}>
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="p-4 border-t border-slate-200 text-xs text-slate-600 bg-slate-50 space-y-3">
                <button
                  type="button"
                  onClick={handleBackToPortal}
                  className="w-full flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer whitespace-nowrap shadow-2xs hover:bg-[rgba(56,189,248,0.22)]"
                  style={{
                    backgroundColor: 'rgba(56, 189, 248, 0.12)',
                    border: '1px solid rgba(56, 189, 248, 0.4)',
                    color: '#38BDF8',
                    padding: '8px 14px',
                    fontSize: '12px',
                    fontWeight: 600,
                    borderRadius: '8px',
                    transition: 'all 0.15s ease',
                  }}
                  title="Return to Pixx Technologies Central Portal"
                >
                  <span>← PixxTech Portal</span>
                </button>
                <div>Logged in as: <strong className="text-slate-900 font-bold">{user?.name}</strong></div>
                <div className="text-[11px] text-slate-400 mt-1">Pakistan Expense Tracker &bull; by Pixx Technologies</div>
              </div>
            </div>
          </div>
        )}

        {/* Main Scrollable Content Area */}
        <main className="min-w-0 min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-slate-50 p-0 transition-all duration-300">
          <div className="w-full space-y-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

export default MainLayout;
