import React, { lazy, Suspense, useState, useEffect } from 'react';
import { MainLayout } from './layouts/MainLayout.jsx';
const AiFinanceAssistantPage = lazy(() => import('./pages/AiFinanceAssistantPage.jsx').then((m) => ({ default: m.AiFinanceAssistantPage })));
const DashboardHome = lazy(() => import('./pages/DashboardHome.jsx').then((m) => ({ default: m.DashboardHome })));
const UserManager = lazy(() => import('./pages/UserManager.jsx').then((m) => ({ default: m.UserManager })));
const PropertiesPage = lazy(() => import('./pages/PropertiesPage.jsx').then((m) => ({ default: m.PropertiesPage })));
const PropertyDetailPage = lazy(() => import('./pages/PropertyDetailPage.jsx').then((m) => ({ default: m.PropertyDetailPage })));
const TenantsPage = lazy(() => import('./pages/TenantsPage.jsx').then((m) => ({ default: m.TenantsPage })));
const TenantDetailPage = lazy(() => import('./pages/TenantDetailPage.jsx').then((m) => ({ default: m.TenantDetailPage })));
const AgreementsPage = lazy(() => import('./pages/AgreementsPage.jsx').then((m) => ({ default: m.AgreementsPage })));
const RentDuePage = lazy(() => import('./pages/RentDuePage.jsx').then((m) => ({ default: m.RentDuePage })));
const RentReceivedPage = lazy(() => import('./pages/RentReceivedPage.jsx').then((m) => ({ default: m.RentReceivedPage })));
const AccountsPage = lazy(() => import('./pages/AccountsPage.jsx').then((m) => ({ default: m.AccountsPage })));
const ChartOfAccountsPage = lazy(() => import('./pages/ChartOfAccountsPage.jsx').then((m) => ({ default: m.ChartOfAccountsPage })));
const AccountLedgerPage = lazy(() => import('./pages/AccountLedgerPage.jsx').then((m) => ({ default: m.AccountLedgerPage })));
const LedgersPage = lazy(() => import('./pages/LedgersPage.jsx').then((m) => ({ default: m.LedgersPage })));
const TransfersPage = lazy(() => import('./pages/TransfersPage.jsx').then((m) => ({ default: m.TransfersPage })));
const TransactionsPage = lazy(() => import('./pages/TransactionsPage.jsx').then((m) => ({ default: m.TransactionsPage })));
const OtherIncomePage = lazy(() => import('./pages/OtherIncomePage.jsx').then((m) => ({ default: m.OtherIncomePage })));
const FinancialReportsPage = lazy(() => import('./pages/FinancialReportsPage.jsx').then((m) => ({ default: m.FinancialReportsPage })));
const MonthlyReportsHistoryPage = lazy(() => import('./pages/MonthlyReportsHistoryPage.jsx').then((m) => ({ default: m.MonthlyReportsHistoryPage })));
const DataEntryDashboard = lazy(() => import('./pages/DataEntryDashboard.jsx').then((m) => ({ default: m.DataEntryDashboard })));
const AdminPublisherDashboard = lazy(() => import('./pages/AdminPublisherDashboard.jsx').then((m) => ({ default: m.AdminPublisherDashboard })));
const VerifierDashboard = lazy(() => import('./pages/VerifierDashboard.jsx').then((m) => ({ default: m.VerifierDashboard })));
const StaffPage = lazy(() => import('./pages/StaffPage.jsx').then((m) => ({ default: m.StaffPage })));
const MessagesCallsPage = lazy(() => import('./pages/MessagesCallsPage.jsx').then((m) => ({ default: m.MessagesCallsPage })));
const AttendanceTakerApp = lazy(() => import('./pages/AttendanceTakerApp.jsx').then((m) => ({ default: m.AttendanceTakerApp })));
const DatabaseBackupSection = lazy(() => import('./components/DatabaseBackupSection.jsx').then((m) => ({ default: m.DatabaseBackupSection })));
import { LoginForm } from './components/LoginForm.jsx';
import { CommunicationsProvider, canUseCommunications } from './communications/CommunicationsProvider.jsx';
import { SystemUpdateProvider } from './context/SystemUpdateContext.jsx';
import { SystemUpdateManager } from './components/updates/SystemUpdateManager.jsx';
import { DuroodLoader } from './components/DuroodLoader.jsx';
import { GlobalDuroodLoader } from './components/GlobalDuroodLoader.jsx';
import loadingImg from './assets/image/loading.png';
import loadingMobileImg from './assets/image/loadingmb.jpg';
import { authAPI } from './services/api.js';
import { hasPermission, isAdmin, isVerifier, isDataEntry, PERMISSIONS } from './utils/permissions.js';

const sectionFromPath = (pathname) => {
  const pathSection = pathname.replace(/^\/+|\/+$/g, '');
  return pathSection || 'dashboard';
};

const pathForSection = (section) => (section === 'dashboard' ? '/' : `/${section}`);

const SECTION_PERMISSIONS = {
  'ai-finance-assistant': PERMISSIONS.VIEW_FINANCIALS,
  ledgers: PERMISSIONS.ENTER_DATA,
  properties: PERMISSIONS.VIEW_FINANCIALS,
  tenants: PERMISSIONS.VIEW_FINANCIALS,
  agreements: PERMISSIONS.VIEW_FINANCIALS,
  'rent-due': PERMISSIONS.ENTER_DATA,
  income: PERMISSIONS.ENTER_DATA,
  'rent-received': PERMISSIONS.ENTER_DATA,
  'other-income': PERMISSIONS.ENTER_DATA,
  expenses: PERMISSIONS.ENTER_DATA,
  operational: PERMISSIONS.ENTER_DATA,
  accounts: PERMISSIONS.MANAGE_MASTER_DATA,
  'account-ledger': PERMISSIONS.VIEW_FINANCIALS,
  transfers: PERMISSIONS.ENTER_DATA,
  transactions: PERMISSIONS.VIEW_FINANCIALS,
  reports: PERMISSIONS.VIEW_FINANCIALS,
  'monthly-reports': PERMISSIONS.EXPORT_REPORTS,
  users: PERMISSIONS.MANAGE_USERS,
  backup: PERMISSIONS.MANAGE_SETTINGS,
  staff: PERMISSIONS.ENTER_DATA,
  settings: PERMISSIONS.MANAGE_SETTINGS,
};

const getAccessibleSection = (section, user) => {
  if (section === 'communications' && !canUseCommunications(user)) {
    return 'dashboard';
  }
  if ((section === 'chart-of-accounts' || section === 'backup') && !isAdmin(user)) {
    return 'dashboard';
  }
  if (section === 'tenants' && isDataEntry(user)) {
    return section;
  }
  if ((section === 'rent-due' || section === 'income' || section === 'rent-received') && isDataEntry(user)) {
    return section;
  }
  if ((section === 'ledgers' || section === 'reports' || section === 'monthly-reports' || section === 'account-ledger' || section === 'transactions') && isDataEntry(user)) {
    return section;
  }
  if (section === 'expenses') {
    return 'dashboard';
  }
  const requiredPermission = SECTION_PERMISSIONS[section];
  if (requiredPermission && !hasPermission(user, requiredPermission)) {
    return 'dashboard';
  }
  return section;
};

function AppContent() {
  const [user, setUser] = useState(null);
  const [assistantConversation, setAssistantConversation] = useState({ owner: null, messages: [] });
  const assistantMessages = assistantConversation.owner === user?._id ? assistantConversation.messages : [];
  const setAssistantMessages = update => setAssistantConversation(previous => ({
    owner: user?._id,
    messages: typeof update === 'function' ? update(previous.owner === user?._id ? previous.messages : []) : update,
  }));
  useEffect(() => { setAssistantConversation({ owner: null, messages: [] }); }, [user?._id]);
  const [currentSection, setCurrentSection] = useState(() => sectionFromPath(window.location.pathname));
  const [selectedPropertyId, setSelectedPropertyId] = useState(null);
  const [selectedTenantId, setSelectedTenantId] = useState(null);
  const [selectedAccountId, setSelectedAccountId] = useState(null);
  const [ledgerParams, setLedgerParams] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sidebarHidden, setSidebarHidden] = useState(() => {
    try {
      return (
        localStorage.getItem('pak_expense_sidebar_hidden') === 'true' ||
        localStorage.getItem('pixx_hide_sidebar') === 'true'
      );
    } catch {
      return false;
    }
  });

  const handleToggleSidebar = () => {
    setSidebarHidden((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pak_expense_sidebar_hidden', String(next));
        localStorage.setItem('pixx_hide_sidebar', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Initialize auth state from localStorage
  useEffect(() => {
    let isMounted = true;
    const minSplash = new Promise((resolve) => setTimeout(resolve, 650));

    const initAuth = async () => {
      const token = localStorage.getItem('token');
      const cachedUser = localStorage.getItem('user');

      if (token && cachedUser) {
        try {
          const parsedUser = JSON.parse(cachedUser);
          if (isMounted) {
            setUser(parsedUser);
            const initialSection = getAccessibleSection(
              sectionFromPath(window.location.pathname),
              parsedUser
            );
            setCurrentSection(initialSection);
            if (initialSection === 'dashboard' && window.location.pathname !== '/') {
              window.history.replaceState({}, '', '/');
            }
          }

          // Silently verify with backend
          const res = await authAPI.getMe({ silentLoading: true });
          if (res?.user && isMounted) {
            setUser(res.user);
            localStorage.setItem('user', JSON.stringify(res.user));
            const verifiedSection = getAccessibleSection(
              sectionFromPath(window.location.pathname),
              res.user
            );
            setCurrentSection(verifiedSection);
            if (verifiedSection === 'dashboard' && window.location.pathname !== '/') {
              window.history.replaceState({}, '', '/');
            }
          }
        } catch (err) {
          localStorage.removeItem('token');
          localStorage.removeItem('user');
          if (isMounted) setUser(null);
        }
      }

      await minSplash;
      if (isMounted) setLoading(false);
    };

    initAuth();

    const handleAuthLogout = () => {
      setUser(null);
      setCurrentSection('dashboard');
      setSelectedPropertyId(null);
    };
    window.addEventListener('auth:logout', handleAuthLogout);
    const handlePopState = () => {
      const cachedUser = localStorage.getItem('user');
      const parsedUser = cachedUser ? JSON.parse(cachedUser) : null;
      const section = getAccessibleSection(
        sectionFromPath(window.location.pathname),
        parsedUser
      );
      setCurrentSection(section);
      if (section === 'dashboard' && window.location.pathname !== '/') {
        window.history.replaceState({}, '', '/');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      isMounted = false;
      window.removeEventListener('auth:logout', handleAuthLogout);
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const handleLoginSuccess = (authenticatedUser) => {
    setUser(authenticatedUser);
    const section = getAccessibleSection(
      sectionFromPath(window.location.pathname),
      authenticatedUser
    );
    setCurrentSection(section);
    if (section === 'dashboard' && window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
  };

  // Heartbeat ping to keep active online presence recorded
  useEffect(() => {
    if (!user) return;
    const interval = setInterval(() => {
      authAPI.heartbeat().catch(() => {});
    }, 150000); // 2.5 minutes
    return () => clearInterval(interval);
  }, [user]);

  const handleLogout = async () => {
    try {
      await authAPI.logout();
    } catch {
      // Ignore network error on logout
    } finally {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      setUser(null);
      setCurrentSection('dashboard');
      setSelectedPropertyId(null);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 w-screen h-screen bg-slate-950 overflow-hidden select-none flex items-center justify-center">
        {/* Mobile / Responsive view loading artwork */}
        <img
          src={loadingMobileImg}
          alt="Pakistan Expense Tracker Loading..."
          className="w-full h-full object-cover object-center block md:hidden"
        />
        {/* Desktop view loading artwork */}
        <img
          src={loadingImg}
          alt="Pakistan Expense Tracker Loading..."
          className="w-full h-full object-cover object-center hidden md:block"
        />
      </div>
    );
  }

  // Unauthenticated user -> Login view
  if (!user) {
    return (
      <>
        <GlobalDuroodLoader />
        <LoginForm onLoginSuccess={handleLoginSuccess} />
      </>
    );
  }

  // Attendance takers only ever see the mobile attendance screen
  if (user.role === 'ATTENDANCE_TAKER') {
    return (
      <>
        <GlobalDuroodLoader />
        <Suspense fallback={<DuroodLoader variant="overlay" />}>
          <AttendanceTakerApp user={user} onLogout={handleLogout} />
        </Suspense>
      </>
    );
  }

  // Main Application Layout View Switching
  const handleNavChange = (viewId) => {
    setCurrentSection(viewId);
    window.history.pushState({}, '', pathForSection(viewId));
    if (viewId !== 'property-detail') {
      setSelectedPropertyId(null);
    }
    if (viewId !== 'tenant-detail') {
      setSelectedTenantId(null);
    }
    if (viewId !== 'account-ledger') {
      setSelectedAccountId(null);
    }
  };

  const handleSelectProperty = (id) => {
    setSelectedPropertyId(id);
    setCurrentSection('property-detail');
  };

  const handleBackToProperties = () => {
    setSelectedPropertyId(null);
    setCurrentSection('properties');
  };

  const handleSelectTenant = (id) => {
    setSelectedTenantId(id);
    setCurrentSection('tenant-detail');
  };

  const handleBackToTenants = () => {
    setSelectedTenantId(null);
    setCurrentSection('tenants');
  };

  const handleSelectAccount = (id) => {
    setSelectedAccountId(id);
    setCurrentSection('account-ledger');
  };

  const handleBackToAccounts = () => {
    setSelectedAccountId(null);
    setCurrentSection('accounts');
  };

  return (
    <CommunicationsProvider
      user={user}
      onOpenMessages={() => handleNavChange('communications')}
    >
    <GlobalDuroodLoader />
    <MainLayout
      user={user}
      sidebarHidden={sidebarHidden}
      onToggleSidebar={handleToggleSidebar}
      currentView={
        currentSection === 'property-detail'
          ? 'properties'
          : currentSection === 'tenant-detail'
          ? 'tenants'
          : currentSection === 'account-ledger'
          ? 'accounts'
          : currentSection
      }
      onViewChange={handleNavChange}
      onLogout={handleLogout}
      onOpenTerminal={() => {
        setCurrentSection('operational');
        window.history.pushState({}, '', '/operational');
      }}
    >
      <Suspense fallback={<DuroodLoader variant="overlay" />}>
      {currentSection === 'ai-finance-assistant' && hasPermission(user, PERMISSIONS.VIEW_FINANCIALS) ? (
        <AiFinanceAssistantPage key={user?._id || user?.id || 'ai-assistant'} currentUser={user} messages={assistantMessages || []} setMessages={setAssistantMessages} />
      ) : currentSection === 'communications' && canUseCommunications(user) ? (
        <MessagesCallsPage />
      ) : currentSection === 'verification' && (isVerifier(user) || isAdmin(user)) ? (
        <VerifierDashboard
          user={user}
          onOpenMasterAccounts={() => setCurrentSection('accounts')}
          onOpenProperties={() => setCurrentSection('properties')}
        />
      ) : currentSection === 'operational' ? (
        <DataEntryDashboard user={user} />
      ) : currentSection === 'expenses' && (isAdmin(user) || isDataEntry(user)) ? (
        <AdminPublisherDashboard
          user={user}
          onLogout={handleLogout}
          onSwitchToDataEntry={() => setCurrentSection('operational')}
        />
      ) : currentSection === 'users' && isAdmin(user) ? (
        <UserManager currentUser={user} />
      ) : currentSection === 'backup' && isAdmin(user) ? (
        <div className="p-3 sm:p-6 max-w-7xl mx-auto">
          <DatabaseBackupSection currentUser={user} />
        </div>
      ) : currentSection === 'properties' ? (
        <PropertiesPage
          currentUser={user}
          onSelectProperty={handleSelectProperty}
        />
      ) : currentSection === 'property-detail' && selectedPropertyId ? (
        <PropertyDetailPage
          propertyId={selectedPropertyId}
          currentUser={user}
          onBack={handleBackToProperties}
        />
      ) : currentSection === 'tenants' ? (
        <TenantsPage
          currentUser={user}
          onSelectTenant={handleSelectTenant}
          onNavigateToAgreements={() => setCurrentSection('agreements')}
        />
      ) : currentSection === 'tenant-detail' && selectedTenantId ? (
        <TenantDetailPage
          tenantId={selectedTenantId}
          currentUser={user}
          onBack={handleBackToTenants}
        />
      ) : currentSection === 'agreements' ? (
        <AgreementsPage
          currentUser={user}
          onSelectTenant={handleSelectTenant}
        />
      ) : currentSection === 'rent-due' ? (
        <RentDuePage
          currentUser={user}
          onSelectTenant={handleSelectTenant}
        />
      ) : (currentSection === 'income' || currentSection === 'rent-received') ? (
        <RentReceivedPage
          currentUser={user}
          onNavigateToRentDue={() => setCurrentSection('rent-due')}
          onNavigateToAccounts={() => setCurrentSection('accounts')}
          onSelectTenant={handleSelectTenant}
        />
      ) : currentSection === 'other-income' ? (
        <OtherIncomePage
          currentUser={user}
          onNavigateToAccounts={() => setCurrentSection('accounts')}
          onNavigateToTransactions={() => setCurrentSection('transactions')}
        />
      ) : currentSection === 'chart-of-accounts' && isAdmin(user) ? (
        <ChartOfAccountsPage
          currentUser={user}
          onNavigateToLedgers={(type, entityId) => {
            setLedgerParams({ type, entityId });
            setCurrentSection('ledgers');
          }}
        />
      ) : currentSection === 'ledgers' ? (
        <LedgersPage
          currentUser={user}
          initialType={ledgerParams?.type}
          initialEntityId={ledgerParams?.entityId}
        />
      ) : currentSection === 'accounts' || currentSection === 'settings' ? (
        <AccountsPage
          currentUser={user}
          onSelectAccount={handleSelectAccount}
          onNavigateToTransfers={() => setCurrentSection('transfers')}
        />
      ) : currentSection === 'account-ledger' && selectedAccountId ? (
        <AccountLedgerPage
          accountId={selectedAccountId}
          currentUser={user}
          onBack={handleBackToAccounts}
          onNavigateToTransfers={() => setCurrentSection('transfers')}
        />
      ) : currentSection === 'transfers' ? (
        <TransfersPage
          currentUser={user}
          onSelectAccount={handleSelectAccount}
        />
      ) : currentSection === 'transactions' ? (
        <TransactionsPage
          user={user}
        />
      ) : currentSection === 'reports' ? (
        <FinancialReportsPage
          currentUser={user}
        />
      ) : currentSection === 'monthly-reports' ? (
        <MonthlyReportsHistoryPage
          currentUser={user}
        />
      ) : currentSection === 'staff' ? (
        <StaffPage
          currentUser={user}
        />
      ) : (
        <DashboardHome
          user={user}
          sidebarHidden={sidebarHidden}
          hideSidebar={sidebarHidden}
          onToggleSidebar={handleToggleSidebar}
          onNavigateToUsers={() => setCurrentSection('users')}
          onNavigateToProperties={() => setCurrentSection('properties')}
          onNavigateToTenants={() => setCurrentSection('tenants')}
          onNavigateToAgreements={() => setCurrentSection('agreements')}
          onNavigateToRentDue={() => setCurrentSection('rent-due')}
          onNavigateToRentReceived={() => setCurrentSection('income')}
          onNavigateToOtherIncome={() => setCurrentSection('other-income')}
          onNavigateToAccounts={() => setCurrentSection('accounts')}
          onNavigateToTransfers={() => setCurrentSection('transfers')}
          onNavigateToTransactions={() => setCurrentSection('transactions')}
          onNavigateToReports={() => setCurrentSection('reports')}
          onOpenTerminal={() => setCurrentSection('operational')}
        />
      )}
      </Suspense>
    </MainLayout>
    </CommunicationsProvider>
  );
}

export function App() {
  return (
    <SystemUpdateProvider>
      <SystemUpdateManager />
      <AppContent />
    </SystemUpdateProvider>
  );
}

export default App;
