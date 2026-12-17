import React, { useState, useEffect } from 'react';
import { rentAPI, uploadAPI, unitsAPI } from '../services/api.js';
import { EvidenceImageUpload } from './EvidenceImageUpload.jsx';
import { AiNarrationButton } from './AiNarrationButton.jsx';
import { DuroodLoader } from './DuroodLoader.jsx';
import { DUROOD_SHARIF_TEXT } from '../utils/loadingTracker.js';
import {
  Building2,
  Home,
  User,
  Calendar,
  CreditCard,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Receipt,
  FileText,
  Sparkles,
  Edit2,
} from 'lucide-react';

const formatPKR = (val) => {
  if (val === '' || val === null || isNaN(val)) return 'Rs. 0';
  return 'Rs. ' + new Intl.NumberFormat('en-PK').format(Number(val));
};

const RENT_QUICK_TAGS = [
  'Cash Received',
  'Bank Transfer',
  'Online Deposit',
  'Advance Rent',
  'Part Payment',
  'Full Month Rent',
];

export const RentCollectionModal = ({
  properties = [],
  accounts = [],
  onRentCollected,
}) => {
  const [selectedPropertyId, setSelectedPropertyId] = useState('');
  const [units, setUnits] = useState([]);
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [selectedUnit, setSelectedUnit] = useState(null);

  const [rentMonth, setRentMonth] = useState(new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [receivingAccountId, setReceivingAccountId] = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [narration, setNarration] = useState('');
  const [notes, setNotes] = useState('');
  const [evidenceFiles, setEvidenceFiles] = useState([]);

  const [loadingUnits, setLoadingUnits] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // Property Unit Rent Editing State (for Sarfraz Khan / Data Entry)
  const [isEditingRent, setIsEditingRent] = useState(false);
  const [newAgreedRent, setNewAgreedRent] = useState('');
  const [savingRent, setSavingRent] = useState(false);
  const [rentUpdateSuccess, setRentUpdateSuccess] = useState('');

  const handleSaveRent = async () => {
    if (!selectedUnit || newAgreedRent === '' || isNaN(Number(newAgreedRent))) return;
    setSavingRent(true);
    setRentUpdateSuccess('');
    try {
      const parsedRent = Math.max(0, Number(newAgreedRent));
      await unitsAPI.updateUnit(selectedUnit._id, { agreedRent: parsedRent });
      setSelectedUnit((prev) => ({ ...prev, agreedRent: parsedRent }));
      setUnits((prev) =>
        prev.map((u) => (u._id === selectedUnit._id ? { ...u, agreedRent: parsedRent } : u))
      );
      setAmountPaid(String(parsedRent));
      setRentUpdateSuccess(`Rent updated to Rs. ${parsedRent.toLocaleString()} successfully!`);
      setIsEditingRent(false);
      setTimeout(() => setRentUpdateSuccess(''), 4000);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update agreed rent.');
    } finally {
      setSavingRent(false);
    }
  };

  // Helper to generate clear default narration
  const generateDefaultNarration = (propId, unitObj, month, noteVal) => {
    const prop = properties.find((p) => p._id === propId);
    const propName = prop?.plazaName || prop?.propertyName || 'Property';
    const uName = unitObj?.unitName || unitObj?.unitNumber || 'Unit';
    const tName = unitObj?.tenantName || '';
    const notePart = noteVal ? ` (Ref: ${noteVal})` : '';
    return `Rent Received: ${propName} - ${uName}${tName ? ` (${tName})` : ''} for ${month}${notePart}`;
  };

  // When property selection changes, load units
  useEffect(() => {
    if (!selectedPropertyId) {
      setUnits([]);
      setSelectedUnitId('');
      setSelectedUnit(null);
      setNarration('');
      return;
    }

    const loadUnits = async () => {
      try {
        setLoadingUnits(true);
        setError(null);
        const res = await rentAPI.getPlazaUnits(selectedPropertyId, rentMonth);
        setUnits(res.units || []);

        if (res.units && res.units.length > 0) {
          const firstUnit = res.units[0];
          setSelectedUnitId(firstUnit._id);
          setSelectedUnit(firstUnit);
          setAmountPaid(String(firstUnit.balanceDue || firstUnit.agreedRent || ''));
          if (firstUnit.defaultReceivingAccount?._id) {
            setReceivingAccountId(firstUnit.defaultReceivingAccount._id);
          }
          setNarration(generateDefaultNarration(selectedPropertyId, firstUnit, rentMonth, notes));
        } else {
          setSelectedUnitId('');
          setSelectedUnit(null);
          setNarration('');
        }
      } catch (err) {
        setError('Failed to fetch plaza units.');
      } finally {
        setLoadingUnits(false);
      }
    };

    loadUnits();
  }, [selectedPropertyId, rentMonth]);

  // When unit selection changes, update unit card and default amount
  const handleUnitChange = (e) => {
    const uId = e.target.value;
    setSelectedUnitId(uId);
    const unit = units.find((u) => u._id === uId);
    setSelectedUnit(unit || null);

    if (unit) {
      setAmountPaid(String(unit.balanceDue || unit.agreedRent || ''));
      if (unit.defaultReceivingAccount?._id) {
        setReceivingAccountId(unit.defaultReceivingAccount._id);
      }
      setNarration(generateDefaultNarration(selectedPropertyId, unit, rentMonth, notes));
    }
  };

  // Real-time breakdown calculations
  const agreedRent = selectedUnit?.agreedRent || 0;
  const balanceDue = selectedUnit?.balanceDue !== undefined ? selectedUnit.balanceDue : agreedRent;
  const numericPaid = Number(amountPaid) || 0;

  const priorCleared = 0;
  const currentMonthCleared = Math.min(numericPaid, balanceDue);
  const advanceRent = Math.max(0, numericPaid - currentMonthCleared);

  // Submit Rent Collection
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!selectedPropertyId || !selectedUnitId || !receivingAccountId || numericPaid <= 0) {
      setError('Please complete all required fields with an amount greater than 0.');
      return;
    }

    const finalNarration = (
      narration ||
      generateDefaultNarration(selectedPropertyId, selectedUnit, rentMonth, notes)
    ).trim();

    try {
      setSubmitting(true);
      const uploadedImages = evidenceFiles.length
        ? (await uploadAPI.images(evidenceFiles)).images
        : [];
      const res = await rentAPI.collectRent({
        propertyId: selectedPropertyId,
        unitId: selectedUnitId,
        rentMonth,
        receivingAccountId,
        amountPaid: numericPaid,
        paymentDate,
        detail: finalNarration,
        narration: finalNarration,
        notes,
        attachments: uploadedImages,
      });

      setSuccess(
        `Rent receipt created! Voucher #${res.voucher?.voucherNo} recorded into receiving account.`
      );

      // Trigger parent callback to refresh balances and tables
      if (onRentCollected) {
        onRentCollected(res);
      }

      // Reset amount and narration
      setAmountPaid('');
      setNarration('');
      setNotes('');
      setEvidenceFiles([]);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to collect rent.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-xl">
      <div className="flex items-center justify-between mb-5 border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Receipt className="w-5 h-5 text-blue-400" />
            Property Rent Collection & Receipt Voucher
          </h2>
          <p className="text-xs text-slate-400">
            Auto-allocates rent collection across arrears, monthly agreed dues, and advance rent.
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/30 rounded-lg text-rose-300 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div>{error}</div>
        </div>
      )}

      {success && (
        <div className="mb-4 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-emerald-300 text-xs flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div>{success}</div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Row 1: Plaza and Target Rent Month */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-extrabold text-slate-200 mb-1.5 flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-blue-400" /> Plaza / Property <span className="text-rose-400">*</span>
            </label>
            <select
              value={selectedPropertyId}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 font-semibold focus:outline-none focus:border-blue-500 transition"
              required
            >
              <option value="">-- Select Plaza --</option>
              {properties.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.plazaName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-extrabold text-slate-200 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-blue-400" /> Rent Billing Month <span className="text-rose-400">*</span>
              </span>
              <span className="text-xs font-mono text-blue-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">YYYY-MM</span>
            </label>
            <input
              type="month"
              value={rentMonth}
              onChange={(e) => setRentMonth(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 font-semibold focus:outline-none focus:border-blue-500 transition"
              required
            />
          </div>
        </div>

        {/* Row 2: Unit Selector */}
        <div>
          <label className="block text-sm font-extrabold text-slate-200 mb-1.5 flex items-center gap-1.5">
            <Home className="w-4 h-4 text-blue-400" /> Leasable Unit / Floor <span className="text-rose-400">*</span>
          </label>
          <select
            value={selectedUnitId}
            onChange={handleUnitChange}
            disabled={loadingUnits || units.length === 0}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500 transition disabled:opacity-50"
            required
          >
            <option value="">
              {loadingUnits
                ? DUROOD_SHARIF_TEXT
                : units.length === 0
                ? '-- Select a plaza first --'
                : '-- Select Unit --'}
            </option>
            {units.map((u) => (
              <option key={u._id} value={u._id}>
                {u.unitName} - {u.tenantName || 'Vacant'} (Agreed: Rs.{' '}
                {u.agreedRent?.toLocaleString()})
              </option>
            ))}
          </select>
        </div>

        {/* Dynamic Tenant Info Card */}
        {selectedUnit && (
          <div className="bg-slate-950 border border-slate-800/80 rounded-lg p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex items-center gap-2">
              <div className="p-2 bg-slate-800 rounded text-slate-400">
                <User className="w-4 h-4" />
              </div>
              <div>
                <span className="text-[11px] text-slate-400 block">Tenant Name</span>
                <span className="text-sm font-semibold text-white truncate block">
                  {selectedUnit.tenantName || 'N/A'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="p-2 bg-slate-800 rounded text-slate-400">
                <CreditCard className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] text-slate-400 block">Agreed Monthly Rent</span>
                  {!isEditingRent && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewAgreedRent(String(selectedUnit.agreedRent || ''));
                        setIsEditingRent(true);
                      }}
                      className="text-[10px] text-blue-400 hover:text-blue-300 font-bold flex items-center gap-0.5 cursor-pointer transition"
                      title="Edit agreed rent for this unit"
                    >
                      <Edit2 className="w-2.5 h-2.5" /> Edit Rent
                    </button>
                  )}
                </div>
                {isEditingRent ? (
                  <div className="mt-1 flex items-center gap-1">
                    <input
                      type="number"
                      step="any"
                      value={newAgreedRent}
                      onChange={(e) => setNewAgreedRent(e.target.value)}
                      className="w-24 bg-slate-900 border border-blue-500 rounded px-1.5 py-0.5 text-xs text-white font-mono font-bold focus:outline-none"
                      placeholder="New Rent"
                      autoFocus
                    />
                    <button
                      type="button"
                      disabled={savingRent}
                      onClick={handleSaveRent}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold px-2 py-0.5 rounded transition disabled:opacity-50"
                    >
                      {savingRent ? <DuroodLoader variant="inline" className="text-[10px] text-white" /> : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingRent(false)}
                      className="bg-slate-800 hover:bg-slate-700 text-slate-400 text-[10px] font-bold px-1.5 py-0.5 rounded transition"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <span className="text-sm font-mono font-bold text-emerald-400">
                    {formatPKR(selectedUnit.agreedRent)}
                  </span>
                )}
                {rentUpdateSuccess && (
                  <span className="text-[10px] text-emerald-400 block mt-0.5 font-semibold">
                    {rentUpdateSuccess}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="p-2 bg-slate-800 rounded text-slate-400">
                <Calendar className="w-4 h-4" />
              </div>
              <div>
                <span className="text-[11px] text-slate-400 block">Payment Due Day</span>
                <span className="text-sm font-semibold text-amber-300">
                  {selectedUnit.dueDay ? `${selectedUnit.dueDay}th of month` : 'N/A'}
                </span>
              </div>
            </div>
          </div>
        )}

        <EvidenceImageUpload files={evidenceFiles} onChange={setEvidenceFiles} disabled={submitting} />

        {/* Row 3: Amount Paid & Payment Date */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-extrabold text-slate-200">
                Amount Paid (PKR) <span className="text-rose-400">*</span>
              </label>
              <span className="font-mono text-sm font-bold text-emerald-400 bg-slate-900 px-2.5 py-0.5 rounded border border-slate-800">
                {formatPKR(amountPaid)}
              </span>
            </div>
            <input
              type="number"
              step="any"
              value={amountPaid}
              onChange={(e) => setAmountPaid(e.target.value)}
              placeholder="e.g. 85000"
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-blue-500 transition"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-extrabold text-slate-200 mb-1.5 flex items-center justify-between">
              <span>Entry Date (Payment Date) <span className="text-emerald-400">*</span></span>
              <span className="text-xs font-mono text-emerald-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">Month: {paymentDate ? paymentDate.slice(0, 7) : ''}</span>
            </label>
            <input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500 transition"
              required
            />
            <p className="text-xs text-slate-500 mt-1 font-normal">
              Income will be saved & reported in this entry date&apos;s month.
            </p>
          </div>
        </div>

        {/* Row 4: Receiving Account */}
        <div>
          <label className="block text-sm font-extrabold text-slate-200 mb-1.5 flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-emerald-400" /> Receiving Bank / Cash Account <span className="text-rose-400">*</span>
          </label>
          <select
            value={receivingAccountId}
            onChange={(e) => setReceivingAccountId(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500 transition"
            required
          >
            <option value="">-- Select Receiving Account --</option>
            <optgroup label="Bank Accounts">
              {accounts
                .filter((a) => a.type === 'BANK')
                .map((a) => (
                  <option key={a._id} value={a._id}>
                    {a.name} (PKR {a.currentBalance?.toLocaleString()})
                  </option>
                ))}
            </optgroup>
            <optgroup label="Cash Custodians">
              {accounts
                .filter((a) => a.type === 'CASH')
                .map((a) => (
                  <option key={a._id} value={a._id}>
                    {a.name} (PKR {a.currentBalance?.toLocaleString()})
                  </option>
                ))}
            </optgroup>
            {accounts.some((a) => a.type === 'SUSPENSE' || a.name?.toLowerCase().includes('suspense')) && (
              <optgroup label="Suspense Accounts">
                {accounts
                  .filter((a) => a.type === 'SUSPENSE' || a.name?.toLowerCase().includes('suspense'))
                  .map((a) => (
                    <option key={a._id} value={a._id}>
                      {a.name} (PKR {a.currentBalance?.toLocaleString()})
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
        </div>

        {/* Real-time Allocation Breakdown Preview */}
        {numericPaid > 0 && (
          <div className="bg-slate-950/70 border border-blue-500/20 rounded-lg p-3 text-xs">
            <span className="font-semibold text-blue-300 block mb-2 flex items-center gap-1">
              <ArrowRight className="w-3 h-3" /> Automatic Payment Allocation Breakdown:
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-slate-300">
              <div className="bg-slate-900 p-2 rounded border border-slate-800">
                <span className="text-slate-500 block text-[10px] uppercase">
                  Prior Receivables Cleared
                </span>
                <span className="font-mono font-bold text-slate-200">
                  {formatPKR(priorCleared)}
                </span>
              </div>
              <div className="bg-slate-900 p-2 rounded border border-slate-800">
                <span className="text-slate-500 block text-[10px] uppercase">
                  Current Month Rent ({rentMonth})
                </span>
                <span className="font-mono font-bold text-emerald-400">
                  {formatPKR(currentMonthCleared)}
                </span>
              </div>
              <div className="bg-slate-900 p-2 rounded border border-slate-800">
                <span className="text-slate-500 block text-[10px] uppercase">
                  Advance Rent Received
                </span>
                <span className="font-mono font-bold text-teal-300">
                  {formatPKR(advanceRent)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Transaction Detail / Narration */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <label className="text-sm font-extrabold text-slate-200 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-blue-400" />
              Transaction Detail / Narration <span className="text-rose-400">*</span>
            </label>
            <div className="flex items-center gap-2">
              <AiNarrationButton
                narration={narration}
                onEnhanced={(enhanced) => setNarration(enhanced)}
                context={{
                  type: 'RENT',
                  property: properties.find((p) => p._id === selectedPropertyId)?.plazaName,
                  unit: selectedUnit?.unitName,
                  tenant: selectedUnit?.tenantName,
                  amount: amountPaid,
                  rentMonth,
                  toAccount: accounts.find((a) => a._id === receivingAccountId)?.name,
                }}
              />
              <button
                type="button"
                onClick={() =>
                  setNarration(generateDefaultNarration(selectedPropertyId, selectedUnit, rentMonth, notes))
                }
                className="text-xs font-bold text-blue-400 hover:text-blue-300 flex items-center gap-1 transition px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                title="Auto-generate standard rent narration"
              >
                <Sparkles className="w-3.5 h-3.5" /> Auto-generate
              </button>
            </div>
          </div>
          <textarea
            rows="2"
            value={narration}
            onChange={(e) => setNarration(e.target.value)}
            placeholder="Type rent receipt narrative (e.g. Rent Received for 4-C Plaza - Unit 201 for Sep 2026 via Online Transfer)..."
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 font-semibold focus:outline-none focus:border-blue-500 transition resize-none"
            required
          />

          {/* Quick Narration Tags */}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mr-1">Quick Tags:</span>
            {RENT_QUICK_TAGS.map((tag, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setNarration((prev) => (prev ? `${prev} - ${tag}` : tag))}
                className="text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-300 px-2 py-0.5 rounded-md border border-slate-700 font-medium transition"
              >
                + {tag}
              </button>
            ))}
          </div>
        </div>

        {/* Optional Notes */}
        <div>
          <label className="block text-xs font-semibold uppercase text-slate-400 mb-1">
            Notes / Cheque No / Deposit Ref
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Cheque # 984521 Allied Bank deposited"
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500 transition"
          />
        </div>

        {/* Submit Button */}
        <div className="pt-3">
          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold text-sm rounded-lg shadow-lg hover:shadow-blue-900/20 transition flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {submitting ? (
              <DuroodLoader variant="inline" className="text-white" />
            ) : (
              <>
                <Receipt className="w-4 h-4" />
                <span>Record Rent Receipt</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};

export default RentCollectionModal;
