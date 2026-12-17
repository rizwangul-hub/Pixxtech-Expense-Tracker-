import React, { useState, useEffect } from 'react';
import {
  Building2,
  Banknote,
  Tag,
  CircleDollarSign,
  Plus,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Layers,
  Landmark,
  Search,
  Wallet,
  Trash2,
  X,
  Printer,
  Download,
  FileText,
  ChevronRight,
  Eye,
  Pencil,
  BookOpen,
} from 'lucide-react';
import { accountsAPI, otherIncomeAPI, propertiesAPI, vouchersAPI, ledgersAPI } from '../services/api.js';
import { formatPKR, resolveTransactionAccounts } from '../utils/formatters.js';
import { DuroodLoader } from '../components/DuroodLoader.jsx';

const initialProperty = {
  propertyName: '',
  propertyCode: '',
  propertyType: 'PLAZA',
  city: 'Lahore',
  area: '',
  address: '',
  description: '',
  notes: '',
};

const initialAccount = {
  accountName: '',
  accountType: 'BANK',
  bankName: '',
  cashHolder: '',
  accountNumber: '',
  iban: '',
  branch: '',
  ownerName: '',
  openingBalance: '0',
  notes: '',
};

const initialExpenseCategory = {
  name: '',
  type: 'EXPENSE',
  propertyId: '',
  unitId: '',
  parentCategoryId: '',
  isMainHead: false,
  isRentalHead: false,
  excludeFromReports: false,
};

const initialIncomeHead = {
  name: '',
  code: '',
  description: '',
};

const isExpenseChartCategory = (category) => {
  if (String(category.type || '').toUpperCase() !== 'EXPENSE') return false;

  const isNonExpenseHead = (head) =>
    Boolean(head?.isRentalHead) ||
    /^(?:rent|rental income|internal(?: funds?)? transfers?)$/i.test(String(head?.name || '').trim());
  const parent = category.parentCategoryId && typeof category.parentCategoryId === 'object'
    ? category.parentCategoryId
    : null;

  return !isNonExpenseHead(category) && !isNonExpenseHead(parent);
};

export function ChartOfAccountsPage({ currentUser, onNavigateToLedgers }) {
  // Navigation sub-tab state
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'expense' | 'account' | 'property' | 'income'

  // Form states
  const [property, setProperty] = useState(initialProperty);
  const [account, setAccount] = useState(initialAccount);
  const [expenseCategory, setExpenseCategory] = useState(initialExpenseCategory);
  const [incomeHead, setIncomeHead] = useState(initialIncomeHead);

  // Master Data lists from backend (initialized as empty arrays)
  const [propertiesList, setPropertiesList] = useState([]);
  const [accountsList, setAccountsList] = useState([]);
  const [categoriesList, setCategoriesList] = useState([]);
  const [incomeHeadsList, setIncomeHeadsList] = useState([]);

  // System states
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [message, setMessage] = useState({ type: '', text: '' });
  const [searchQuery, setSearchQuery] = useState('');
  const [expenseHeadSearch, setExpenseHeadSearch] = useState('');
  const [expenseHeadFilterType, setExpenseHeadFilterType] = useState('ALL');
  const [expenseHeadMainFilter, setExpenseHeadMainFilter] = useState('ALL');

  // Head drill-down details modal state
  const [selectedHeadForDetails, setSelectedHeadForDetails] = useState(null);
  const [headTransactions, setHeadTransactions] = useState([]);
  const [loadingHeadDetails, setLoadingHeadDetails] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);

  // Income Head Edit & Ledger states
  const [editingIncomeHead, setEditingIncomeHead] = useState(null);
  const [deletingIncomeHeadId, setDeletingIncomeHeadId] = useState(null);
  const [selectedIncomeHeadForLedger, setSelectedIncomeHeadForLedger] = useState(null);
  const [incomeHeadLedgerData, setIncomeHeadLedgerData] = useState(null);
  const [loadingIncomeHeadLedger, setLoadingIncomeHeadLedger] = useState(false);
  const [downloadingPdfHead, setDownloadingPdfHead] = useState(false);

  const handleViewHeadDetails = async (category) => {
    setSelectedHeadForDetails(category);
    setLoadingHeadDetails(true);
    try {
      const childIds = categoriesList
        .filter((item) => String(item.parentCategoryId?._id || item.parentCategoryId) === String(category._id))
        .map((item) => item._id);
      const categoryIds = [category._id, ...childIds];
      const responses = await Promise.all(
        categoryIds.map((categoryId) => vouchersAPI.getAllTransactions({ categoryId, limit: 200 }))
      );
      const txs = responses
        .flatMap((res) => res.transactions || res.data?.transactions || [])
        .filter((tx, index, list) => list.findIndex((item) => item._id === tx._id) === index)
        .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
      setHeadTransactions(txs);
    } catch (err) {
      console.error('Failed to load transactions for head:', err);
      notify('error', 'Failed to load itemized transactions for this head.');
      setHeadTransactions([]);
    } finally {
      setLoadingHeadDetails(false);
    }
  };

  const notify = (type, text) => {
    setMessage({ type, text });
    window.setTimeout(() => setMessage({ type: '', text: '' }), 5000);
  };

  // Load all master data records safely
  const loadChartData = async () => {
    try {
      setLoading(true);
      const [propRes, accRes, catRes, headsRes] = await Promise.all([
        accountsAPI.getProperties().catch(() => ({ properties: [] })),
        accountsAPI.getAccounts().catch(() => ({ accounts: [] })),
        accountsAPI.getCategories(true).catch(() => ({ categories: [] })),
        otherIncomeAPI.getHeads().catch(() => ({ heads: [] })),
      ]);

      // Robust array extraction logic
      const extractedProps = Array.isArray(propRes?.properties)
        ? propRes.properties
        : Array.isArray(propRes?.data?.properties)
        ? propRes.data.properties
        : Array.isArray(propRes?.data)
        ? propRes.data
        : Array.isArray(propRes)
        ? propRes
        : [];

      const extractedAccs = Array.isArray(accRes?.accounts)
        ? accRes.accounts
        : Array.isArray(accRes?.data?.accounts)
        ? accRes.data.accounts
        : Array.isArray(accRes?.data)
        ? accRes.data
        : Array.isArray(accRes)
        ? accRes
        : [];

      const extractedCats = Array.isArray(catRes?.categories)
        ? catRes.categories
        : Array.isArray(catRes?.data?.categories)
        ? catRes.data.categories
        : Array.isArray(catRes?.data)
        ? catRes.data
        : Array.isArray(catRes)
        ? catRes
        : [];

      const extractedHeads = Array.isArray(headsRes?.heads)
        ? headsRes.heads
        : Array.isArray(headsRes?.data?.heads)
        ? headsRes.data.heads
        : Array.isArray(headsRes?.data)
        ? headsRes.data
        : Array.isArray(headsRes)
        ? headsRes
        : [];

      setPropertiesList(extractedProps);
      setAccountsList(extractedAccs);
      setCategoriesList(extractedCats);
      setIncomeHeadsList(extractedHeads);
    } catch (err) {
      console.error('Failed to load chart of accounts data:', err);
      notify('error', 'Failed to load master ledger records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadChartData();
  }, []);

  // 1. Submit New Expense Category / Head
  const handleExpenseSubmit = async (e) => {
    e.preventDefault();
    setSaving('expense');
    try {
      const res = await accountsAPI.createCategory({
        name: expenseCategory.name.trim(),
        type: 'EXPENSE',
        propertyId: expenseCategory.propertyId || null,
        unitId: expenseCategory.unitId || null,
        parentCategoryId: expenseCategory.parentCategoryId || null,
        isMainHead: expenseCategory.isMainHead,
        isRentalHead: expenseCategory.isRentalHead,
        excludeFromReports: Boolean(expenseCategory.excludeFromReports),
      });
      const createdCat = res.data?.category || res.category;
      setExpenseCategory(
        createdCat?.isMainHead && !createdCat.propertyId && !createdCat.unitId
          ? {
              ...initialExpenseCategory,
              parentCategoryId: createdCat._id,
            }
          : initialExpenseCategory
      );
      const targetParentId = expenseCategory.parentCategoryId || createdCat?.parentCategoryId?._id || createdCat?.parentCategoryId;
      if (targetParentId) {
        setExpenseHeadMainFilter(String(targetParentId));
      } else if (createdCat?.isMainHead) {
        setExpenseHeadMainFilter(String(createdCat._id));
      }
      notify('success', `Expense head "${createdCat?.name || expenseCategory.name.trim()}" created successfully.`);
      await loadChartData();
    } catch (error) {
      notify('error', error.response?.data?.message || error.message || 'Failed to create expense head.');
    } finally {
      setSaving('');
    }
  };

  const handleUpdateCategory = async (e) => {
    e.preventDefault();
    if (!editingCategory?.name?.trim()) return;
    try {
      await accountsAPI.updateCategory(editingCategory._id, {
        name: editingCategory.name.trim(),
        propertyId: editingCategory.propertyId || null,
        unitId: editingCategory.unitId || null,
        parentCategoryId: editingCategory.parentCategoryId || null,
        isMainHead: editingCategory.isMainHead,
        excludeFromReports: Boolean(editingCategory.excludeFromReports),
      });
      setEditingCategory(null);
      notify('success', 'Expense head updated successfully.');
      await loadChartData();
    } catch (err) {
      notify('error', err.response?.data?.message || err.message || 'Failed to update expense head.');
    }
  };

  const [deletingCatId, setDeletingCatId] = useState(null);

  const handleDeleteCategory = async (id, name) => {
    if (!window.confirm(`Are you sure you want to delete the expense head "${name}"?`)) return;
    try {
      setDeletingCatId(id);
      await accountsAPI.deleteCategory(id);
      notify('success', `Expense head "${name}" deleted successfully.`);
      await loadChartData();
    } catch (err) {
      notify('error', err.response?.data?.message || err.message || 'Failed to delete expense head.');
    } finally {
      setDeletingCatId(null);
    }
  };

  // 2. Submit New Bank or Cash Account
  const handleAccountSubmit = async (e) => {
    e.preventDefault();
    if (!account.accountName.trim()) {
      notify('error', 'Account title is required.');
      return;
    }
    setSaving('account');
    try {
      const payload = {
        name: account.accountName.trim(),
        accountName: account.accountName.trim(),
        type: account.accountType,
        accountType: account.accountType,
        bankName: account.accountType === 'BANK' ? account.bankName.trim() : '',
        cashHolder: account.accountType === 'CASH' ? account.cashHolder.trim() : '',
        accountNumber: account.accountNumber.trim(),
        iban: account.iban.trim(),
        branch: account.branch.trim(),
        ownerName: account.ownerName.trim(),
        openingBalance: Number(account.openingBalance) || 0,
        notes: account.notes.trim(),
      };
      await accountsAPI.createAccount(payload);
      setAccount(initialAccount);
      notify('success', `${payload.accountType === 'BANK' ? 'Bank Account' : payload.accountType === 'SUSPENSE' ? 'Suspense Account' : 'Cash Custodian'} created successfully.`);
      await loadChartData();
    } catch (error) {
      notify('error', error.response?.data?.message || error.message || 'Failed to create financial account.');
    } finally {
      setSaving('');
    }
  };

  // 3. Submit New Property / Plaza
  const handlePropertySubmit = async (e) => {
    e.preventDefault();
    if (!property.propertyName.trim()) {
      notify('error', 'Property name is required.');
      return;
    }
    setSaving('property');
    try {
      await propertiesAPI.createProperty({
        ...property,
        propertyName: property.propertyName.trim(),
        plazaName: property.propertyName.trim(),
      });
      setProperty(initialProperty);
      notify('success', `Property "${property.propertyName.trim()}" registered successfully.`);
      await loadChartData();
    } catch (error) {
      notify('error', error.response?.data?.message || error.message || 'Failed to create property.');
    } finally {
      setSaving('');
    }
  };

  // 4. Submit New Other Income Head
  const handleIncomeSubmit = async (e) => {
    e.preventDefault();
    if (!incomeHead.name.trim()) {
      notify('error', 'Income head name is required.');
      return;
    }
    setSaving('income');
    try {
      await otherIncomeAPI.createHead({
        name: incomeHead.name.trim(),
        code: incomeHead.code.trim(),
        description: incomeHead.description.trim(),
      });
      setIncomeHead(initialIncomeHead);
      notify('success', `Other Income Head "${incomeHead.name.trim()}" created successfully.`);
      await loadChartData();
    } catch (error) {
      notify('error', error.response?.data?.message || error.message || 'Failed to create income head.');
    } finally {
      setSaving('');
    }
  };

  // 5. Update Existing Other Income Head
  const handleUpdateIncomeHead = async (e) => {
    e.preventDefault();
    if (!editingIncomeHead?.name?.trim()) return;
    try {
      await otherIncomeAPI.updateHead(editingIncomeHead._id, {
        name: editingIncomeHead.name.trim(),
        code: editingIncomeHead.code?.trim() || '',
        description: editingIncomeHead.description?.trim() || '',
        isActive: editingIncomeHead.isActive !== false,
      });
      setEditingIncomeHead(null);
      notify('success', 'Income Head updated successfully.');
      await loadChartData();
    } catch (err) {
      notify('error', err.response?.data?.message || err.message || 'Failed to update income head.');
    }
  };

  // 6. Delete or Deactivate Other Income Head
  const handleDeleteIncomeHead = async (id, name) => {
    if (!window.confirm(`Are you sure you want to delete or deactivate Income Head "${name}"?`)) return;
    try {
      setDeletingIncomeHeadId(id);
      const res = await otherIncomeAPI.deleteHead(id);
      notify('success', res.message || `Income Head "${name}" removed.`);
      await loadChartData();
    } catch (err) {
      notify('error', err.response?.data?.message || err.message || 'Failed to delete income head.');
    } finally {
      setDeletingIncomeHeadId(null);
    }
  };

  // 7. View Detailed Income Head Ledger
  const handleViewIncomeHeadLedger = async (head) => {
    setSelectedIncomeHeadForLedger(head);
    setLoadingIncomeHeadLedger(true);
    try {
      const res = await ledgersAPI.queryLedger({
        type: 'OTHER_INCOME',
        entityId: head._id,
      });
      setIncomeHeadLedgerData(res.data || res);
    } catch (err) {
      notify('error', 'Failed to load ledger for this Income Head.');
    } finally {
      setLoadingIncomeHeadLedger(false);
    }
  };

  // Guaranteed safe array fallbacks for search filters
  const q = searchQuery.toLowerCase().trim();
  const safeCategories = Array.isArray(categoriesList) ? categoriesList : [];
  const expenseCategories = safeCategories.filter(isExpenseChartCategory);
  const safeAccounts = Array.isArray(accountsList) ? accountsList : [];
  const safeProperties = Array.isArray(propertiesList) ? propertiesList : [];
  const safeIncomeHeads = Array.isArray(incomeHeadsList) ? incomeHeadsList : [];

  const headSearchTrimmed = expenseHeadSearch.toLowerCase().trim();
  const filteredCategories = expenseCategories.filter((c) => {
    if (q && !c.name?.toLowerCase().includes(q)) return false;
    if (headSearchTrimmed) {
      const matchName = c.name?.toLowerCase().includes(headSearchTrimmed);
      const matchProp = (c.propertyId?.plazaName || c.propertyId?.propertyName || '').toLowerCase().includes(headSearchTrimmed);
      const matchClass = (c.expenseClassification || '').toLowerCase().includes(headSearchTrimmed);
      const matchParent = (c.parentCategoryId?.name || '').toLowerCase().includes(headSearchTrimmed);
      if (!matchName && !matchProp && !matchClass && !matchParent) return false;
    }
    if (expenseHeadMainFilter !== 'ALL') {
      const isSelectedMain = String(c._id) === String(expenseHeadMainFilter);
      const isChildOfSelected = String(c.parentCategoryId?._id || c.parentCategoryId) === String(expenseHeadMainFilter);
      if (!isSelectedMain && !isChildOfSelected) return false;
    }
    if (expenseHeadFilterType === 'GENERAL') {
      return !c.propertyId && (!c.expenseClassification || c.expenseClassification === 'GENERAL_EXPENSE');
    }
    if (expenseHeadFilterType === 'PROPERTY') {
      return c.expenseClassification === 'PROPERTY_OWN_EXPENSE';
    }
    if (expenseHeadFilterType === 'UNIT') {
      return c.expenseClassification === 'UNIT_EXPENSE';
    }
    return true;
  });

  const countAllHeads = expenseCategories.filter((c) => !q || c.name?.toLowerCase().includes(q)).length;
  const countGeneralHeads = expenseCategories.filter((c) => (!q || c.name?.toLowerCase().includes(q)) && (!c.propertyId && (!c.expenseClassification || c.expenseClassification === 'GENERAL_EXPENSE'))).length;
  const countPropertyHeads = expenseCategories.filter((c) => (!q || c.name?.toLowerCase().includes(q)) && (c.expenseClassification === 'PROPERTY_OWN_EXPENSE')).length;
  const countUnitHeads = expenseCategories.filter((c) => (!q || c.name?.toLowerCase().includes(q)) && (c.expenseClassification === 'UNIT_EXPENSE')).length;
  const mainExpenseHeads = expenseCategories.filter((c) => c.isMainHead);
  const filteredAccounts = safeAccounts.filter(
    (a) => !q || a.name?.toLowerCase().includes(q) || a.bankName?.toLowerCase().includes(q) || a.cashHolder?.toLowerCase().includes(q)
  );
  const filteredProperties = safeProperties.filter(
    (p) => !q || p.propertyName?.toLowerCase().includes(q) || p.city?.toLowerCase().includes(q) || p.propertyCode?.toLowerCase().includes(q)
  );
  const filteredIncomeHeads = safeIncomeHeads.filter((h) => !q || h.name?.toLowerCase().includes(q) || h.code?.toLowerCase().includes(q));

  // Compute total account liquidity
  const totalAccountBalance = safeAccounts.reduce((sum, a) => sum + (a.currentBalance || 0), 0);

  return (
    <div className="space-y-6 max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 bg-slate-50 min-h-full font-sans text-slate-900">
      {/* Top Header & Context */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-teal-700 text-white rounded-xl shadow-sm">
              <Layers size={22} />
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tight text-slate-900">Chart of Accounts</h1>
              <p className="text-xs font-medium text-slate-600">
                Master System Directory &bull; Centralized Creation of Accounts, Categories, Properties &amp; Income Heads
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={loadChartData}
            disabled={loading}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold text-xs shadow-sm transition"
          >
            {loading ? (
              <DuroodLoader variant="inline" />
            ) : (
              <>
                <RefreshCw size={14} className="text-slate-600" />
                Refresh Directory
              </>
            )}
          </button>
        </div>
      </div>

      {/* KPI Stats Header Bar */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Expense Heads</span>
            <Tag size={18} className="text-rose-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{expenseCategories.length}</div>
          <div className="text-[11px] font-semibold text-slate-500 mt-0.5">Active categories</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Bank &amp; Cash Accounts</span>
            <Landmark size={18} className="text-blue-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{safeAccounts.length}</div>
          <div className="text-[11px] font-semibold text-slate-500 mt-0.5">{formatPKR(totalAccountBalance)} liquidity</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Properties &amp; Plazas</span>
            <Building2 size={18} className="text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{safeProperties.length}</div>
          <div className="text-[11px] font-semibold text-slate-500 mt-0.5">Registered locations</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Other Income Heads</span>
            <CircleDollarSign size={18} className="text-teal-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{safeIncomeHeads.length}</div>
          <div className="text-[11px] font-semibold text-slate-500 mt-0.5">Receipt heads</div>
        </div>
      </div>

      {/* Action Message Alert Banner */}
      {message.text && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-bold shadow-sm ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          {message.type === 'success' ? <CheckCircle2 size={18} className="text-emerald-600" /> : <AlertTriangle size={18} className="text-rose-600" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Navigation Filter Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2 overflow-x-auto">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              activeTab === 'all'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
            }`}
          >
            All 4 Master Modules
          </button>
          <button
            onClick={() => setActiveTab('expense')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              activeTab === 'expense'
                ? 'bg-rose-700 text-white shadow-sm'
                : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
            }`}
          >
            <Tag size={14} /> New Expense Head
          </button>
          <button
            onClick={() => setActiveTab('account')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              activeTab === 'account'
                ? 'bg-blue-700 text-white shadow-sm'
                : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
            }`}
          >
            <Banknote size={14} /> New Bank / Cash Account
          </button>
          <button
            onClick={() => setActiveTab('property')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              activeTab === 'property'
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
            }`}
          >
            <Building2 size={14} /> New Property / Plaza
          </button>
          <button
            onClick={() => setActiveTab('income')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              activeTab === 'income'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
            }`}
          >
            <CircleDollarSign size={14} /> New Other Income Head
          </button>
        </div>

        <div className="relative min-w-[220px]">
          <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder="Search chart items..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-teal-600 font-semibold"
          />
        </div>
      </div>

      {/* Main Form Grid Sections */}
      <div className="space-y-8">
        {/* Module 1: Expense Head / Category Creation */}
        {(activeTab === 'all' || activeTab === 'expense') && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <div className="border-b border-slate-200 pb-3 mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tag className="text-rose-600" size={20} />
                <h2 className="text-base font-bold text-slate-900">1. Expense Heads &amp; Categories</h2>
              </div>
              <span className="text-xs font-bold bg-rose-100 text-rose-800 px-2.5 py-1 rounded-full">
                {expenseCategories.length} Active Heads
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Form Column */}
              <form onSubmit={handleExpenseSubmit} className="lg:col-span-5 space-y-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <h3 className="text-xs uppercase font-extrabold text-slate-700 tracking-wider">Create New Expense Category / Head</h3>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Expense Name / Category Title * (e.g. Electricity Bill, Property Tax, Maintenance)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Electricity Bill, Property Tax, Property Commission, Maintenance, Office Supplies"
                    value={expenseCategory.name}
                    onChange={(e) => setExpenseCategory({ ...expenseCategory, name: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-rose-600"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={expenseCategory.isMainHead}
                    onChange={(e) => setExpenseCategory({ ...expenseCategory, isMainHead: e.target.checked, parentCategoryId: '' })}
                    className="accent-rose-700"
                  />
                  Create this as a main expense head (for example, IT Office or Rider Expenses)
                </label>

                {/* Report Inclusion Option (Yes / No like Boss Personal) */}
                <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-lg space-y-2">
                  <label className="block text-xs font-bold text-slate-800">
                    Include in Monthly Business Expense Reports? *
                  </label>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition ${!expenseCategory.excludeFromReports ? 'bg-white border-blue-500 shadow-2xs' : 'bg-slate-50 border-slate-200 opacity-75'}`}>
                      <input
                        type="radio"
                        name="reportInclusion"
                        checked={!expenseCategory.excludeFromReports}
                        onChange={() => setExpenseCategory({ ...expenseCategory, excludeFromReports: false })}
                        className="mt-0.5 accent-blue-600"
                      />
                      <div>
                        <div className="font-bold text-slate-900">Yes &bull; Normal Expense</div>
                        <div className="text-[10px] text-slate-500 font-medium leading-tight">Included in monthly expense reports &amp; net business calculations.</div>
                      </div>
                    </label>

                    <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition ${expenseCategory.excludeFromReports ? 'bg-white border-rose-500 shadow-2xs' : 'bg-slate-50 border-slate-200 opacity-75'}`}>
                      <input
                        type="radio"
                        name="reportInclusion"
                        checked={expenseCategory.excludeFromReports}
                        onChange={() => setExpenseCategory({ ...expenseCategory, excludeFromReports: true })}
                        className="mt-0.5 accent-rose-600"
                      />
                      <div>
                        <div className="font-bold text-rose-700">No &bull; Exclude from Reports</div>
                        <div className="text-[10px] text-rose-600 font-medium leading-tight">Handled like Boss/Owner Personal (shows in bank ledger, excluded from business report).</div>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Head / Property & Unit Pickers */}
                <div className="space-y-3 p-3 bg-white border border-slate-200 rounded-lg">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Select Property Head (Optional)</label>
                    <select
                      value={expenseCategory.propertyId}
                      onChange={(e) => {
                        setExpenseCategory({ ...expenseCategory, propertyId: e.target.value, unitId: '' });
                      }}
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-rose-600"
                    >
                      <option value="">-- None (General Expense Head) --</option>
                      {safeProperties.map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.plazaName || p.propertyName} ({p.city || 'Lahore'})
                        </option>
                      ))}
                    </select>
                  </div>

                  {expenseCategory.propertyId && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Select Unit Head (Optional)</label>
                      <select
                        value={expenseCategory.unitId}
                        onChange={(e) => setExpenseCategory({ ...expenseCategory, unitId: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-rose-600"
                      >
                        <option value="">-- None (Property Own Expense Head) --</option>
                        {(
                          safeProperties.find((p) => p._id === expenseCategory.propertyId)?.units || []
                        ).map((u) => (
                          <option key={u._id} value={u._id}>
                            {u.unitName || u.unitNumber || u.name || 'Unit'} {u.tenantName ? `(${u.tenantName})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {!expenseCategory.isMainHead && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Main Expense Head (Optional)</label>
                      <select
                        value={expenseCategory.parentCategoryId}
                        onChange={(e) => {
                          const selectedParentId = e.target.value;
                          const parentObj = mainExpenseHeads.find((h) => String(h._id) === String(selectedParentId));
                          if (parentObj) {
                            setExpenseCategory({
                              ...expenseCategory,
                              parentCategoryId: selectedParentId,
                              propertyId: parentObj.propertyId?._id || parentObj.propertyId || '',
                              unitId: parentObj.unitId?._id || parentObj.unitId || '',
                            });
                          } else {
                            setExpenseCategory({
                              ...expenseCategory,
                              parentCategoryId: selectedParentId,
                            });
                          }
                        }}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-rose-600"
                      >
                        <option value="">-- Legacy / ungrouped expense --</option>
                        {mainExpenseHeads.map((head) => {
                          const propName = head.propertyId?.plazaName || head.propertyId?.propertyName;
                          const scopeSuffix = propName ? ` (${propName})` : ' (General)';
                          return (
                            <option key={head._id} value={head._id}>
                              🏢 {head.name}{scopeSuffix}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}

                  {/* Derived Scope Status Badge */}
                  <div className="pt-1 flex items-center gap-1.5 text-[11px] font-bold">
                    <span className="text-slate-500">Head Scope:</span>
                    {!expenseCategory.propertyId ? (
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300">
                        🌐 General Expense
                      </span>
                    ) : !expenseCategory.unitId ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-300">
                        🏢 Property Own Expense ({safeProperties.find((p) => p._id === expenseCategory.propertyId)?.plazaName})
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-300">
                        🚪 Unit Expense ({safeProperties.find((p) => p._id === expenseCategory.propertyId)?.plazaName})
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={saving === 'expense'}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-rose-700 hover:bg-rose-800 px-4 py-2.5 text-xs font-bold text-white transition disabled:opacity-50"
                >
                  {saving === 'expense' ? (
                    <DuroodLoader variant="inline" className="text-white" />
                  ) : (
                    <>
                      <Plus size={16} />
                      Add Expense Head
                    </>
                  )}
                </button>
              </form>

              {/* Directory List Column */}
              <div className="lg:col-span-7 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2">
                  <div>
                    <h3 className="text-xs uppercase font-extrabold text-slate-700 tracking-wider">
                      Active Expense Heads Directory
                    </h3>
                    <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                      Click any head to view itemized expenses
                    </p>
                  </div>
                  <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full self-start sm:self-auto">
                    {filteredCategories.length} / {countAllHeads} Heads
                  </span>
                </div>

                {/* Filter and Search Bar for Expense Heads */}
                <div className="space-y-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search expense head by name or property..."
                      value={expenseHeadSearch}
                      onChange={(e) => setExpenseHeadSearch(e.target.value)}
                      className="w-full pl-9 pr-8 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-rose-600 font-semibold shadow-2xs"
                    />
                    {expenseHeadSearch && (
                      <button
                        type="button"
                        onClick={() => setExpenseHeadSearch('')}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5"
                        title="Clear search"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {/* Filter Pills */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setExpenseHeadFilterType('ALL')}
                      className={`px-2.5 py-1 rounded-lg font-bold transition flex items-center gap-1 ${
                        expenseHeadFilterType === 'ALL'
                          ? 'bg-slate-800 text-white shadow-2xs'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>All</span>
                      <span className="text-[10px] opacity-75">({countAllHeads})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpenseHeadFilterType('GENERAL')}
                      className={`px-2.5 py-1 rounded-lg font-bold transition flex items-center gap-1 ${
                        expenseHeadFilterType === 'GENERAL'
                          ? 'bg-rose-700 text-white shadow-2xs'
                          : 'bg-white text-rose-700 border border-rose-200 hover:bg-rose-50'
                      }`}
                    >
                      <span>🌐 General</span>
                      <span className="text-[10px] opacity-75">({countGeneralHeads})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpenseHeadFilterType('PROPERTY')}
                      className={`px-2.5 py-1 rounded-lg font-bold transition flex items-center gap-1 ${
                        expenseHeadFilterType === 'PROPERTY'
                          ? 'bg-emerald-700 text-white shadow-2xs'
                          : 'bg-white text-emerald-700 border border-emerald-200 hover:bg-emerald-50'
                      }`}
                    >
                      <Building2 size={12} />
                      <span>Properties</span>
                      <span className="text-[10px] opacity-75">({countPropertyHeads})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpenseHeadFilterType('UNIT')}
                      className={`px-2.5 py-1 rounded-lg font-bold transition flex items-center gap-1 ${
                        expenseHeadFilterType === 'UNIT'
                          ? 'bg-blue-700 text-white shadow-2xs'
                          : 'bg-white text-blue-700 border border-blue-200 hover:bg-blue-50'
                      }`}
                    >
                      <Layers size={12} />
                      <span>Units</span>
                      <span className="text-[10px] opacity-75">({countUnitHeads})</span>
                    </button>
                  </div>

                  {/* Main Head Specific Filter */}
                  {mainExpenseHeads.length > 0 && (
                    <div className="pt-1 flex items-center gap-2">
                      <select
                        value={expenseHeadMainFilter}
                        onChange={(e) => setExpenseHeadMainFilter(e.target.value)}
                        className="flex-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:border-rose-600 shadow-2xs"
                      >
                        <option value="ALL">-- View All Main Heads ({mainExpenseHeads.length}) --</option>
                        {mainExpenseHeads.map((h) => {
                          const childCount = expenseCategories.filter((c) => String(c.parentCategoryId?._id || c.parentCategoryId) === String(h._id)).length;
                          return (
                            <option key={h._id} value={h._id}>
                              🏢 {h.name} ({childCount} sub-heads)
                            </option>
                          );
                        })}
                      </select>
                      {expenseHeadMainFilter !== 'ALL' && (
                        <button
                          type="button"
                          onClick={() => setExpenseHeadMainFilter('ALL')}
                          className="px-2 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold shrink-0"
                          title="Show all main heads"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Directory List Box */}
                <div className="max-h-[420px] overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-200 bg-white p-3 space-y-4">
                  {filteredCategories.length === 0 ? (
                    <div className="p-6 text-center space-y-2">
                      <div className="text-xs text-slate-500 font-semibold">
                        {expenseHeadSearch
                          ? `No expense heads found matching "${expenseHeadSearch}".`
                          : expenseHeadMainFilter !== 'ALL'
                          ? 'No sub-heads found under this main head.'
                          : 'No expense heads matching selected filter.'}
                      </div>
                      {(expenseHeadSearch || expenseHeadFilterType !== 'ALL' || expenseHeadMainFilter !== 'ALL') && (
                        <button
                          type="button"
                          onClick={() => {
                            setExpenseHeadSearch('');
                            setExpenseHeadFilterType('ALL');
                            setExpenseHeadMainFilter('ALL');
                          }}
                          className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-xs"
                        >
                          Clear Filters
                        </button>
                      )}
                    </div>
                  ) : (
                    (() => {
                      const generalGroup = filteredCategories.filter(
                        (c) => !c.propertyId && (!c.expenseClassification || c.expenseClassification === 'GENERAL_EXPENSE')
                      );
                      const propertyGroup = filteredCategories.filter(
                        (c) => c.expenseClassification === 'PROPERTY_OWN_EXPENSE'
                      );
                      const unitGroup = filteredCategories.filter(
                        (c) => c.expenseClassification === 'UNIT_EXPENSE'
                      );

                      const renderHeadItem = (c) => {
                        const childCount = c.isMainHead
                          ? safeCategories.filter((child) => String(child.parentCategoryId?._id || child.parentCategoryId) === String(c._id)).length
                          : 0;

                        return (
                          <div
                            key={c._id}
                            className={`p-2.5 rounded-lg border hover:border-blue-400 hover:bg-slate-50 flex items-center justify-between cursor-pointer transition shadow-2xs ${
                              c.isMainHead ? 'bg-slate-50 border-slate-300 font-bold' : 'border-slate-200 ml-4 bg-white'
                            }`}
                            onClick={() => handleViewHeadDetails(c)}
                          >
                            <div className="flex items-center gap-2.5">
                              {c.isMainHead ? <Layers size={14} className="text-rose-700 shrink-0" /> : <Tag size={14} className="text-rose-600 shrink-0" />}
                              <div>
                                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                                  <span>{c.name}</span>
                                  {c.isMainHead && (
                                    <span className="text-[9px] uppercase font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5">
                                      Main Head ({childCount} sub-heads)
                                    </span>
                                  )}
                                  {!c.isMainHead && c.parentCategoryId && (
                                    <span className="text-[9px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5">
                                      Under: {c.parentCategoryId.name || 'Main Head'}
                                    </span>
                                  )}
                                  {(c.excludeFromReports || /boss|owner personal|kamran ijaz|drawings|rishwat/i.test(c.name)) && (
                                    <span className="text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1" title="Excluded from business expense reports (like Boss/Owner Personal)">
                                      Excluded from Reports
                                    </span>
                                  )}
                                  <Eye size={12} className="text-blue-600 opacity-60" />
                                </div>
                                {c.propertyId && (
                                  <div className="text-[10px] text-slate-500 font-medium">
                                    Property: {c.propertyId.plazaName || c.propertyId.propertyName}
                                  </div>
                                )}
                              </div>
                            </div>
                          <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleViewHeadDetails(c)}
                              className="px-2 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                            >
                              View Expenses
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingCategory({
                                  ...c,
                                  propertyId: c.propertyId?._id || c.propertyId || '',
                                  unitId: c.unitId?._id || c.unitId || '',
                                  parentCategoryId: c.parentCategoryId?._id || c.parentCategoryId || '',
                                })
                              }
                              className="px-2 py-1 text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded hover:bg-amber-100"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCategory(c._id, c.name)}
                              disabled={deletingCatId === c._id}
                              className="p-1.5 text-rose-600 hover:text-rose-900 hover:bg-rose-50 rounded-md transition border border-rose-200 disabled:opacity-50"
                              title={`Delete expense head '${c.name}'`}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    };

                      const renderHierarchy = (group) => {
                        // When searching, show all matching heads immediately without filtering out children whose parents don't match
                        if (headSearchTrimmed) {
                          return group.map(renderHeadItem);
                        }
                        const roots = group.filter((c) => !c.parentCategoryId || c.isMainHead);
                        const renderedIds = new Set();
                        const result = [];
                        roots.forEach((root) => {
                          result.push(renderHeadItem(root));
                          renderedIds.add(String(root._id));
                          group
                            .filter((child) => String(child.parentCategoryId?._id || child.parentCategoryId) === String(root._id))
                            .forEach((child) => {
                              result.push(renderHeadItem(child));
                              renderedIds.add(String(child._id));
                            });
                        });
                        group.forEach((item) => {
                          if (!renderedIds.has(String(item._id))) {
                            result.push(renderHeadItem(item));
                          }
                        });
                        return result;
                      };

                      return (
                        <div className="space-y-4">
                          {/* Section 1: General Expense Head */}
                          {(expenseHeadFilterType === 'ALL' || expenseHeadFilterType === 'GENERAL') && (
                            <div>
                              <div className="text-[11px] font-extrabold uppercase text-slate-800 bg-slate-100 px-2.5 py-1 rounded-md mb-2 flex items-center gap-1.5">
                                <span>🌐 General Expense</span>
                                <span className="text-[10px] font-normal text-slate-600">({generalGroup.length})</span>
                              </div>
                              <div className="space-y-1.5 pl-1">
                                {generalGroup.length > 0 ? (
                                  renderHierarchy(generalGroup)
                                ) : (
                                  <div className="text-xs text-slate-400 italic pl-2 py-1">No General Head found</div>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Section 2: Property Expense Heads */}
                          {(expenseHeadFilterType === 'ALL' || expenseHeadFilterType === 'PROPERTY') && (
                            <div>
                              <div className="text-[11px] font-extrabold uppercase text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200 mb-2 flex items-center gap-1.5">
                                <Building2 size={14} />
                                <span>🏢 Properties</span>
                                <span className="text-[10px] font-normal text-emerald-700">({propertyGroup.length})</span>
                              </div>
                              <div className="space-y-1.5 pl-1">
                                {propertyGroup.length > 0 ? (
                                  renderHierarchy(propertyGroup)
                                ) : (
                                  <div className="text-xs text-slate-400 italic pl-2 py-1">No Property Heads found</div>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Section 3: Unit Expense Heads */}
                          {(expenseHeadFilterType === 'ALL' || expenseHeadFilterType === 'UNIT') && (
                            <div>
                              <div className="text-[11px] font-extrabold uppercase text-blue-800 bg-blue-50 px-2.5 py-1 rounded-md border border-blue-200 mb-2 flex items-center gap-1.5">
                                <Layers size={14} />
                                <span>🚪 Units</span>
                                <span className="text-[10px] font-normal text-blue-700">({unitGroup.length})</span>
                              </div>
                              <div className="space-y-1.5 pl-1">
                                {unitGroup.length > 0 ? (
                                  renderHierarchy(unitGroup)
                                ) : (
                                  <div className="text-xs text-slate-400 italic pl-2 py-1">No Unit Heads found</div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Module 2: Bank & Cash Liquidity Accounts Creation */}
        {(activeTab === 'all' || activeTab === 'account') && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <div className="border-b border-slate-200 pb-3 mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Landmark className="text-blue-600" size={20} />
                <h2 className="text-base font-bold text-slate-900">2. Bank &amp; Cash Accounts</h2>
              </div>
              <span className="text-xs font-bold bg-blue-100 text-blue-800 px-2.5 py-1 rounded-full">
                {safeAccounts.length} Active Accounts
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Form Column */}
              <form onSubmit={handleAccountSubmit} className="lg:col-span-5 space-y-3.5 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <h3 className="text-xs uppercase font-extrabold text-slate-700 tracking-wider">Create Bank / Cash Account</h3>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Account Type *</label>
                    <select
                      value={account.accountType}
                      onChange={(e) => setAccount({ ...account, accountType: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                    >
                      <option value="BANK">Bank Account</option>
                      <option value="CASH">Cash in Hand / Custodian</option>
                      <option value="SUSPENSE">Suspense Account</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Opening Balance (PKR)</label>
                    <input
                      type="number"
                      step="any"
                      placeholder="0.00"
                      value={account.openingBalance}
                      onChange={(e) => setAccount({ ...account, openingBalance: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Account Title / Display Name *</label>
                  <input
                    type="text"
                    required
                    placeholder={account.accountType === 'BANK' ? 'e.g. Bank Al Falah (Kamran Ijaz)' : account.accountType === 'SUSPENSE' ? 'e.g. Suspense Account' : 'e.g. Cash in Hand (Majid Javed)'}
                    value={account.accountName}
                    onChange={(e) => setAccount({ ...account, accountName: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>

                {account.accountType === 'BANK' ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">Bank Name *</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Bank Al Falah"
                          value={account.bankName}
                          onChange={(e) => setAccount({ ...account, bankName: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">Account / IBAN No.</label>
                        <input
                          type="text"
                          placeholder="e.g. 550192831002"
                          value={account.accountNumber}
                          onChange={(e) => setAccount({ ...account, accountNumber: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                        />
                      </div>
                    </div>
                  </>
                ) : account.accountType === 'CASH' ? (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Cash Custodian / Holder Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Majid Javed (Cashier)"
                      value={account.cashHolder}
                      onChange={(e) => setAccount({ ...account, cashHolder: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={saving === 'account'}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 hover:bg-blue-800 px-4 py-2.5 text-xs font-bold text-white transition disabled:opacity-50"
                >
                  {saving === 'account' ? (
                    <DuroodLoader variant="inline" className="text-white" />
                  ) : (
                    <>
                      <Plus size={16} />
                      Register Account
                    </>
                  )}
                </button>
              </form>

              {/* Directory List Column */}
              <div className="lg:col-span-7">
                <h3 className="text-xs uppercase font-extrabold text-slate-700 tracking-wider mb-3">Active Accounts &amp; Current Balances</h3>
                <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-200 bg-white">
                  {filteredAccounts.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500 font-semibold">No financial accounts found.</div>
                  ) : (
                    filteredAccounts.map((a, i) => (
                      <div key={a._id || i} className="p-3 flex items-center justify-between hover:bg-slate-50">
                        <div className="flex items-center gap-3">
                          {a.type === 'CASH' ? (
                            <Wallet size={16} className="text-amber-600" />
                          ) : a.type === 'SUSPENSE' ? (
                            <Layers size={16} className="text-violet-600" />
                          ) : (
                            <Landmark size={16} className="text-blue-600" />
                          )}
                          <div>
                            <div className="text-xs font-bold text-slate-900">{a.name}</div>
                            <div className="text-[10px] text-slate-500 font-medium">
                              {a.type === 'CASH'
                                ? `Custodian: ${a.cashHolder || 'General Cash'}`
                                : a.type === 'SUSPENSE'
                                ? 'Suspense / Holding Account'
                                : `Bank: ${a.bankName || 'Bank'} ${a.accountNumber ? `(${a.accountNumber})` : ''}`}
                            </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs font-extrabold font-mono text-slate-900">{formatPKR(a.currentBalance)}</div>
                          <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                            a.type === 'CASH'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : a.type === 'SUSPENSE'
                              ? 'bg-violet-50 text-violet-700 border-violet-200'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}>
                            {a.type}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Module 3: Property / Plaza Portfolio Creation */}
        {(activeTab === 'all' || activeTab === 'property') && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <div className="border-b border-slate-200 pb-3 mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="text-emerald-600" size={20} />
                <h2 className="text-base font-bold text-slate-900">3. Properties &amp; Commercial Plazas</h2>
              </div>
              <span className="text-xs font-bold bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full">
                {safeProperties.length} Registered Plazas
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Form Column */}
              <form onSubmit={handlePropertySubmit} className="lg:col-span-5 space-y-3.5 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <h3 className="text-xs uppercase font-extrabold text-slate-700 tracking-wider">Register Property / Plaza</h3>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Property Name / Plaza Title *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Zam Zam Heights, Pixx Plaza, Commercial Market"
                    value={property.propertyName}
                    onChange={(e) => setProperty({ ...property, propertyName: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Property Type</label>
                    <select
                      value={property.propertyType}
                      onChange={(e) => setProperty({ ...property, propertyType: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-600"
                    >
                      <option value="PLAZA">Plaza</option>
                      <option value="BUILDING">Building</option>
                      <option value="HOUSE">House</option>
                      <option value="SHOPS">Shops</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">City</label>
                    <input
                      type="text"
                      placeholder="e.g. Lahore"
                      value={property.city}
                      onChange={(e) => setProperty({ ...property, city: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Address / Location</label>
                  <input
                    type="text"
                    placeholder="e.g. Main Boulevard, Gulberg III"
                    value={property.address}
                    onChange={(e) => setProperty({ ...property, address: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving === 'property'}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2.5 text-xs font-bold text-white transition disabled:opacity-50"
                >
                  {saving === 'property' ? (
                    <DuroodLoader variant="inline" className="text-white" />
                  ) : (
                    <>
                      <Plus size={16} />
                      Add Property
                    </>
                  )}
                </button>
              </form>

              {/* Directory List Column */}
              <div className="lg:col-span-7">
                <h3 className="text-xs uppercase font-extrabold text-slate-700 tracking-wider mb-3">Registered Properties Directory</h3>
                <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-200 bg-white">
                  {filteredProperties.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500 font-semibold">No properties registered.</div>
                  ) : (
                    filteredProperties.map((p, i) => (
                      <div key={p._id || i} className="p-3 flex items-center justify-between hover:bg-slate-50">
                        <div className="flex items-center gap-3">
                          <Building2 size={16} className="text-emerald-600" />
                          <div>
                            <div className="text-xs font-bold text-slate-900">{p.propertyName || p.plazaName}</div>
                            <div className="text-[10px] text-slate-500 font-medium">
                              Code: <span className="font-mono">{p.propertyCode}</span> &bull; {p.city || 'Lahore'} &bull; {p.units?.length || 0} units
                            </div>
                          </div>
                        </div>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {p.propertyType || 'PLAZA'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Module 4: Other Income Heads Creation */}
        {(activeTab === 'all' || activeTab === 'income') && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <div className="border-b border-slate-200 pb-3 mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CircleDollarSign className="text-teal-600" size={20} />
                <h2 className="text-base font-bold text-slate-900">4. Other Income Heads</h2>
              </div>
              <span className="text-xs font-bold bg-teal-100 text-teal-800 px-2.5 py-1 rounded-full">
                {safeIncomeHeads.length} Active Receipt Heads
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Form Column */}
              <form onSubmit={handleIncomeSubmit} className="lg:col-span-5 space-y-3.5 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <h3 className="text-xs uppercase font-extrabold text-slate-700 tracking-wider">Create Other-Income Head</h3>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Income Head Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Scrap Sale, Late Payment Fine, Utility Recovery"
                    value={incomeHead.name}
                    onChange={(e) => setIncomeHead({ ...incomeHead, name: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Head Code / Reference (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. INC-04"
                    value={incomeHead.code}
                    onChange={(e) => setIncomeHead({ ...incomeHead, code: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Description (Optional)</label>
                  <textarea
                    rows="2"
                    placeholder="Short description of income type..."
                    value={incomeHead.description}
                    onChange={(e) => setIncomeHead({ ...incomeHead, description: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-lg p-2.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving === 'income'}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2.5 text-xs font-bold text-white transition disabled:opacity-50"
                >
                  {saving === 'income' ? (
                    <DuroodLoader variant="inline" className="text-white" />
                  ) : (
                    <>
                      <Plus size={16} />
                      Add Other-Income Head
                    </>
                  )}
                </button>
              </form>

              {/* Directory List Column */}
              <div className="lg:col-span-7">
                <h3 className="text-xs uppercase font-extrabold text-slate-700 tracking-wider mb-3">Other Income Heads Directory</h3>
                <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-200 bg-white">
                  {filteredIncomeHeads.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500 font-semibold">No other-income heads found.</div>
                  ) : (
                    filteredIncomeHeads.map((h, i) => (
                      <div key={h._id || i} className="p-3 flex items-center justify-between hover:bg-slate-50 transition gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <CircleDollarSign size={18} className="text-teal-600 shrink-0" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-900 truncate">{h.name}</span>
                              {h.isActive === false && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold border border-amber-200">
                                  Inactive
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-medium truncate">{h.description || 'General Income Head'}</div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {h.code && (
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                              {h.code}
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => handleViewIncomeHeadLedger(h)}
                            className="px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 font-bold text-[11px] flex items-center gap-1 transition shadow-2xs border border-teal-200"
                            title={`View Ledger for ${h.name}`}
                          >
                            <BookOpen size={12} />
                            Ledger
                          </button>

                          <button
                            type="button"
                            onClick={() => setEditingIncomeHead({ ...h })}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-700 transition"
                            title="Edit Income Head"
                          >
                            <Pencil size={13} />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteIncomeHead(h._id, h.name)}
                            disabled={deletingIncomeHeadId === h._id}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 transition disabled:opacity-50"
                            title="Delete or Deactivate Income Head"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Head Details Modal */}
      {selectedHeadForDetails && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <Tag size={20} className="text-rose-600" />
                  <h2 className="text-lg font-black text-slate-900">
                    Expense Head: {selectedHeadForDetails.name}
                  </h2>
                </div>
                <p className="text-xs font-semibold text-slate-500 mt-1">
                  Scope:{' '}
                  {selectedHeadForDetails.expenseClassification === 'UNIT_EXPENSE'
                    ? 'Unit Expense'
                    : selectedHeadForDetails.expenseClassification === 'PROPERTY_OWN_EXPENSE'
                    ? `Property Own Expense (${selectedHeadForDetails.propertyId?.plazaName || 'Property'})`
                    : 'General Expense'}
                </p>
              </div>
              <button
                onClick={() => setSelectedHeadForDetails(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
              >
                <X size={20} />
              </button>
            </div>

            {/* Total Aggregate Summary */}
            <div className="grid grid-cols-2 gap-4 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-500">Total Recorded Transactions</span>
                <div className="text-xl font-black text-slate-900 font-mono mt-0.5">
                  {headTransactions.length}
                </div>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-500">Total Aggregate Amount</span>
                <div className="text-xl font-black text-rose-700 font-mono mt-0.5">
                  {formatPKR(headTransactions.reduce((sum, t) => sum + (t.amount || 0), 0))}
                </div>
              </div>
            </div>

            {/* Configured Sub-Heads under this Head */}
            {(() => {
              const subHeads = safeCategories.filter(
                (child) => String(child.parentCategoryId?._id || child.parentCategoryId) === String(selectedHeadForDetails._id)
              );
              if (subHeads.length === 0) return null;
              return (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                  <div className="text-xs font-black uppercase text-slate-700 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Tag size={13} className="text-rose-600" />
                      Configured Sub-Heads under this Main Head ({subHeads.length})
                    </span>
                    <span className="text-[10px] text-slate-500 font-semibold">Active expense sub-categories</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
                    {subHeads.map((sub) => (
                      <span
                        key={sub._id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-800 shadow-2xs"
                      >
                        <Tag size={12} className="text-rose-500" />
                        {sub.name}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Itemized Transactions Table */}
            <div className="flex-1 overflow-y-auto border border-slate-200 rounded-xl bg-white">
              {loadingHeadDetails ? (
                <DuroodLoader variant="section" className="p-8" />
              ) : headTransactions.length === 0 ? (
                <div className="p-8 text-center text-xs font-bold text-slate-500">No expense transactions recorded under this head yet.</div>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 border-b border-slate-200 text-slate-700 font-extrabold uppercase text-[10px]">
                    <tr>
                      <th className="p-3">Date</th>
                      <th className="p-3">V.N</th>
                      <th className="p-3">Expense Category / Narration</th>
                      <th className="p-3">Paid From (Cr)</th>
                      <th className="p-3 text-right">Amount (PKR)</th>
                      <th className="p-3 text-center">Voucher</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-semibold text-slate-900">
                    {headTransactions.map((tx) => (
                      <tr key={tx._id} className="hover:bg-slate-50">
                        <td className="p-3 whitespace-nowrap">{tx.date ? tx.date.split('T')[0] : ''}</td>
                        <td className="p-3 font-mono font-bold text-blue-700">{tx.voucherNo}</td>
                        <td className="p-3 max-w-xs truncate">{tx.detail}</td>
                        <td className="p-3">{resolveTransactionAccounts(tx).cr}</td>
                        <td className="p-3 text-right font-mono font-bold text-rose-700">
                          {formatPKR(tx.amount)}
                        </td>
                        <td className="p-3 text-center">
                          <button
                            onClick={() => vouchersAPI.downloadSingleVoucherPDF(tx._id, tx.voucherNo)}
                            className="p-1.5 text-blue-700 hover:bg-blue-50 border border-blue-200 rounded-lg transition inline-flex items-center gap-1 text-[11px] font-bold"
                            title="Download Voucher PDF"
                          >
                            <Printer size={13} /> PDF
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={async () => {
                  if (!selectedHeadForDetails?._id) return;
                  try {
                    setDownloadingPdfHead(true);
                    const safeName = (selectedHeadForDetails.name || 'Expense_Head')
                      .replace(/[^a-zA-Z0-9_-]/g, '_')
                      .replace(/__+/g, '_')
                      .replace(/^_+|_+$/g, '')
                      .slice(0, 50);
                    const filename = `Pixx_Technologies_Head_Ledger_${safeName}.pdf`;
                    await ledgersAPI.downloadLedgerPDF(
                      {
                        type: 'ACCOUNT_HEAD',
                        entityId: selectedHeadForDetails._id,
                        datePreset: 'ALL',
                      },
                      filename
                    );
                  } catch (err) {
                    console.error('Failed to download head ledger PDF:', err);
                    alert(err.response?.data?.message || err.message || 'Failed to download Head Ledger PDF.');
                  } finally {
                    setDownloadingPdfHead(false);
                  }
                }}
                disabled={downloadingPdfHead}
                className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-bold text-xs transition flex items-center gap-1.5 shadow-sm"
                title="Download Official A4 PDF Statement for this Expense Head"
              >
                {downloadingPdfHead ? (
                  <DuroodLoader variant="inline" className="text-white" />
                ) : (
                  <>
                    <Download size={14} className="text-white" />
                    <span>Download Head Ledger PDF</span>
                  </>
                )}
              </button>

              <button
                onClick={() => setSelectedHeadForDetails(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-white font-bold text-xs hover:bg-slate-900 transition"
              >
                Close Details
              </button>
            </div>
          </div>
        </div>
      )}

      {editingCategory && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleUpdateCategory} className="bg-white rounded-2xl shadow-2xl p-6 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-black text-slate-900">Edit Expense Head</h2>
              <button type="button" onClick={() => setEditingCategory(null)} className="p-1 text-slate-400 hover:text-slate-800"><X size={18} /></button>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Expense Head Name</label>
              <input
                required
                value={editingCategory.name || ''}
                onChange={(e) => setEditingCategory({ ...editingCategory, name: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-semibold"
              />
            </div>

            {/* Property Head Picker */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Select Property Head (Optional)</label>
              <select
                value={editingCategory.propertyId || ''}
                onChange={(e) => {
                  const pId = e.target.value;
                  setEditingCategory({
                    ...editingCategory,
                    propertyId: pId,
                    unitId: '', // Reset unit if property changed
                    parentCategoryId: pId ? '' : editingCategory.parentCategoryId,
                  });
                }}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold bg-white"
              >
                <option value="">-- None (General Expense Head) --</option>
                {safeProperties.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.plazaName || p.propertyName} ({p.city || 'Lahore'})
                  </option>
                ))}
              </select>
            </div>

            {/* Unit Head Picker - Only if Property is selected */}
            {editingCategory.propertyId && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Select Unit Head (Optional)</label>
                <select
                  value={editingCategory.unitId || ''}
                  onChange={(e) => setEditingCategory({ ...editingCategory, unitId: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold bg-white"
                >
                  <option value="">-- None (Property Own Expense Head) --</option>
                  {(
                    safeProperties.find((p) => p._id === editingCategory.propertyId)?.units || []
                  ).map((u) => (
                    <option key={u._id} value={u._id}>
                      {u.unitName || u.unitNumber || u.name || 'Unit'} {u.tenantName ? `(${u.tenantName})` : ''}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-500 mt-1 font-medium">
                  {editingCategory.unitId
                    ? 'Unit Expense: Head belongs to this specific unit.'
                    : 'Property Own Expense: Head belongs to the whole property/plaza.'}
                </p>
              </div>
            )}

            {/* Main Expense Head / Office - Shown when No Property is selected */}
            {!editingCategory.isMainHead && !editingCategory.propertyId && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Main Expense Head / Office (Optional)
                </label>
                <select
                  value={editingCategory.parentCategoryId || ''}
                  onChange={(e) => setEditingCategory({ ...editingCategory, parentCategoryId: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold bg-white"
                >
                  <option value="">-- Standalone / General Head (No office) --</option>
                  {mainExpenseHeads
                    .filter((head) => head._id !== editingCategory._id && !head.propertyId && !head.unitId)
                    .map((head) => (
                      <option key={head._id} value={head._id}>
                        {head.name}
                      </option>
                    ))}
                </select>
                <p className="text-[10px] text-slate-500 mt-1 font-medium">
                  Group under an office like IT Office Expenses, Bahria Town Office Expenses, etc.
                </p>
              </div>
            )}

            {/* Report Inclusion Option (Yes / No like Boss Personal) */}
            <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-lg space-y-2">
              <label className="block text-xs font-bold text-slate-800">
                Include in Monthly Business Expense Reports? *
              </label>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition ${!editingCategory.excludeFromReports ? 'bg-white border-blue-500 shadow-2xs' : 'bg-slate-50 border-slate-200 opacity-75'}`}>
                  <input
                    type="radio"
                    name="editReportInclusion"
                    checked={!editingCategory.excludeFromReports}
                    onChange={() => setEditingCategory({ ...editingCategory, excludeFromReports: false })}
                    className="mt-0.5 accent-blue-600"
                  />
                  <div>
                    <div className="font-bold text-slate-900">Yes &bull; Normal Expense</div>
                    <div className="text-[10px] text-slate-500 font-medium leading-tight">Included in monthly expense reports.</div>
                  </div>
                </label>

                <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition ${editingCategory.excludeFromReports ? 'bg-white border-rose-500 shadow-2xs' : 'bg-slate-50 border-slate-200 opacity-75'}`}>
                  <input
                    type="radio"
                    name="editReportInclusion"
                    checked={editingCategory.excludeFromReports}
                    onChange={() => setEditingCategory({ ...editingCategory, excludeFromReports: true })}
                    className="mt-0.5 accent-rose-600"
                  />
                  <div>
                    <div className="font-bold text-rose-700">No &bull; Exclude from Reports</div>
                    <div className="text-[10px] text-rose-600 font-medium leading-tight">Handled like Boss Personal (bank ledger only).</div>
                  </div>
                </label>
              </div>
            </div>

            {/* Derived Scope Badge Preview */}
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs font-bold">
              <span className="text-slate-600">Assigned Scope:</span>
              {!editingCategory.propertyId ? (
                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 text-[11px]">
                  🌐 General Expense {editingCategory.parentCategoryId ? `(${mainExpenseHeads.find(h => h._id === editingCategory.parentCategoryId)?.name})` : ''}
                </span>
              ) : !editingCategory.unitId ? (
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px]">
                  🏢 Property Own ({safeProperties.find(p => p._id === editingCategory.propertyId)?.plazaName})
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 text-[11px]">
                  🚪 Unit Expense ({safeProperties.find(p => p._id === editingCategory.propertyId)?.plazaName} - {(safeProperties.find(p => p._id === editingCategory.propertyId)?.units || []).find(u => u._id === editingCategory.unitId)?.unitName || 'Unit'})
                </span>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingCategory(null)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-rose-700 text-white text-xs font-bold">Save Changes</button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Other Income Head Modal */}
      {editingIncomeHead && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleUpdateIncomeHead} className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <CircleDollarSign size={20} className="text-teal-600" />
                <h2 className="text-base font-black text-slate-900">Edit Other Income Head</h2>
              </div>
              <button type="button" onClick={() => setEditingIncomeHead(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Income Head Name *</label>
              <input
                type="text"
                required
                value={editingIncomeHead.name || ''}
                onChange={(e) => setEditingIncomeHead({ ...editingIncomeHead, name: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold"
                placeholder="e.g. Scrap & Asset Sale"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Head Code / Short Code</label>
              <input
                type="text"
                value={editingIncomeHead.code || ''}
                onChange={(e) => setEditingIncomeHead({ ...editingIncomeHead, code: e.target.value.toUpperCase() })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono font-bold"
                placeholder="e.g. OIR-SCRAP"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Description / Notes</label>
              <textarea
                rows="2"
                value={editingIncomeHead.description || ''}
                onChange={(e) => setEditingIncomeHead({ ...editingIncomeHead, description: e.target.value })}
                className="w-full border border-slate-300 rounded-lg p-2.5 text-xs font-semibold"
                placeholder="Description of receipts under this head..."
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="edit-head-active"
                checked={editingIncomeHead.isActive !== false}
                onChange={(e) => setEditingIncomeHead({ ...editingIncomeHead, isActive: e.target.checked })}
                className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <label htmlFor="edit-head-active" className="text-xs font-bold text-slate-700 cursor-pointer">
                Active in System (Shows in Data Entry Dropdowns)
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button type="button" onClick={() => setEditingIncomeHead(null)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 transition">
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Detailed Income Head Ledger Modal */}
      {selectedIncomeHeadForLedger && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <CircleDollarSign size={20} className="text-teal-600" />
                  <h2 className="text-lg font-black text-slate-900">
                    Income Head Ledger: {selectedIncomeHeadForLedger.name}
                  </h2>
                </div>
                <p className="text-xs font-semibold text-slate-500 mt-1">
                  Code: {selectedIncomeHeadForLedger.code || 'INC'} &bull; {selectedIncomeHeadForLedger.description || 'Non-Rental Operational Receipts'}
                </p>
              </div>
              <button
                onClick={() => setSelectedIncomeHeadForLedger(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
              >
                <X size={20} />
              </button>
            </div>

            {/* Total Aggregate Summary */}
            <div className="grid grid-cols-3 gap-3 bg-teal-50/60 p-3.5 rounded-xl border border-teal-200">
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-500">Total Receipts</span>
                <div className="text-xl font-black text-slate-900 font-mono mt-0.5">
                  {incomeHeadLedgerData?.summary?.entryCount || incomeHeadLedgerData?.entries?.length || 0}
                </div>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-500">Total Inflow Received</span>
                <div className="text-xl font-black text-teal-700 font-mono mt-0.5">
                  {formatPKR(incomeHeadLedgerData?.summary?.totalCredit || 0)}
                </div>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-500">Cumulative Ledger Balance</span>
                <div className="text-xl font-black text-slate-900 font-mono mt-0.5">
                  {formatPKR(incomeHeadLedgerData?.summary?.closingBalance || 0)}
                </div>
              </div>
            </div>

            {/* Itemized Transactions Table */}
            <div className="flex-1 overflow-y-auto border border-slate-200 rounded-xl bg-white">
              {loadingIncomeHeadLedger ? (
                <DuroodLoader variant="section" className="p-8" />
              ) : !incomeHeadLedgerData?.entries || incomeHeadLedgerData.entries.length === 0 ? (
                <div className="p-8 text-center text-xs font-bold text-slate-500">
                  No income entries recorded under this head yet.
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 border-b border-slate-200 text-slate-700 font-extrabold uppercase text-[10px]">
                    <tr>
                      <th className="p-3">Date</th>
                      <th className="p-3">Voucher #</th>
                      <th className="p-3">Transaction Detail / Narration</th>
                      <th className="p-3">Received From</th>
                      <th className="p-3">Deposited In (Dr)</th>
                      <th className="p-3 text-right">Credit Inflow (PKR)</th>
                      <th className="p-3 text-right">Running Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-semibold text-slate-900">
                    {incomeHeadLedgerData.entries.map((tx) => (
                      <tr key={tx._id} className="hover:bg-slate-50 transition">
                        <td className="p-3 whitespace-nowrap text-slate-600 font-mono">
                          {tx.date ? new Date(tx.date).toLocaleDateString('en-GB') : '-'}
                        </td>
                        <td className="p-3 font-mono font-bold text-blue-700 whitespace-nowrap">
                          {tx.voucherNo}
                        </td>
                        <td className="p-3 max-w-xs truncate">
                          <div className="font-bold text-slate-900">{tx.detail}</div>
                          {tx.propertyName && (
                            <div className="text-[10px] text-slate-500">
                              Property: {tx.propertyName}
                            </div>
                          )}
                        </td>
                        <td className="p-3 whitespace-nowrap text-slate-700 font-medium">
                          {tx.receivedFrom || '-'}
                        </td>
                        <td className="p-3 whitespace-nowrap text-slate-600 font-medium">
                          {tx.drAccount || '-'}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                          {formatPKR(tx.credit || tx.amount || 0)}
                        </td>
                        <td className="p-3 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                          {formatPKR(tx.balance || 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200 gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                {onNavigateToLedgers && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIncomeHeadForLedger(null);
                      onNavigateToLedgers('OTHER_INCOME', selectedIncomeHeadForLedger._id);
                    }}
                    className="px-4 py-2 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 font-bold text-xs hover:bg-teal-100 transition flex items-center gap-1.5"
                  >
                    <BookOpen size={14} /> Open in Central Ledger Screen
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    if (!selectedIncomeHeadForLedger?._id) return;
                    try {
                      setDownloadingPdfHead(true);
                      const safeName = (selectedIncomeHeadForLedger.name || 'Income_Head')
                        .replace(/[^a-zA-Z0-9_-]/g, '_')
                        .slice(0, 50);
                      const filename = `Pixx_Technologies_Income_Head_${safeName}.pdf`;
                      await ledgersAPI.downloadLedgerPDF(
                        {
                          type: 'OTHER_INCOME',
                          entityId: selectedIncomeHeadForLedger._id,
                          datePreset: 'ALL',
                        },
                        filename
                      );
                    } catch (err) {
                      console.error('Failed to download income head ledger PDF:', err);
                      alert(err.response?.data?.message || err.message || 'Failed to download Income Head PDF.');
                    } finally {
                      setDownloadingPdfHead(false);
                    }
                  }}
                  disabled={downloadingPdfHead}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-bold text-xs transition flex items-center gap-1.5 shadow-sm"
                  title="Download Official A4 PDF Statement for this Income Head"
                >
                  {downloadingPdfHead ? (
                    <DuroodLoader variant="inline" className="text-white" />
                  ) : (
                    <>
                      <Download size={14} className="text-white" />
                      <span>Download Income Ledger PDF</span>
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setSelectedIncomeHeadForLedger(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-white font-bold text-xs hover:bg-slate-900 transition"
              >
                Close Ledger
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ChartOfAccountsPage;
