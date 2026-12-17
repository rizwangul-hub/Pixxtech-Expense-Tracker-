import React, { useState, useEffect, useRef, useMemo } from 'react';
import { accountsAPI, transactionsAPI, uploadAPI } from '../services/api.js';
import { EvidenceImageUpload } from './EvidenceImageUpload.jsx';
import { AiNarrationButton } from './AiNarrationButton.jsx';
import CelebrationOverlay from './CelebrationOverlay.jsx';
import { DuroodLoader } from './DuroodLoader.jsx';
import { useUnsavedGuard } from '../utils/unsavedChangesRegistry.js';
import {
  Send,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  Command,
  Building,
  Tag,
  Hash,
  Calendar,
  DollarSign,
  FileText,
  Plus,
} from 'lucide-react';

const QUICK_TAGS = [
  'Paid for fuel expenses',
  'Office electricity & utility bill',
  'Staff tea, lunch & entertainment',
  'Salary advance disbursed',
  'Monthly maintenance & repair',
  'Printing, stationery & office supplies',
  'BOSS purchases & material',
  'Bank transfer for operational liquidity',
];

const formatPKR = (val) => {
  if (val === '' || val === null || isNaN(val)) return 'Rs. 0';
  return 'Rs. ' + new Intl.NumberFormat('en-PK').format(Number(val));
};

export const VoucherEntryForm = ({
  accounts = [],
  categories = [],
  properties = [],
  onVoucherCreated,
  canManageMasterData = false,
  onMasterDataChanged,
}) => {
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [voucherNo, setVoucherNo] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [parentCategoryId, setParentCategoryId] = useState('');
  const [drAccountId, setDrAccountId] = useState('');
  const [crAccountId, setCrAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [detail, setDetail] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [evidenceFiles, setEvidenceFiles] = useState([]);
  const [rentMonth, setRentMonth] = useState('');

  const derivedClassification = unitId
    ? 'UNIT_EXPENSE'
    : propertyId
    ? 'PROPERTY_OWN_EXPENSE'
    : 'GENERAL_EXPENSE';

  const expenseScope = propertyId ? 'PROPERTY' : 'GENERAL';
  const propertyExpenseType = unitId ? 'UNIT' : propertyId ? 'OWN' : 'OWN';

  const [loading, setLoading] = useState(false);
  const [fetchingVn, setFetchingVn] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [customCategoryName, setCustomCategoryName] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);
  const [celebration, setCelebration] = useState({ show: false, voucherNo: '' });

  const isVoucherDirty = Boolean(
    (amount && String(amount).trim() !== '') ||
    (detail && detail.trim() !== '') ||
    (evidenceFiles && evidenceFiles.length > 0)
  );
  useUnsavedGuard('VoucherEntryForm', isVoucherDirty, 'Expense Voucher Entry');

  const detailInputRef = useRef(null);

  // Group accounts for dropdowns
  const bankAccounts = accounts.filter((a) => a.type === 'BANK');
  const cashAccounts = accounts.filter((a) => a.type === 'CASH');
  const suspenseAccounts = accounts.filter((a) => a.type === 'SUSPENSE');
  const selectedProperty = properties.find((property) => property._id === propertyId);
  const units = selectedProperty?.units || [];
  const [localCreatedCategories, setLocalCreatedCategories] = useState([]);

  const combinedCategories = useMemo(() => {
    const map = new Map();
    (categories || []).forEach((c) => {
      if (c && c._id) map.set(String(c._id), c);
    });
    (localCreatedCategories || []).forEach((c) => {
      if (c && c._id) map.set(String(c._id), c);
    });
    return Array.from(map.values());
  }, [categories, localCreatedCategories]);

  const generalMainHeads = combinedCategories.filter(
    (c) => c.type === 'EXPENSE' && c.isMainHead && !c.propertyId && !c.unitId
  );

  // Fetch next sequential Voucher Number
  const fetchNextVn = async (targetDate = date) => {
    try {
      setFetchingVn(true);
      const res = await transactionsAPI.suggestVoucherNo(targetDate);
      if (res.suggestedVoucherNo) {
        setVoucherNo(res.suggestedVoucherNo);
      }
    } catch (err) {
      console.warn('Could not auto-fetch VN:', err.message);
    } finally {
      setFetchingVn(false);
    }
  };

  useEffect(() => {
    fetchNextVn(date);
  }, [date]);

  const pendingCategoryIdRef = useRef(null);

  useEffect(() => {
    const activeScopeCategories = combinedCategories.filter((c) => {
      if (c.type !== 'EXPENSE') return false;
      if (c.isMainHead) return false;
      if (unitId) {
        const uId = c.unitId?._id || c.unitId;
        return c.expenseClassification === 'UNIT_EXPENSE' && String(uId) === String(unitId);
      }
      if (propertyId) {
        const pId = c.propertyId?._id || c.propertyId;
        return c.expenseClassification === 'PROPERTY_OWN_EXPENSE' && String(pId) === String(propertyId);
      }
      return (!c.propertyId || !c.expenseClassification || c.expenseClassification === 'GENERAL_EXPENSE');
    });

    const isGeneralScope = !propertyId && !unitId;
    const scopedCategories = isGeneralScope && generalMainHeads.length > 0
      ? (parentCategoryId
          ? activeScopeCategories.filter((c) => String(c.parentCategoryId?._id || c.parentCategoryId) === String(parentCategoryId))
          : [])
      : activeScopeCategories;

    if (scopedCategories.length > 0) {
      const targetId = pendingCategoryIdRef.current || categoryId;
      if (targetId && scopedCategories.some((c) => String(c._id) === String(targetId))) {
        setCategoryId(String(targetId));
        pendingCategoryIdRef.current = null;
      } else if (!categoryId || !scopedCategories.some((c) => String(c._id) === String(categoryId))) {
        setCategoryId(scopedCategories[0]?._id || '');
      }
    } else if (!pendingCategoryIdRef.current) {
      setCategoryId('');
    }
  }, [propertyId, unitId, parentCategoryId, combinedCategories, generalMainHeads.length]);

  const handleCreateCategory = async (e) => {
    e?.preventDefault();
    if (!propertyId && !unitId && generalMainHeads.length > 0 && !parentCategoryId) {
      setError('Please select a specific Main Head above before adding a new expense head.');
      return;
    }
    const name = customCategoryName.trim();
    if (!name) {
      setError('Enter the expense name first, for example Electricity Bill or Maintenance.');
      return;
    }

    if (name) {
      const existing = combinedCategories.find((c) => {
        if (c.name.trim().toLowerCase() !== name.toLowerCase()) return false;
        if (derivedClassification === 'GENERAL_EXPENSE') {
          const matchScope = !c.expenseClassification || c.expenseClassification === 'GENERAL_EXPENSE';
          if (!matchScope) return false;
          if (parentCategoryId) {
            const pId = c.parentCategoryId?._id || c.parentCategoryId;
            return String(pId) === String(parentCategoryId);
          }
          return !c.parentCategoryId && !c.isMainHead;
        }
        if (derivedClassification === 'PROPERTY_OWN_EXPENSE') {
          const pId = c.propertyId?._id || c.propertyId;
          return c.expenseClassification === 'PROPERTY_OWN_EXPENSE' && String(pId) === String(propertyId);
        }
        if (derivedClassification === 'UNIT_EXPENSE') {
          const uId = c.unitId?._id || c.unitId;
          return c.expenseClassification === 'UNIT_EXPENSE' && String(uId) === String(unitId);
        }
        return false;
      });

      if (existing) {
        setCategoryId(existing._id);
        setCustomCategoryName('');
        setError(null);
        setSuccess(`Expense head '${existing.name}' selected.`);
        return;
      }
    }

    try {
      setSavingCategory(true);
      const response = await accountsAPI.createCategory({
        name,
        propertyId: propertyId || null,
        unitId: unitId || null,
        parentCategoryId: parentCategoryId || null,
      });
      const category = response.data?.category || response.category || response.data;
      const targetCatId = category?._id ? String(category._id) : '';

      if (category && category._id) {
        setLocalCreatedCategories((prev) => [...prev.filter((c) => String(c._id) !== String(category._id)), category]);
      }

      if (targetCatId) {
        pendingCategoryIdRef.current = targetCatId;
        setCategoryId(targetCatId);
      }
      setCustomCategoryName('');
      setError(null);
      setSuccess(`Expense head '${category?.name || name}' created and selected.`);

      if (onMasterDataChanged) {
        await onMasterDataChanged();
      }
      if (targetCatId) {
        setCategoryId(targetCatId);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to select expense head.');
    } finally {
      setSavingCategory(false);
    }
  };

  // Handle Form Submission
  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    setError(null);
    setSuccess(null);

    // Client-side validation checks
    if (!voucherNo.trim()) {
      setError('Voucher Number (V.N) is required.');
      return;
    }
    if (!detail.trim()) {
      setError('Transaction Detail / Narration is required.');
      detailInputRef.current?.focus();
      return;
    }
    if (!propertyId && !unitId && generalMainHeads.length > 0 && !parentCategoryId) {
      setError('Please select a specific Main Head first.');
      return;
    }
    if (!categoryId) {
      setError('Please select an Account Head / Category.');
      return;
    }
    if (!crAccountId) {
      setError('Please select a Credit Account (Cr.) - Disbursing / Paid From Account.');
      return;
    }

    const numAmount = Number(amount);
    if (!amount || isNaN(numAmount) || numAmount <= 0) {
      setError('Please enter a valid amount strictly greater than 0.');
      return;
    }

    try {
      setLoading(true);
      const uploadedImages = evidenceFiles.length
        ? (await uploadAPI.images(evidenceFiles)).images
        : [];
      const res = await transactionsAPI.recordVoucher({
        date,
        voucherNo: voucherNo.trim(),
        detail: detail.trim(),
        categoryId,
        parentCategoryId: parentCategoryId || null,
        ...(drAccountId ? { drAccountId } : {}),
        crAccountId,
        amount: numAmount,
        propertyId: propertyId || null,
        unitId: unitId || null,
        expenseClassification: derivedClassification,
        expenseScope,
        propertyExpenseType,
        attachments: uploadedImages,
        rentMonth: date ? date.slice(0, 7) : null,
      });

      const currentVn = voucherNo.trim();
      setSuccess(`Voucher #${currentVn} recorded successfully!`);
      setCelebration({ show: true, voucherNo: `#${currentVn}` });

      // Reset form fields for rapid next entry
      setAmount('');
      setDetail('');
      setPropertyId('');
      setUnitId('');
      setEvidenceFiles([]);
      setRentMonth('');
      setError(null);

      // Fetch the next voucher number
      await fetchNextVn();

      // Trigger parent callback to refresh balance bar & recent table
      if (onVoucherCreated) {
        onVoucherCreated(res.transaction);
      }

      // Re-focus on detail input for immediate next entry
      setTimeout(() => {
        detailInputRef.current?.focus();
      }, 100);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to record voucher.');
    } finally {
      setLoading(false);
    }
  };

  // Keyboard shortcut: Ctrl + Enter or Cmd + Enter to submit
  const handleKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div
      onKeyDown={handleKeyDown}
      className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs"
    >
      <div className="section-bar tab-expense-sky mb-5 shadow-2xs">
        <div>
          <h2 className="section-title flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-white" />
            Quick Expense & Transfer Voucher Entry
          </h2>
          <p className="text-xs text-white/90 font-medium">
            Rapid voucher entry. Press{' '}
            <kbd className="px-1.5 py-0.5 bg-white/20 border border-white/40 rounded text-white font-mono text-[11px]">
              Ctrl + Enter
            </kbd>{' '}
            to save.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchNextVn}
          disabled={fetchingVn}
          className="text-xs font-bold flex items-center gap-1.5 text-white bg-white/20 hover:bg-white/30 border border-white/30 px-3 py-1.5 rounded-lg transition text-white-keep"
        >
          <Sparkles className="w-3.5 h-3.5 text-white-keep" />
          Auto-Gen Next V.N
        </button>
      </div>

      {error && (
        <div className="mb-4 p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-bold flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div>{error}</div>
        </div>
      )}

      {success && (
        <div className="mb-4 p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-bold flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <div>{success}</div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 text-sm font-semibold">
        {/* Row 1: Date & Voucher No */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-extrabold text-slate-900 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-blue-600" /> Entry Date (Voucher Date) <span className="text-red-500 font-bold">*</span>
              </span>
              <span className="text-xs font-mono text-blue-600 font-bold bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">Month: {date ? date.slice(0, 7) : ''}</span>
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 font-semibold focus:outline-none focus:border-blue-600 shadow-2xs"
              required
            />
            <p className="text-xs text-slate-500 mt-1 font-normal">
              Transaction will be saved & reported in this entry date&apos;s month.
            </p>
          </div>

          <div>
            <label className="block text-sm font-extrabold text-slate-900 mb-1.5 flex items-center gap-1.5">
              <Hash className="w-4 h-4 text-blue-600" /> Voucher No (V.N) <span className="text-red-500 font-bold">*</span>
            </label>
            <div className="relative">
              <input
                type="text"
                value={voucherNo}
                onChange={(e) => setVoucherNo(e.target.value)}
                placeholder="e.g. 3067"
                className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-mono text-blue-700 font-bold focus:outline-none focus:border-blue-600 shadow-2xs"
                required
              />
              {fetchingVn && (
                <span className="absolute right-3 top-2.5 text-xs text-slate-600 font-medium">
                  <DuroodLoader variant="inline" />
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Row 2: Property & Unit Pickers (Derives Scope automatically) */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 shadow-2xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Property Picker */}
            <div>
              <label className="block text-sm font-extrabold text-slate-900 mb-1.5 flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5">
                  <Building className="w-4 h-4 text-blue-600" /> Select Property
                </span>
                <span className="text-xs font-normal text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                  Optional &bull; Leave empty for General Expense
                </span>
              </label>
              <select
                value={propertyId}
                onChange={(e) => {
                  const val = e.target.value;
                  setPropertyId(val);
                  setUnitId('');
                  setParentCategoryId('');
                  setCategoryId(''); // Reset head selection on scope change
                }}
                className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 font-semibold focus:outline-none focus:border-blue-600 shadow-2xs"
              >
                <option value="">-- None (General Company Expense) --</option>
                {properties.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.plazaName || p.propertyName} ({p.location || p.city || 'Commercial Plaza'})
                  </option>
                ))}
              </select>
            </div>

            {/* Unit Picker (Shown only if property is selected) */}
            {propertyId ? (
              <div>
                <label className="block text-sm font-extrabold text-slate-900 mb-1.5 flex flex-wrap items-center gap-2">
                  <span>Select Unit / Tenant</span>
                  <span className="text-xs font-normal text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                    Optional &bull; Leave empty for Property Own Expense
                  </span>
                </label>
                <select
                  value={unitId}
                  onChange={(e) => {
                    setUnitId(e.target.value);
                    setParentCategoryId('');
                    setCategoryId(''); // Reset head selection on scope change
                  }}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 font-semibold focus:outline-none focus:border-blue-600 shadow-2xs"
                >
                  <option value="">-- None (Property Own Expense) --</option>
                  {units.map((unit) => (
                    <option key={unit._id} value={unit._id}>
                      {unit.unitName || unit.unitNumber || unit.name || 'Unit'} {unit.tenantName ? `(${unit.tenantName})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="hidden md:flex items-center text-xs font-bold text-slate-500 pt-7">
                <span className="bg-slate-200 text-slate-700 px-3 py-1.5 rounded-lg border border-slate-300">
                  🌐 General Company Expense (No Property Selected)
                </span>
              </div>
            )}
          </div>

          {/* Scope Indicator Badge */}
          <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs font-bold">
            <span className="text-slate-600">Active Expense Head Scope:</span>
            {!propertyId ? (
              <span className="px-2.5 py-1 rounded-md bg-slate-200 text-slate-800 border border-slate-300">
                {parentCategoryId
                  ? `🏢 Main Head: ${generalMainHeads.find((h) => String(h._id) === String(parentCategoryId))?.name || 'Selected'}`
                  : '🌐 General Expense (Select Main Head to view expenses)'}
              </span>
            ) : !unitId ? (
              <span className="px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300">
                🏢 Property Own Expense (Showing Property Heads for {selectedProperty?.plazaName || selectedProperty?.propertyName})
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-md bg-blue-100 text-blue-900 border border-blue-300">
                🚪 Unit Expense (Showing Unit Heads)
              </span>
            )}
          </div>
        </div>

        <EvidenceImageUpload files={evidenceFiles} onChange={setEvidenceFiles} disabled={loading} />

        {/* Row 3: Account Head / Category & Credit Disbursing Account */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Column 1: Account Head / Category */}
          <div>
            <label className="block text-sm font-extrabold text-slate-900 mb-1.5 flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-blue-600" /> Account Head / Category <span className="text-red-500 font-bold">*</span>
              </span>
              <span className="text-xs font-normal text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                Where Expense Goes
              </span>
            </label>
            {!propertyId && !unitId && generalMainHeads.length > 0 && (
              <div className="mb-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Select Specific Main Head <span className="text-red-500 font-bold">*</span>
                </label>
                <select
                  value={parentCategoryId}
                  onChange={(e) => {
                    setParentCategoryId(e.target.value);
                    setCategoryId('');
                  }}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-900 font-semibold focus:outline-none focus:border-blue-600 shadow-2xs"
                  required
                >
                  <option value="">-- Select Specific Main Head --</option>
                  {generalMainHeads.map((head) => (
                    <option key={head._id} value={head._id}>
                      🏢 {head.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              disabled={!propertyId && !unitId && generalMainHeads.length > 0 && !parentCategoryId}
              className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 font-semibold focus:outline-none focus:border-blue-600 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed shadow-2xs"
              required
            >
              {!propertyId && !unitId && generalMainHeads.length > 0 && !parentCategoryId ? (
                <option value="">-- Select Main Head First --</option>
              ) : (
                <option value="">-- Select Expense Head --</option>
              )}
              {(() => {
                const activeScopeCategories = combinedCategories.filter((c) => {
                  if (c.type !== 'EXPENSE') return false;
                  if (unitId) {
                    const uId = c.unitId?._id || c.unitId;
                    return c.expenseClassification === 'UNIT_EXPENSE' && String(uId) === String(unitId);
                  }
                  if (propertyId) {
                    const pId = c.propertyId?._id || c.propertyId;
                    return c.expenseClassification === 'PROPERTY_OWN_EXPENSE' && String(pId) === String(propertyId);
                  }
                  return (!c.propertyId || !c.expenseClassification || c.expenseClassification === 'GENERAL_EXPENSE') && !c.isMainHead;
                });
                const isGeneralScope = !propertyId && !unitId;
                const visibleCategories = isGeneralScope && generalMainHeads.length > 0
                  ? (parentCategoryId
                      ? activeScopeCategories.filter((c) => String(c.parentCategoryId?._id || c.parentCategoryId) === String(parentCategoryId))
                      : [])
                  : activeScopeCategories;

                const selectedMainHead = generalMainHeads.find((h) => String(h._id) === String(parentCategoryId));
                const groupLabel = unitId
                  ? `Unit Expense Categories (${selectedProperty?.plazaName || 'Property'})`
                  : propertyId
                  ? `Property Own Expense Categories (${selectedProperty?.plazaName || 'Property'})`
                  : selectedMainHead
                  ? `${selectedMainHead.name} Categories`
                  : 'General Company Expense Categories';

                const hasSelectedInVisible = visibleCategories.some((c) => String(c._id) === String(categoryId));

                return (
                  <>
                    {(visibleCategories.length > 0 || categoryId) && (
                      <optgroup label={groupLabel}>
                        {visibleCategories.map((c) => (
                          <option key={c._id} value={c._id}>
                            {c.name} {c.isRentalHead ? '(Rental)' : ''}
                          </option>
                        ))}
                        {!hasSelectedInVisible && categoryId && (
                          <option value={categoryId}>
                            {combinedCategories.find((c) => String(c._id) === String(categoryId))?.name || 'Selected Head'}
                          </option>
                        )}
                      </optgroup>
                    )}
                  </>
                );
              })()}
            </select>
            {canManageMasterData && (
              <div className="mt-2 flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={customCategoryName}
                  onChange={(e) => setCustomCategoryName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCreateCategory();
                    }
                  }}
                  disabled={!propertyId && !unitId && generalMainHeads.length > 0 && !parentCategoryId}
                  placeholder={
                    !propertyId && !unitId && generalMainHeads.length > 0 && !parentCategoryId
                      ? "Select main head above to add new expense head..."
                      : "Add new head, e.g. Security Equipment"
                  }
                  maxLength={100}
                  className="flex-1 bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-blue-600 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed shadow-2xs"
                />
                <button
                  type="button"
                  onClick={handleCreateCategory}
                  disabled={savingCategory || (!propertyId && !unitId && generalMainHeads.length > 0 && !parentCategoryId)}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold transition flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                >
                  {savingCategory ? (
                    <DuroodLoader variant="inline" className="text-white" />
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Head</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Column 2: Credit Account (Cr) - Paid From / Disbursing Account */}
          <div>
            <label className="block text-sm font-extrabold text-slate-900 mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <DollarSign className="w-4 h-4 text-rose-600" /> Credit Account (Cr.) <span className="text-red-500 font-bold">*</span>
              </span>
              <span className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md">
                Paid From / Disbursing (Balance Decreases)
              </span>
            </label>
            <select
              value={crAccountId}
              onChange={(e) => setCrAccountId(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 font-semibold focus:outline-none focus:border-blue-600 shadow-2xs"
              required
            >
              <option value="">-- Select Paid From / Disbursing Account --</option>
              <optgroup label="Cash Custodians (Paid from cash)">
                {cashAccounts.map((a) => (
                  <option key={a._id} value={a._id}>
                    {a.name} (PKR {a.currentBalance?.toLocaleString()})
                  </option>
                ))}
              </optgroup>
              <optgroup label="Bank Accounts (Paid from bank)">
                {bankAccounts.map((a) => (
                  <option key={a._id} value={a._id}>
                    {a.name} (PKR {a.currentBalance?.toLocaleString()})
                  </option>
                ))}
              </optgroup>
              {suspenseAccounts.length > 0 && (
                <optgroup label="Suspense Accounts">
                  {suspenseAccounts.map((a) => (
                    <option key={a._id} value={a._id}>
                      {a.name} (PKR {a.currentBalance?.toLocaleString()})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        </div>

        {/* Row 4: Amount with Live PKR Format Preview */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <DollarSign className="w-4 h-4 text-emerald-600" /> Amount (PKR) <span className="text-red-500 font-bold">*</span>
            </label>
            <span className="font-mono text-base font-black text-emerald-800 bg-emerald-50 px-3 py-1 rounded-lg border border-emerald-300 shadow-2xs">
              {formatPKR(amount)}
            </span>
          </div>
          <input
            type="number"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="e.g. 63146"
            className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-base font-mono text-slate-900 font-bold focus:outline-none focus:border-blue-600 shadow-2xs"
            required
          />
        </div>

        {/* Row 5: Transaction Detail / Description with Quick Auto-fill Tags & AI Enhancement */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <label className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-blue-600" /> Transaction Detail / Narration <span className="text-red-500 font-bold">*</span>
            </label>
            <AiNarrationButton
              narration={detail}
              onEnhanced={(enhanced) => {
                setDetail(enhanced);
                detailInputRef.current?.focus();
              }}
              context={{
                type: 'EXPENSE',
                property: selectedProperty?.plazaName || selectedProperty?.propertyName,
                unit: units.find((u) => u._id === unitId)?.unitName,
                category: combinedCategories.find((c) => String(c._id) === String(categoryId))?.name,
                fromAccount: accounts.find((a) => a._id === crAccountId)?.name,
                amount,
                rentMonth: date ? date.slice(0, 7) : null,
              }}
            />
          </div>
          <textarea
            ref={detailInputRef}
            rows="2"
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder="Type transaction narrative or draft (e.g. paid for fuel by majid)..."
            className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 font-semibold focus:outline-none focus:border-blue-600 resize-none shadow-2xs"
            required
          />

          {/* Quick Auto-fill Tags */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-600 font-bold mr-1">Quick Tags:</span>
            {QUICK_TAGS.map((tag, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setDetail((prev) => (prev ? `${prev} - ${tag}` : tag))}
                className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-800 px-2.5 py-1 rounded-md border border-slate-300 font-medium transition shadow-2xs cursor-pointer"
              >
                + {tag}
              </button>
            ))}
          </div>
        </div>

        {/* Submit Button */}
        <div className="pt-3">
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold text-base rounded-xl shadow-md transition flex items-center justify-center gap-2 text-white-keep disabled:opacity-50"
          >
            {loading ? (
              <DuroodLoader variant="inline" className="text-white-keep" />
            ) : (
              <>
                <Send className="w-5 h-5 text-white-keep" />
                <span>Record Voucher (Ctrl + Enter)</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Premium Celebration Animation for Successful Voucher Recording */}
      <CelebrationOverlay
        isOpen={celebration.show}
        type="voucher"
        voucherNo={celebration.voucherNo}
        onClose={() => setCelebration({ show: false, voucherNo: '' })}
      />
    </div>
  );
};

export default VoucherEntryForm;
