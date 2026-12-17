import React, { useState, useEffect } from 'react';
import {
  Building2,
  Calendar,
  Receipt,
  Layers,
  ArrowLeftRight,
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RefreshCw,
  Plus,
  BookOpen,
  BarChart3,
  Search,
  Download,
  FileCheck,
  TrendingUp,
  FileText,
  DollarSign,
  Wallet,
  Home,
  Eye,
  Filter,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  X,
} from 'lucide-react';
import { CashCustodianBar } from '../components/CashCustodianBar.jsx';
import { BankStatementUploadPanel } from '../components/BankStatementUploadPanel.jsx';
import { RentCollectionModal } from '../components/RentCollectionModal.jsx';
import { VoucherEntryForm } from '../components/VoucherEntryForm.jsx';
import { DuroodLoader } from '../components/DuroodLoader.jsx';
import { RecentEntriesTable } from '../components/RecentEntriesTable.jsx';
import { accountsAPI, transactionsAPI, otherIncomeAPI, transfersAPI, uploadAPI, verificationAPI } from '../services/api.js';
import { EvidenceImageUpload } from '../components/EvidenceImageUpload.jsx';
import { AiNarrationButton } from '../components/AiNarrationButton.jsx';
import CelebrationOverlay from '../components/CelebrationOverlay.jsx';
import { formatPKR, resolveTransactionAccounts } from '../utils/formatters.js';
import { isAdmin, isVerifier } from '../utils/permissions.js';
import { useUnsavedGuard } from '../utils/unsavedChangesRegistry.js';

// Persistent in-memory cache for instant DataEntryDashboard rendering
let dataEntryCache = {
  accounts: [],
  custodians: [],
  categories: [],
  properties: [],
  recentEntries: [],
  pendingEntries: [],
  otherHeads: [],
  isLoaded: false,
};

export const DataEntryDashboard = ({ user }) => {
  const [activeTab, setActiveTab] = useState('expense'); // 'expense' | 'rent' | 'other' | 'transfer'

  // Master data state initialized from cache if available
  const [accounts, setAccounts] = useState(dataEntryCache.accounts);
  const [custodians, setCustodians] = useState(dataEntryCache.custodians);
  const [categories, setCategories] = useState(dataEntryCache.categories);
  const [properties, setProperties] = useState(dataEntryCache.properties);
  const [recentEntries, setRecentEntries] = useState(dataEntryCache.recentEntries);
  const [pendingEntries, setPendingEntries] = useState(dataEntryCache.pendingEntries);
  const [otherHeads, setOtherHeads] = useState(dataEntryCache.otherHeads);
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));

  const [loadingData, setLoadingData] = useState(!dataEntryCache.isLoaded);
  const [refreshingEntries, setRefreshingEntries] = useState(false);
  const [actionMessage, setActionMessage] = useState({ text: '', type: '' });

  // Other Income Form State
  const [otherForm, setOtherForm] = useState({
    date: new Date().toISOString().split('T')[0],
    amount: '',
    headId: '',
    propertyId: '',
    unitId: '',
    accountId: '',
    receivedFrom: '',
    detail: '',
    reference: '',
  });
  const [submittingOther, setSubmittingOther] = useState(false);
  const [otherEvidenceFiles, setOtherEvidenceFiles] = useState([]);

  // Transfer Form State
  const [transferForm, setTransferForm] = useState({
    fromAccountId: '',
    toAccountId: '',
    amount: '',
    transferDate: new Date().toISOString().split('T')[0],
    reference: '',
    description: '',
  });
  const [submittingTransfer, setSubmittingTransfer] = useState(false);
  const [transferEvidenceFiles, setTransferEvidenceFiles] = useState([]);
  const [dashboardCelebration, setDashboardCelebration] = useState({ show: false, title: '', subtitle: '' });

  // Unsaved Data Protection guards for Other Income and Transfers
  const isOtherDirty = Boolean(
    (otherForm.amount && String(otherForm.amount).trim() !== '') ||
    (otherForm.detail && otherForm.detail.trim() !== '') ||
    otherEvidenceFiles.length > 0
  );
  useUnsavedGuard('DataEntryOtherIncomeForm', activeTab === 'other' && isOtherDirty, 'Other Income Entry');

  const isTransferDirty = Boolean(
    (transferForm.amount && String(transferForm.amount).trim() !== '') ||
    (transferForm.description && transferForm.description.trim() !== '') ||
    transferEvidenceFiles.length > 0
  );
  useUnsavedGuard('DataEntryTransferForm', activeTab === 'transfer' && isTransferDirty, 'Internal Transfer Entry');

  // Load active accounts and metadata
  const loadMasterData = async (showLoading = false) => {
    try {
      if (showLoading || !dataEntryCache.isLoaded) {
        setLoadingData(true);
      }
      const [accRes, catRes, propRes, entriesRes, headsRes, pendingRes] = await Promise.all([
        accountsAPI.getActiveSummary(true),
        accountsAPI.getCategories(true),
        accountsAPI.getProperties().catch(() => ({ properties: [] })),
        transactionsAPI.getMyEntries(),
        otherIncomeAPI.getHeads().catch(() => ({ data: [] })),
        verificationAPI.getMySubmissions().catch(() => ({ data: [] })),
      ]);

      const accs = accRes.accounts || accRes.data?.accounts || [];
      const custs = accRes.grouped?.custodians || [];
      const cats = catRes.categories || catRes.data?.categories || [];
      const props = propRes?.properties || propRes?.data?.properties || [];
      const rawRecents = entriesRes.transactions || entriesRes.data?.transactions || [];
      const recents = rawRecents.filter((tx) => tx.status !== 'PENDING');
      const pendingFromTx = rawRecents.filter((tx) => tx.status === 'PENDING');
      const rawHeads = headsRes?.data || headsRes?.heads || headsRes || [];
      const heads = Array.isArray(rawHeads)
        ? rawHeads
        : Array.isArray(rawHeads?.heads)
        ? rawHeads.heads
        : [];
      // pending entries: unverified submissions by this user
      const rawPendings = (pendingRes?.data || []).filter(e => e.status !== 'VERIFIED');
      const pendings = [
        ...rawPendings,
        ...pendingFromTx.filter((pt) => !rawPendings.some((rp) => rp._id?.toString() === pt._id?.toString())),
      ];

      setAccounts(accs);
      setCustodians(custs);
      setCategories(cats);
      setProperties(props);
      setRecentEntries(recents);
      setPendingEntries(pendings);
      setOtherHeads(heads);

      dataEntryCache = {
        accounts: accs,
        custodians: custs,
        categories: cats,
        properties: props,
        recentEntries: recents,
        pendingEntries: pendings,
        otherHeads: heads,
        isLoaded: true,
      };
    } catch (err) {
      console.error('Failed to load master dashboard data:', err);
    } finally {
      setLoadingData(false);
    }
  };

  // Quick refresh for recent entries, pending submissions, and account balances
  const refreshEntries = async () => {
    try {
      setRefreshingEntries(true);
      const [entriesRes, accRes, pendingRes] = await Promise.all([
        transactionsAPI.getMyEntries(),
        accountsAPI.getActiveSummary(true),
        verificationAPI.getMySubmissions().catch(() => ({ data: [] })),
      ]);
      const rawRecents = entriesRes.transactions || [];
      const recents = rawRecents.filter((tx) => tx.status !== 'PENDING');
      const pendingFromTx = rawRecents.filter((tx) => tx.status === 'PENDING');
      const rawPendings = (pendingRes?.data || []).filter(e => e.status !== 'VERIFIED');
      const pendings = [
        ...rawPendings,
        ...pendingFromTx.filter((pt) => !rawPendings.some((rp) => rp._id?.toString() === pt._id?.toString())),
      ];
      setRecentEntries(recents);
      setPendingEntries(pendings);
      setAccounts(accRes.accounts || accRes.data?.accounts || []);
      setCustodians(accRes.grouped?.custodians || []);
      dataEntryCache = { ...dataEntryCache, recentEntries: recents, pendingEntries: pendings, accounts: accRes.accounts || accRes.data?.accounts || [], custodians: accRes.grouped?.custodians || [] };
    } catch (err) {
      console.error('Failed to refresh entries:', err);
    } finally {
      setRefreshingEntries(false);
    }
  };

  useEffect(() => {
    loadMasterData();
  }, []);

  // Compute KPI card statistics
  const todayStr = new Date().toISOString().split('T')[0];
  const activeMonthStr = selectedMonth === 'ALL' ? '' : selectedMonth;

  const todayEntries = recentEntries.filter((e) => e.date && e.date.startsWith(todayStr));
  const monthEntries = recentEntries.filter((e) => {
    if (!activeMonthStr) return true;
    return e.date && e.date.startsWith(activeMonthStr);
  });
  const monthPendingEntries = pendingEntries.filter((e) => {
    if (!activeMonthStr) return true;
    const rawDate = e.date || e.receiptDate || e.transferDate || e.entryData?.date || e.submittedAt || e.createdAt;
    if (!rawDate) return true;
    const m = typeof rawDate === 'string' && /^\d{4}-\d{2}/.test(rawDate.trim())
      ? rawDate.trim().slice(0, 7)
      : new Date(rawDate).toISOString().slice(0, 7);
    return m === activeMonthStr;
  });
  const pendingLocalTx = recentEntries.filter((e) => e.status === 'PENDING');
  const reversedEntries = recentEntries.filter((e) => e.status === 'REVERSED');

  // Submit Other Income
  const handleOtherIncomeSubmit = async (e) => {
    e.preventDefault();
    setSubmittingOther(true);
    setActionMessage({ text: '', type: '' });
    try {
      const uploadedImages = otherEvidenceFiles.length
        ? (await uploadAPI.images(otherEvidenceFiles)).images
        : [];
      const res = await otherIncomeAPI.record({
        ...otherForm,
        incomeHeadId: otherForm.headId,
        receivingAccountId: otherForm.accountId,
        transactionDetail: otherForm.detail,
        receiptDate: otherForm.date,
        propertyId: otherForm.propertyId || null,
        unitId: otherForm.unitId || null,
        amount: Number(otherForm.amount),
        attachments: uploadedImages,
      });
      setOtherEvidenceFiles([]);
      if (res.success) {
        setActionMessage({ text: 'Other income submitted and is waiting for admin verification.', type: 'success' });
        setDashboardCelebration({
          show: true,
          title: '🎉 Other Income Recorded Successfully!',
          subtitle: 'Your transaction has been saved successfully.',
        });
        setOtherForm({
          date: new Date().toISOString().split('T')[0],
          amount: '',
          headId: '',
          propertyId: '',
          unitId: '',
          accountId: '',
          receivedFrom: '',
          detail: '',
          reference: '',
        });
        await refreshEntries();
      }
    } catch (err) {
      setActionMessage({
        text: err.response?.data?.message || err.message || 'Failed to record other income.',
        type: 'error',
      });
    } finally {
      setSubmittingOther(false);
    }
  };

  // Submit Transfer
  const handleTransferSubmit = async (e) => {
    e.preventDefault();
    setSubmittingTransfer(true);
    setActionMessage({ text: '', type: '' });
    try {
      if (transferForm.fromAccountId === transferForm.toAccountId) {
        throw new Error('Source and destination accounts must be different.');
      }
      const uploadedImages = transferEvidenceFiles.length
        ? (await uploadAPI.images(transferEvidenceFiles)).images
        : [];
      const res = await transfersAPI.executeTransfer({
        ...transferForm,
        date: transferForm.transferDate,
        amount: Number(transferForm.amount),
        attachments: uploadedImages,
      });
      if (res.success) {
        setActionMessage({
          text: res.message || (res.data?.isPending ? 'Internal transfer submitted to Admin Verification Queue.' : 'Internal transfer completed successfully.'),
          type: 'success',
        });
        setDashboardCelebration({
          show: true,
          title: '🎉 Internal Transfer Recorded Successfully!',
          subtitle: 'Your transaction has been saved successfully.',
        });
        setTransferForm({
          fromAccountId: '',
          toAccountId: '',
          amount: '',
          transferDate: new Date().toISOString().split('T')[0],
          reference: '',
          description: '',
        });
        setTransferEvidenceFiles([]);
        await refreshEntries();
      }
    } catch (err) {
      setActionMessage({
        text: err.response?.data?.message || err.message || 'Failed to execute transfer.',
        type: 'error',
      });
    } finally {
      setSubmittingTransfer(false);
    }
  };

  return (
    <div className="min-h-full bg-slate-50 text-slate-900 flex flex-col font-sans">
      {/* Main Content Area */}
      <main className="flex-1 w-full p-2 sm:p-3 lg:p-4 space-y-6">
        {/* Persistent Live Cash Custodian Bar */}
        <CashCustodianBar
          custodians={custodians}
          onRefresh={refreshEntries}
          loading={refreshingEntries}
        />

        {/* Part 23: Operator KPI Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] uppercase font-bold text-slate-500">Today's Entries</span>
              <Clock size={16} className="text-blue-600" />
            </div>
            <div className="text-2xl font-black font-mono text-slate-900 mt-1">
              {todayEntries.length}
            </div>
            <div className="text-[11px] font-semibold text-slate-500 mt-0.5">
              {formatPKR(todayEntries.reduce((s, e) => s + (e.amount || 0), 0))} recorded
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] uppercase font-bold text-slate-500 truncate" title={selectedMonth === 'ALL' ? 'All Months Posted' : `Month: ${selectedMonth}`}>
                {selectedMonth === 'ALL' ? 'All Months Posted' : `Month: ${selectedMonth}`}
              </span>
              <Calendar size={16} className="text-emerald-600 shrink-0" />
            </div>
            <div className="text-2xl font-black font-mono text-slate-900 mt-1">
              {monthEntries.length}
            </div>
            <div className="text-[11px] font-semibold text-slate-500 mt-0.5">
              {formatPKR(monthEntries.reduce((s, e) => s + (e.amount || 0), 0))} posted
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] uppercase font-bold text-amber-700">
                {selectedMonth === 'ALL' ? 'Pending (All)' : 'Pending Month'}
              </span>
              <AlertTriangle size={16} className="text-amber-600 shrink-0" />
            </div>
            <div className="text-2xl font-black font-mono text-amber-600 mt-1">
              {monthPendingEntries.length}
            </div>
            <div className="text-[11px] font-semibold text-slate-500 mt-0.5">
              {monthPendingEntries.length === pendingEntries.length
                ? "Awaiting Khurshid's signoff"
                : `${monthPendingEntries.length} of ${pendingEntries.length} total pending`}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] uppercase font-bold text-rose-700">Corrections / Reversals</span>
              <CheckCircle2 size={16} className="text-rose-600" />
            </div>
            <div className="text-2xl font-black font-mono text-rose-600 mt-1">
              {reversedEntries.length}
            </div>
            <div className="text-[11px] font-semibold text-slate-500 mt-0.5">Reversed journal vouchers</div>
          </div>
        </div>

        {/* Action Message Alert */}
        {actionMessage.text && (
          <div
            className={`p-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 border ${
              actionMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            {actionMessage.type === 'success' ? <CheckCircle2 size={16} className="text-emerald-600" /> : <AlertTriangle size={16} className="text-rose-600" />}
            <span>{actionMessage.text}</span>
          </div>
        )}

        {/* Part 23: Tab Navigation Controls */}
        <div className="flex items-center gap-2 overflow-x-auto border-b border-slate-200 pb-2">
          <button
            onClick={() => { setActiveTab('expense'); setActionMessage({ text: '', type: '' }); }}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-black transition whitespace-nowrap ${
              activeTab === 'expense'
                ? 'tab-expense-sky shadow-md font-black text-white-keep'
                : 'tab-expense-sky-inactive font-bold'
            }`}
          >
            <Layers className="w-4 h-4 text-white-keep" />
            Tab A: Expense Voucher Entry
          </button>

          <button
            onClick={() => { setActiveTab('rent'); setActionMessage({ text: '', type: '' }); }}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              activeTab === 'rent'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-300'
            }`}
          >
            <Receipt className="w-4 h-4" />
            Tab B: Rent Received
          </button>

          <button
            onClick={() => { setActiveTab('other'); setActionMessage({ text: '', type: '' }); }}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              activeTab === 'other'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-300'
            }`}
          >
            <Banknote className="w-4 h-4" />
            Tab C: Other Income
          </button>

          <button
            onClick={() => { setActiveTab('transfer'); setActionMessage({ text: '', type: '' }); }}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              activeTab === 'transfer'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-300'
            }`}
          >
            <ArrowLeftRight className="w-4 h-4" />
            Tab D: Internal Transfer
          </button>

          <button
            onClick={() => { setActiveTab('bank-statements'); setActionMessage({ text: '', type: '' }); }}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              activeTab === 'bank-statements'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-300'
            }`}
          >
            <FileText className="w-4 h-4" />
            Tab E: Bank Statements
          </button>

        </div>

        {/* Active Work Tab Content */}
        <div className="mb-8">
          {activeTab === 'expense' && (
            <VoucherEntryForm
              accounts={accounts}
              categories={categories}
              properties={properties}
              onVoucherCreated={refreshEntries}
              canManageMasterData={user?.role === 'ADMIN' || user?.role === 'ADMIN_PUBLISHER' || user?.role === 'DATA_ENTRY'}
              onMasterDataChanged={loadMasterData}
            />
          )}

          {activeTab === 'rent' && (
            <RentCollectionModal
              properties={properties}
              accounts={accounts}
              onRentCollected={refreshEntries}
            />
          )}

          {/* Tab C: Other Income Direct Entry */}
          {activeTab === 'other' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
              <h2 className="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2">
                <Banknote size={16} className="text-amber-600" />
                Record Other Income / Other Receipts
              </h2>
              <form onSubmit={handleOtherIncomeSubmit} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5 flex items-center justify-between">
                      <span>Entry Date (Receipt Date) <span className="text-red-500">*</span></span>
                      <span className="text-xs font-mono text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 font-bold">Month: {otherForm.date ? otherForm.date.slice(0, 7) : ''}</span>
                    </label>
                    <input
                      type="date"
                      value={otherForm.date}
                      onChange={(e) => setOtherForm({ ...otherForm, date: e.target.value })}
                      required
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-semibold"
                    />
                    <p className="text-[11px] text-slate-500 mt-0.5 font-normal">
                      Saved & reported in this entry date&apos;s month.
                    </p>
                  </div>

                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5">Amount (PKR) <span className="text-red-500">*</span></label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      placeholder="e.g. 50000"
                      value={otherForm.amount}
                      onChange={(e) => setOtherForm({ ...otherForm, amount: e.target.value })}
                      required
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-mono font-bold text-base"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5">Receiving Account (Dr.) <span className="text-red-500">*</span></label>
                    <select
                      value={otherForm.accountId}
                      onChange={(e) => setOtherForm({ ...otherForm, accountId: e.target.value })}
                      required
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-semibold"
                    >
                      <option value="">Select Receiving Account...</option>
                      {accounts.map((a) => (
                        <option key={a._id} value={a._id}>
                          {a.name} ({a.type}) - {formatPKR(a.currentBalance)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="mb-2">
                  <EvidenceImageUpload files={otherEvidenceFiles} onChange={setOtherEvidenceFiles} disabled={submittingOther} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5">
                      Received From / Income Head <span className="text-xs font-normal text-slate-500">(Select Source)</span> <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={otherForm.headId}
                      onChange={(e) => {
                        const selId = e.target.value;
                        const foundHead = otherHeads.find((h) => (h._id || h.id) === selId);
                        setOtherForm({
                          ...otherForm,
                          headId: selId,
                          receivedFrom: foundHead ? foundHead.name : '',
                        });
                      }}
                      required
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-bold"
                    >
                      <option value="">Select Income Head / Payer (Boss Kamran Ijaz, 48-A Plaza, etc.)...</option>
                      {otherHeads.map((h) => (
                        <option key={h._id || h.id} value={h._id || h.id}>
                          {h.name} {h.code ? `(${h.code})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5">
                      Received From <span className="text-xs font-normal text-slate-500">(Payee / Party Name)</span> <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Boss Kamran Ijaz, 48-A Plaza, Scrap Buyer..."
                      value={otherForm.receivedFrom}
                      onChange={(e) => setOtherForm({ ...otherForm, receivedFrom: e.target.value })}
                      required
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-semibold"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5">
                      Property Allocation <span className="text-xs font-normal text-slate-500">(Optional)</span>
                    </label>
                    <select
                      value={otherForm.propertyId}
                      onChange={(e) => {
                        const newPropId = e.target.value;
                        setOtherForm({ ...otherForm, propertyId: newPropId, unitId: '' });
                      }}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-semibold"
                    >
                      <option value="">-- General Company (No Property) --</option>
                      {properties.map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.plazaName || p.propertyName || p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5">
                      Shop / Unit Allocation <span className="text-xs font-normal text-slate-500">(Optional)</span>
                    </label>
                    <select
                      value={otherForm.unitId}
                      onChange={(e) => setOtherForm({ ...otherForm, unitId: e.target.value })}
                      disabled={!otherForm.propertyId}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-semibold disabled:opacity-50"
                    >
                      <option value="">-- Entire Property (No Specific Shop) --</option>
                      {(properties.find((p) => String(p._id) === String(otherForm.propertyId))?.units || []).map((u) => (
                        <option key={u._id || u.unitName} value={u._id}>
                          {u.unitName || u.unitNumber || u.name || 'Unit'} {u.tenantName ? `(${u.tenantName})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-extrabold text-slate-900">
                      Narration / Detail <span className="text-red-500">*</span>
                    </label>
                    <AiNarrationButton
                      narration={otherForm.detail}
                      onEnhanced={(enhanced) => setOtherForm((prev) => ({ ...prev, detail: enhanced }))}
                      context={{
                        type: 'OTHER_INCOME',
                        amount: otherForm.amount,
                        party: otherForm.receivedFrom,
                        property: properties.find((p) => String(p._id) === String(otherForm.propertyId))?.plazaName,
                      }}
                    />
                  </div>
                  <textarea
                    rows="2"
                    placeholder="Description of the receipt..."
                    value={otherForm.detail}
                    onChange={(e) => setOtherForm({ ...otherForm, detail: e.target.value })}
                    required
                    className="w-full bg-white border border-slate-300 rounded-lg p-2.5 text-slate-900 font-semibold"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submittingOther}
                    className="px-5 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold transition disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {submittingOther ? <DuroodLoader variant="inline" className="text-white" /> : 'Post Other Income'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Tab D: Internal Transfer Direct Entry */}
          {activeTab === 'transfer' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
              <h2 className="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2">
                <ArrowLeftRight size={16} className="text-sky-600" />
                Record Internal Funds Transfer (Bank &harr; Cash)
              </h2>
              <form onSubmit={handleTransferSubmit} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5 flex items-center gap-1.5">
                      <span className="text-rose-700">From Account (Source &bull; Money Leaves)</span>
                      <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={transferForm.fromAccountId}
                      onChange={(e) => setTransferForm({ ...transferForm, fromAccountId: e.target.value })}
                      required
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-semibold focus:outline-none focus:border-rose-500"
                    >
                      <option value="">Select Sending Account...</option>
                      {accounts.map((a) => (
                        <option key={a._id} value={a._id}>{a.name} ({formatPKR(a.currentBalance)})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5 flex items-center gap-1.5">
                      <span className="text-emerald-700">To Account (Destination &bull; Money Enters)</span>
                      <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={transferForm.toAccountId}
                      onChange={(e) => setTransferForm({ ...transferForm, toAccountId: e.target.value })}
                      required
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-semibold focus:outline-none focus:border-emerald-500"
                    >
                      <option value="">Select Receiving Account...</option>
                      {accounts.map((a) => (
                        <option key={a._id} value={a._id}>{a.name} ({formatPKR(a.currentBalance)})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5">Transfer Amount (PKR) <span className="text-red-500">*</span></label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      placeholder="e.g. 100000"
                      value={transferForm.amount}
                      onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })}
                      required
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-mono font-bold text-base"
                    />
                  </div>
                </div>

                {/* Live Transfer Flow Clarification Banner */}
                {transferForm.fromAccountId && transferForm.toAccountId && (
                  <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-rose-700">Deduct From:</span>
                      <span className="font-bold text-slate-800">{accounts.find((a) => a._id === transferForm.fromAccountId)?.name}</span>
                      <ArrowRight size={14} className="text-sky-600 shrink-0" />
                      <span className="font-extrabold text-emerald-700">Add To:</span>
                      <span className="font-bold text-slate-800">{accounts.find((a) => a._id === transferForm.toAccountId)?.name}</span>
                    </div>
                    {transferForm.amount && !isNaN(Number(transferForm.amount)) && Number(transferForm.amount) > 0 && (
                      <span className="font-mono font-bold text-sky-900 bg-white px-2 py-0.5 rounded border border-sky-200">
                        Transfer Amount: {formatPKR(Number(transferForm.amount))}
                      </span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5 flex items-center justify-between">
                      <span>Entry Date (Transfer Date) <span className="text-red-500">*</span></span>
                      <span className="text-xs font-mono text-sky-700 bg-sky-50 px-2 py-0.5 rounded border border-sky-200 font-bold">Month: {transferForm.transferDate ? transferForm.transferDate.slice(0, 7) : ''}</span>
                    </label>
                    <input
                      type="date"
                      value={transferForm.transferDate}
                      onChange={(e) => setTransferForm({ ...transferForm, transferDate: e.target.value })}
                      required
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-semibold"
                    />
                    <p className="text-[11px] text-slate-500 mt-0.5 font-normal">
                      Saved & reported in this entry date&apos;s month.
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-extrabold text-slate-900 mb-1.5">
                      Reference / Cheque No. <span className="text-xs font-normal text-slate-500">(Optional)</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Cheque #49202"
                      value={transferForm.reference}
                      onChange={(e) => setTransferForm({ ...transferForm, reference: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-semibold"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-extrabold text-slate-900">
                      Transfer Description / Reason <span className="text-red-500">*</span>
                    </label>
                    <AiNarrationButton
                      narration={transferForm.description}
                      onEnhanced={(enhanced) => setTransferForm((prev) => ({ ...prev, description: enhanced }))}
                      context={{
                        type: 'TRANSFER',
                        amount: transferForm.amount,
                        from: accounts.find((a) => a._id === transferForm.fromAccountId)?.name,
                        to: accounts.find((a) => a._id === transferForm.toAccountId)?.name,
                      }}
                    />
                  </div>
                  <textarea
                    rows="2"
                    placeholder="e.g. Cash withdrawal from bank for operational expenses"
                    value={transferForm.description}
                    onChange={(e) => setTransferForm({ ...transferForm, description: e.target.value })}
                    required
                    className="w-full bg-white border border-slate-300 rounded-lg p-2.5 text-slate-900 font-semibold"
                  />
                </div>

                <div className="border-t border-slate-200 pt-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-extrabold text-slate-900">
                      Transfer Evidence / Supporting Document <span className="text-xs font-normal text-slate-500">(Optional)</span>
                    </label>
                    <span className="text-xs text-slate-500">{transferEvidenceFiles.length}/3 files</span>
                  </div>
                  <EvidenceImageUpload
                    files={transferEvidenceFiles}
                    onChange={setTransferEvidenceFiles}
                    disabled={submittingTransfer}
                  />
                  <p className="mt-1 text-[10px] text-slate-500">
                    Upload bank slips, deposit slips, cheque images, or other proof for Admin verification.
                  </p>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submittingTransfer}
                    className="px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold transition disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {submittingTransfer ? <DuroodLoader variant="inline" className="text-white" /> : 'Execute Internal Transfer'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {activeTab === 'bank-statements' && <BankStatementUploadPanel />}

        </div>

        {/* Recent Entries Journal Table */}
        <RecentEntriesTable
          entries={recentEntries}
          pendingEntries={pendingEntries}
          properties={properties}
          categories={categories}
          accounts={accounts}
          otherHeads={otherHeads}
          loading={refreshingEntries || loadingData}
          onRefresh={refreshEntries}
          onEntryUpdated={refreshEntries}
          selectedMonth={selectedMonth}
          onMonthChange={setSelectedMonth}
        />
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-4 px-6 text-center text-xs text-slate-500 font-medium">
        Pakistan Expense Tracker &bull; Operational Workspace &bull; by Pixx Technologies
      </footer>

      {/* Celebration Animation for Tab C / Tab D submissions */}
      <CelebrationOverlay
        isOpen={dashboardCelebration.show}
        type="voucher"
        title={dashboardCelebration.title}
        subtitle={dashboardCelebration.subtitle}
        onClose={() => setDashboardCelebration({ show: false, title: '', subtitle: '' })}
      />
    </div>
  );
};

export default DataEntryDashboard;
