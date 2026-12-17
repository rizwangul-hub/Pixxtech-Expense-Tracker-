import React, { useState, useEffect, useRef } from 'react';
import {
  FileSpreadsheet,
  Printer,
  Download,
  Save,
  CheckCircle,
  Building2,
  Calendar,
  AlertCircle,
  RefreshCw,
  CreditCard,
  DollarSign,
  X,
  ShieldCheck,
  AlertTriangle,
  BookOpen,
  FileText,
  Maximize2,
  Minimize2,
  PanelLeftOpen,
  Upload,
  ImagePlus,
  Eye,
} from 'lucide-react';
import { payrollAPI, accountsAPI, uploadAPI } from '../services/api.js';
import { DuroodLoader } from '../components/DuroodLoader.jsx';

const formatPKR = (val) => {
  return new Intl.NumberFormat('en-PK', {
    maximumFractionDigits: 0,
  }).format(val || 0);
};

const getTodayDate = () => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
};

export const StaffPayrollSubTab = ({ onRefreshEmployees }) => {
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [payrollRows, setPayrollRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState({ type: '', text: '' });

  // Finance Integration State
  const [financeAccounts, setFinanceAccounts] = useState([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');

  // Full-screen mode for the Itemized Salary Sheet table
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [modalError, setModalError] = useState('');
  
  // Pay Single Modal
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payTargetRow, setPayTargetRow] = useState(null);
  const [payMethod, setPayMethod] = useState('BANK_TRANSFER');
  const [payNotes, setPayNotes] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getTodayDate);
  const [processingPay, setProcessingPay] = useState(false);

  // Evidence upload state (for the payout modal)
  const [evidenceFiles, setEvidenceFiles] = useState([]);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [evidencePreview, setEvidencePreview] = useState(null); // URL for lightbox preview
  const evidenceInputRef = useRef(null);

  // Reverse Modal
  const [reverseModalOpen, setReverseModalOpen] = useState(false);
  const [reverseTargetRow, setReverseTargetRow] = useState(null);
  const [reverseReason, setReverseReason] = useState('');
  const [processingReverse, setProcessingReverse] = useState(false);

  // Individual Employee Ledger Modal
  const [ledgerModalOpen, setLedgerModalOpen] = useState(false);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [selectedLedgerData, setSelectedLedgerData] = useState(null);

  const openEmployeeLedgerModal = async (employeeId) => {
    try {
      setLedgerLoading(true);
      setLedgerModalOpen(true);
      const res = await payrollAPI.getEmployeeLedger(employeeId);
      if (res?.success && res.data) {
        setSelectedLedgerData(res.data);
      }
    } catch (err) {
      console.error('Failed to load employee ledger:', err);
    } finally {
      setLedgerLoading(false);
    }
  };

  const fetchAccounts = async () => {
    try {
      const res = await accountsAPI.getAccounts({ limit: 100 });
      const accList = res?.data?.accounts || (Array.isArray(res?.data) ? res.data : []);
      if (Array.isArray(accList)) {
        const active = accList.filter((a) => a.isActive && !a.isClearing);
        setFinanceAccounts(active);
        if (active.length > 0) {
          setSelectedAccountId((prev) => prev || active[0]._id);
        }
      }
    } catch (err) {
      console.error('Failed to load finance accounts:', err);
    }
  };

  const fetchPayroll = async () => {
    try {
      setLoading(true);
      const res = await payrollAPI.getMonthlyPayroll({ month: selectedMonth });
      if (res?.success && res.data) {
        setPayrollRows(res.data.payroll || []);
        setSummary(res.data.summary || null);
        return res.data.payroll || [];
      }
      return [];
    } catch (err) {
      console.error('Failed to load payroll:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAccounts();
  }, []);

  useEffect(() => {
    fetchPayroll();
  }, [selectedMonth]);

  const handleAllowanceChange = (empId, val) => {
    const numAllow = isNaN(Number(val)) ? 0 : Number(val);
    setPayrollRows((prev) =>
      prev.map((r) => {
        if (r.employeeId === empId) {
          const newGross = (r.basicSalary || 0) + numAllow;
          const totDed = (Number(r.loanDeduction) || 0) + (Number(r.lopDeduction) || 0) + (Number(r.otherDeduction) || 0);
          const newNet = Math.max(0, newGross - totDed);
          const alreadyPaidOrPending = Number(r.totalPaidOrPending ?? (
            Number(r.totalInstallmentsPaid || 0) + Number(r.pendingPaidAmount || 0)
          ));
          return {
            ...r,
            allowance: val,
            grossSalary: newGross,
            totalDeduction: totDed,
            netPayable: newNet,
            remainingPayable: Math.max(0, newNet - alreadyPaidOrPending),
          };
        }
        return r;
      })
    );
  };

  const handleAllowanceReasonChange = (empId, val) => {
    setPayrollRows((prev) =>
      prev.map((r) => {
        if (r.employeeId === empId) {
          return {
            ...r,
            allowanceReason: val,
          };
        }
        return r;
      })
    );
  };

  const handleLoanDeductionChange = (empId, val) => {
    const numDed = isNaN(Number(val)) ? 0 : Number(val);
    setPayrollRows((prev) =>
      prev.map((r) => {
        if (r.employeeId === empId) {
          const newTotDed = numDed + (Number(r.lopDeduction) || 0) + (Number(r.otherDeduction) || 0);
          const newNet = Math.max(0, (r.grossSalary || 0) - newTotDed);
          const alreadyPaid = Number(r.totalPaidOrPending ?? (Number(r.totalInstallmentsPaid || 0) + Number(r.pendingPaidAmount || 0)));
          return {
            ...r,
            loanDeduction: val,
            totalDeduction: newTotDed,
            netPayable: newNet,
            remainingPayable: Math.max(0, newNet - alreadyPaid),
          };
        }
        return r;
      })
    );
  };

  const handleLopDeductionChange = (empId, val) => {
    const numDed = isNaN(Number(val)) ? 0 : Number(val);
    setPayrollRows((prev) =>
      prev.map((r) => {
        if (r.employeeId === empId) {
          const newTotDed = (Number(r.loanDeduction) || 0) + numDed + (Number(r.otherDeduction) || 0);
          const newNet = Math.max(0, (r.grossSalary || 0) - newTotDed);
          const alreadyPaid = Number(r.totalPaidOrPending ?? (Number(r.totalInstallmentsPaid || 0) + Number(r.pendingPaidAmount || 0)));
          return {
            ...r,
            lopDeduction: val,
            totalDeduction: newTotDed,
            netPayable: newNet,
            remainingPayable: Math.max(0, newNet - alreadyPaid),
          };
        }
        return r;
      })
    );
  };

  const handleSavePayroll = async () => {
    try {
      setSaving(true);
      setMsg({ type: '', text: '' });

      await payrollAPI.savePayroll({
        month: selectedMonth,
        payrollRecords: payrollRows,
      });

      setMsg({ type: 'success', text: `Monthly payroll for ${selectedMonth} saved and finalized successfully.` });
      fetchPayroll();
      setTimeout(() => setMsg({ type: '', text: '' }), 4000);
    } catch (err) {
      setMsg({ type: 'error', text: err.response?.data?.message || 'Failed to save payroll.' });
    } finally {
      setSaving(false);
    }
  };

  const [downloadingMonthlyPDF, setDownloadingMonthlyPDF] = useState(false);

  const handleDownloadExcel = () => {
    const url = payrollAPI.downloadSalarySheetExcelUrl(selectedMonth);
    window.open(url, '_blank');
  };

  const handleDownloadMonthlyPDF = async () => {
    try {
      setDownloadingMonthlyPDF(true);
      await payrollAPI.downloadMonthlySalarySheetPDF(selectedMonth);
    } catch (err) {
      console.error('Download Monthly PDF Error:', err);
      setMsg({
        type: 'error',
        text: err?.message || 'Failed to download Monthly Salary Sheet PDF.',
      });
    } finally {
      setDownloadingMonthlyPDF(false);
    }
  };

  const handlePrintMonthlyPDF = async () => {
    try {
      setDownloadingMonthlyPDF(true);
      await payrollAPI.printMonthlySalarySheetPDF(selectedMonth);
    } catch (err) {
      console.error('Print Monthly PDF Error:', err);
      setMsg({
        type: 'error',
        text: err?.message || 'Failed to print Monthly Salary Sheet PDF.',
      });
    } finally {
      setDownloadingMonthlyPDF(false);
    }
  };

  const handleDownloadSalarySlip = async (row) => {
    try {
      await payrollAPI.downloadSalarySlipPDF(row.employeeId, selectedMonth, row.name, {
        allowance: row.allowance,
        allowanceReason: row.allowanceReason,
        loanDeduction: row.loanDeduction,
        lopDeduction: row.lopDeduction,
        otherDeduction: row.otherDeduction,
      });
    } catch (err) {
      console.error('Download Salary Slip Error:', err);
      setMsg({
        type: 'error',
        text: err?.message || 'Failed to download Salary Slip PDF.',
      });
    }
  };

  const handlePrintSalarySlip = async (row) => {
    try {
      await payrollAPI.printSalarySlipPDF(row.employeeId, selectedMonth, {
        allowance: row.allowance,
        allowanceReason: row.allowanceReason,
        loanDeduction: row.loanDeduction,
        lopDeduction: row.lopDeduction,
        otherDeduction: row.otherDeduction,
      });
    } catch (err) {
      console.error('Print Salary Slip Error:', err);
      setMsg({
        type: 'error',
        text: err?.message || 'Failed to print Salary Slip PDF.',
      });
    }
  };

  // Finance Payout Handlers
  const openPayModal = async (row) => {
    if (!row.payrollId) {
      try {
        setSaving(true);
        setMsg({ type: '', text: '' });
        await payrollAPI.savePayroll({
          month: selectedMonth,
          payrollRecords: [row],
        });
        const refreshedRows = await fetchPayroll();
        const savedRow = refreshedRows.find((item) => item.employeeId === row.employeeId) || row;
        setMsg({
          type: 'success',
          text: `${row.name}'s payroll was saved automatically. You can now continue to the salary payout.`,
        });
        row = savedRow;
      } catch (err) {
        setMsg({
          type: 'error',
          text: err.response?.data?.message || err.message || 'Failed to save payroll before payout.',
        });
        return;
      } finally {
        setSaving(false);
      }
    }
    const alreadyPaidOrPending = Number(row.totalPaidOrPending ?? (Number(row.totalInstallmentsPaid || 0) + Number(row.pendingPaidAmount || 0)));
    const net = Number(row.netPayable || 0);
    const exactRemaining = Math.max(0, net - alreadyPaidOrPending);
    const updatedRow = {
      ...row,
      totalPaidOrPending: alreadyPaidOrPending,
      remainingPayable: exactRemaining,
    };
    setPayTargetRow(updatedRow);
    setPayNotes('');
    setModalError('');
    setPayAmount(String(exactRemaining));
    setPayDate(getTodayDate());
    setEvidenceFiles([]);
    setEvidencePreview(null);
    setPayModalOpen(true);
  };

  const handleConfirmPayout = async () => {
    if (!payTargetRow || !selectedAccountId) return;
    if (!payDate) {
      setModalError('Select the actual date the salary payment will be made.');
      return;
    }
    try {
      setProcessingPay(true);
      setMsg({ type: '', text: '' });
      setModalError('');

      // Step 1: Upload evidence files to Cloudinary (if any selected)
      let uploadedAttachments = [];
      if (evidenceFiles.length > 0) {
        setUploadingEvidence(true);
        try {
          const uploadRes = await uploadAPI.images(evidenceFiles);
          uploadedAttachments = uploadRes?.images || [];
        } catch (uploadErr) {
          setModalError('Failed to upload evidence files. Please try again or submit without evidence.');
          setUploadingEvidence(false);
          setProcessingPay(false);
          return;
        }
        setUploadingEvidence(false);
      }

      // Step 2: Submit the salary payout with evidence attachments
      const res = await payrollAPI.paySingleSalary({
        month: selectedMonth,
        payrollId: payTargetRow.payrollId,
        employeeId: payTargetRow.employeeId,
        paidFromAccountId: selectedAccountId,
        paymentMethod: payMethod,
        paymentNotes: payNotes,
        paymentAmount: Number(payAmount),
        paymentDate: payDate,
        amount: Number(payAmount),
        basicSalary: Number(payTargetRow.basicSalary) || 0,
        allowance: Number(payTargetRow.allowance) || 0,
        allowanceReason: payTargetRow.allowanceReason || '',
        grossSalary: Number(payTargetRow.grossSalary) || 0,
        loanDeduction: Number(payTargetRow.loanDeduction) || 0,
        lopDeduction: Number(payTargetRow.lopDeduction) || 0,
        otherDeduction: Number(payTargetRow.otherDeduction) || 0,
        totalDeduction: Number(payTargetRow.totalDeduction) || 0,
        netPayable: Number(payTargetRow.netPayable) || 0,
        attachments: uploadedAttachments,
      });

      if (res?.success) {
        setMsg({ type: 'success', text: res.message || 'Salary paid successfully!' });
        setPayModalOpen(false);
        setPayTargetRow(null);
        setEvidenceFiles([]);
        setEvidencePreview(null);
        fetchPayroll();
        fetchAccounts();
        onRefreshEmployees?.();
        setTimeout(() => setMsg({ type: '', text: '' }), 4000);
      }
    } catch (err) {
      const errText = err.response?.data?.message || err.message || 'Failed to disburse salary.';
      setModalError(errText);
      setMsg({ type: 'error', text: errText });
    } finally {
      setProcessingPay(false);
      setUploadingEvidence(false);
    }
  };

  const openReverseModal = (row) => {
    setReverseTargetRow(row);
    setReverseReason('');
    setReverseModalOpen(true);
  };

  const handleConfirmReverse = async () => {
    if (!reverseTargetRow) return;
    try {
      setProcessingReverse(true);
      setMsg({ type: '', text: '' });

      const res = await payrollAPI.reverseSalaryPayment({
        payrollId: reverseTargetRow.payrollId,
        employeeId: reverseTargetRow.employeeId,
        month: selectedMonth,
        reason: reverseReason,
      });

      if (res?.success) {
        const reversedEmployeeId = reverseTargetRow.employeeId;
        setMsg({ type: 'success', text: res.message || 'Salary payment reversed successfully.' });
        setReverseModalOpen(false);
        setReverseTargetRow(null);
        await Promise.all([fetchPayroll(), fetchAccounts()]);
        onRefreshEmployees?.();
        if (ledgerModalOpen && reversedEmployeeId) {
          await openEmployeeLedgerModal(reversedEmployeeId);
        }
        setTimeout(() => setMsg({ type: '', text: '' }), 4000);
      }
    } catch (err) {
      setMsg({ type: 'error', text: err.response?.data?.message || 'Failed to reverse salary payment.' });
    } finally {
      setProcessingReverse(false);
    }
  };

  // Dynamic Metrics
  const dynamicGrandGross = payrollRows.reduce((sum, r) => sum + (r.grossSalary || 0), 0);
  const dynamicGrandLoanDed = payrollRows.reduce((sum, r) => sum + (Number(r.loanDeduction) || 0), 0);
  const dynamicGrandNetPay = payrollRows.reduce((sum, r) => sum + (r.netPayable || 0), 0);

  // Sum actual installments paid (includes PARTIAL_PAYMENT — not just fully PAID employees)
  const totalPaidAmount = payrollRows.reduce((sum, r) => sum + (r.totalInstallmentsPaid || 0), 0);
  const totalPendingAmount = payrollRows.reduce((sum, r) => sum + (r.remainingPayable ?? Math.max(0, (r.netPayable || 0) - (r.totalInstallmentsPaid || 0))), 0);

  const currentDisbursingAccount = financeAccounts.find((a) => a._id === selectedAccountId);

  return (
    <div className="space-y-6">
      {isFullScreen && msg.text && (
        <div
          role="alert"
          className={`fixed top-4 right-4 z-[100] max-w-md px-4 py-3 rounded-xl border shadow-2xl text-xs font-bold ${
            msg.type === 'success'
              ? 'bg-emerald-950 border-emerald-700 text-emerald-200'
              : 'bg-rose-950 border-rose-700 text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2">
            {msg.type === 'success' ? <CheckCircle size={16} className="text-emerald-400 shrink-0" /> : <AlertCircle size={16} className="text-rose-400 shrink-0" />}
            <span>{msg.text}</span>
            <button
              type="button"
              onClick={() => setMsg({ type: '', text: '' })}
              className="ml-2 text-current/70 hover:text-current"
              aria-label="Dismiss notification"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}
      {/* Top Banner & Controls */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
              <FileSpreadsheet size={14} /> Automated Monthly Payroll & Finance Engine
            </div>
            <h2 className="text-xl font-black text-white tracking-tight mt-0.5">
              Monthly Salary Sheet & Finance Payout System
            </h2>
          </div>

          {/* Month Selector & Actions */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 bg-slate-950 px-3.5 py-2 rounded-xl border border-slate-800">
              <Calendar size={15} className="text-emerald-400" />
              <span className="text-xs text-slate-400 font-semibold">Payroll Month:</span>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-transparent text-white font-mono font-bold text-xs focus:outline-none"
              />
            </div>

            <button
              onClick={handleDownloadExcel}
              className="bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-800/60 px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
              title="Download Excel Salary Sheet matching official layout"
            >
              <Download size={14} /> Download Excel
            </button>

            <button
              onClick={handleDownloadMonthlyPDF}
              disabled={downloadingMonthlyPDF}
              className="bg-blue-950/80 hover:bg-blue-900 text-blue-300 border border-blue-800/60 px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm disabled:opacity-50"
              title="Download Official Monthly Salary Sheet & Finance Payout PDF"
            >
              {downloadingMonthlyPDF ? (
                <DuroodLoader variant="inline" />
              ) : (
                <>
                  <FileSpreadsheet size={14} /> Download PDF Sheet
                </>
              )}
            </button>

            <button
              onClick={async () => {
                try {
                  setDownloadingMonthlyPDF(true);
                  // Auto-save eligible deduction changes before downloading PDF
                  if (payrollRows && payrollRows.length > 0) {
                    try {
                      await payrollAPI.savePayroll({
                        month: selectedMonth,
                        payrollRecords: payrollRows,
                      });
                    } catch (saveErr) {
                      console.warn('Auto-save payroll before PDF download:', saveErr);
                    }
                  }
                  await payrollAPI.downloadPendingSalaryBossReportPDF(selectedMonth, {}, {
                    month: selectedMonth,
                    payrollRecords: payrollRows,
                  });
                  setMsg({ type: 'success', text: `Downloaded Boss Pending Salary Statement PDF for ${selectedMonth} with exact Net Payable amounts.` });
                  fetchPayroll();
                  setTimeout(() => setMsg({ type: '', text: '' }), 4000);
                } catch (err) {
                  setMsg({ type: 'error', text: err.message || 'Failed to download Boss Pending Salary PDF.' });
                } finally {
                  setDownloadingMonthlyPDF(false);
                }
              }}
              disabled={downloadingMonthlyPDF}
              className="bg-amber-950/80 hover:bg-amber-900 text-amber-300 border border-amber-800/60 px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm disabled:opacity-50"
              title="Download Executive Pending Salary Statement for Boss (Grouped by location, excludes paid)"
            >
              <CreditCard size={14} /> Boss Pending PDF
            </button>

            <button
              onClick={handlePrintMonthlyPDF}
              disabled={downloadingMonthlyPDF}
              className="bg-purple-950/80 hover:bg-purple-900 text-purple-300 border border-purple-800/60 px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm disabled:opacity-50"
              title="Print Monthly Salary Sheet PDF directly"
            >
              <Printer size={14} /> Print PDF
            </button>

            <button
              onClick={handleSavePayroll}
              disabled={saving}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs transition flex items-center gap-1.5 shadow-sm disabled:opacity-50"
            >
              {saving ? (
                <DuroodLoader variant="inline" className="text-white" />
              ) : (
                <>
                  <Save size={14} /> Finalize & Save Payroll
                </>
              )}
            </button>
          </div>
        </div>

        {msg.text && (
          <div
            className={`p-3 rounded-xl border text-xs font-bold ${
              msg.type === 'success'
                ? 'bg-emerald-950/80 border-emerald-800/60 text-emerald-300'
                : 'bg-rose-950/80 border-rose-800/60 text-rose-300'
            }`}
          >
            {msg.text}
          </div>
        )}

        {/* Finance Payout Accounts Selector Bar */}
        <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CreditCard size={18} className="text-blue-400" />
            <div>
              <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                Default Finance Bank / Cash Disbursing Account
              </div>
              <div className="text-xs text-slate-300 font-medium">
                Selected payouts will decrease this real Finance Account balance
              </div>
            </div>
          </div>

          <select
            value={selectedAccountId}
            onChange={(e) => setSelectedAccountId(e.target.value)}
            className="bg-slate-900 border border-slate-700 text-emerald-400 font-mono font-bold text-xs rounded-xl px-3.5 py-2 focus:outline-none focus:border-emerald-500"
          >
            {financeAccounts.length === 0 ? (
              <option value="">No Active Finance Accounts Found</option>
            ) : (
              financeAccounts.map((acc) => (
                <option key={acc._id} value={acc._id}>
                  {acc.name} ({acc.type}) — Bal: Rs. {formatPKR(acc.currentBalance)}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Dynamic Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800">
            <span className="text-slate-400 font-semibold">Total Net Liability</span>
            <div className="text-xl font-black text-white font-mono mt-0.5">Rs. {formatPKR(dynamicGrandNetPay)}</div>
          </div>
          <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800">
            <span className="text-slate-400 font-semibold">Paid From Finance</span>
            <div className="text-xl font-black text-emerald-400 font-mono mt-0.5">Rs. {formatPKR(totalPaidAmount)}</div>
          </div>
          <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800">
            <span className="text-slate-400 font-semibold">Pending Payouts</span>
            <div className="text-xl font-black text-amber-400 font-mono mt-0.5">Rs. {formatPKR(totalPendingAmount)}</div>
          </div>
          <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800">
            <span className="text-slate-400 font-semibold">Loan / Advance Deducted</span>
            <div className="text-xl font-black text-rose-400 font-mono mt-0.5">Rs. {formatPKR(dynamicGrandLoanDed)}</div>
          </div>
        </div>
      </div>

      {/* Interactive Payroll Matrix Table */}
      <div
        className={
          isFullScreen
            ? 'fixed inset-0 z-50 bg-slate-950 flex flex-col'
            : 'bg-slate-900 border border-slate-800 rounded-2xl shadow-sm'
        }
      >
        {/* Full-screen top bar */}
        {isFullScreen && (
          <div className="shrink-0 flex items-center justify-between bg-slate-900 border-b border-slate-700 px-5 py-3 shadow-md">
            <div className="flex items-center gap-3">
              <Building2 size={18} className="text-purple-400" />
              <div>
                <span className="text-sm font-black text-white">Itemized Employee Salary Sheet</span>
                <span className="ml-3 text-xs text-slate-400 font-mono">{selectedMonth}</span>
                <span className="ml-3 text-xs text-slate-500 font-semibold">{payrollRows.length} Records</span>
              </div>
            </div>
            <button
              onClick={() => setIsFullScreen(false)}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition shadow"
              title="Exit full screen and show sidebar"
            >
              <PanelLeftOpen size={15} />
              Show Sidebar
            </button>
          </div>
        )}

        {/* Section header (shown only in normal mode) */}
        {!isFullScreen && (
          <div className="flex items-center justify-between border-b border-slate-800 px-5 pt-5 pb-3">
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <Building2 size={16} className="text-purple-400" />
              Itemized Employee Salary Sheet ({selectedMonth})
            </h3>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-400 font-semibold">
                {payrollRows.length} Employee Records
              </span>
              <button
                onClick={() => setIsFullScreen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-purple-300 border border-slate-700 font-bold text-xs transition"
                title="Open in full screen (hides sidebar for easier scrolling)"
              >
                <Maximize2 size={13} />
                Full Screen
              </button>
            </div>
          </div>
        )}

        {/* Table wrapper — scrollable */}
        <div className={`border border-slate-800 bg-slate-950 ${isFullScreen ? 'flex-1 overflow-y-auto overflow-x-hidden mx-3 my-2 rounded-xl' : 'overflow-x-auto rounded-b-2xl mx-5 mb-5 mt-0 rounded-t-none'}`}>
          <table className={`w-full table-fixed text-left text-[10px] text-slate-300 ${isFullScreen ? 'min-w-0' : 'min-w-[1300px]'}`}>
            <colgroup>
              <col style={{ width: '2.5%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '7%' }} />
              <col style={{ width: '5.5%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '9.5%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '10%' }} />
            </colgroup>
            <thead className="sticky top-0 bg-slate-900 text-slate-400 uppercase font-extrabold text-[9px] tracking-wider border-b border-slate-800 z-10">
              <tr>
                <th className="py-2 px-1 text-center">Sr.</th>
                <th className="py-2 px-1.5">Employee Name</th>
                <th className="py-2 px-1">Location</th>
                <th className="py-2 px-1 text-right">Basic</th>
                <th className="py-2 px-1 text-right">Allowance</th>
                <th className="py-2 px-1">Reason</th>
                <th className="py-2 px-1 text-right">Gross</th>
                <th className="py-2 px-1 text-center">Attendance</th>
                <th className="py-2 px-1 text-right">Loan Bal</th>
                <th className="py-2 px-1 text-right">Loan Ded</th>
                <th className="py-2 px-1 text-right">LOP Ded</th>
                <th className="py-2 px-1 text-right">Net Payable</th>
                <th className="py-2 px-1.5">Bank &amp; IBAN</th>
                <th className="py-2 px-1 text-center">Status &amp; Action</th>
                <th className="py-2 px-1 text-center">Payslip</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-medium">
              {loading && payrollRows.length === 0 ? (
                <tr>
                  <td colSpan="15" className="py-8 text-center">
                    <DuroodLoader variant="section" className="py-2" />
                  </td>
                </tr>
              ) : payrollRows.length === 0 ? (
                <tr>
                  <td colSpan="15" className="py-8 text-center text-slate-500 font-semibold">
                    No active staff found.
                  </td>
                </tr>
              ) : (
                payrollRows.map((row, idx) => {
                  const isPaid = row.paymentStatus === 'PAID';
                  const totalInstPaid = Number(row.totalInstallmentsPaid || 0);
                  const pendingPaid = Number(row.pendingPaidAmount || 0);
                  const totalPaidOrPending = Number(row.totalPaidOrPending ?? (totalInstPaid + pendingPaid));
                  const remainingPay = Number(row.remainingPayable ?? Math.max(0, (row.netPayable || 0) - totalPaidOrPending));
                  const isPendingApproval = (row.paymentStatus === 'PENDING_VERIFICATION') || (row.hasPendingVerification && remainingPay <= 0.01);
                  const isPartial = (row.paymentStatus === 'PARTIAL_PAYMENT' || row.paymentStatus === 'PARTIAL_PENDING' || totalPaidOrPending > 0) && !isPaid && !isPendingApproval;

                  return (
                    <tr key={row.employeeId} className="hover:bg-slate-900/60 transition">
                      <td className="py-2 px-1 text-center font-mono font-bold text-slate-500 text-[10px]">{idx + 1}</td>
                      <td className="py-2 px-1.5 min-w-0">
                        <div className="font-bold text-white text-xs truncate" title={row.name}>{row.name}</div>
                        <div className="text-[9px] text-slate-400 truncate" title={row.designation}>{row.designation}</div>
                      </td>
                      <td className="py-2 px-1 font-bold text-purple-400 text-[10px] truncate" title={row.department}>{row.department}</td>
                      <td className="py-2 px-1 text-right font-mono text-slate-300 whitespace-nowrap text-[10px]">
                        {formatPKR(row.basicSalary)}
                      </td>
                      <td className="py-2 px-1">
                        <input
                          type="number"
                          placeholder="0"
                          disabled={isPaid || isPendingApproval}
                          value={row.allowance !== undefined ? row.allowance : 0}
                          onChange={(e) => handleAllowanceChange(row.employeeId, e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-1 py-0.5 text-emerald-400 font-mono font-bold text-right focus:outline-none focus:border-emerald-500 disabled:opacity-50 text-[10px]"
                        />
                      </td>
                      <td className="py-2 px-1">
                        <input
                          type="text"
                          placeholder="Reason"
                          disabled={isPaid || isPendingApproval}
                          value={row.allowanceReason || ''}
                          onChange={(e) => handleAllowanceReasonChange(row.employeeId, e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-1.5 py-0.5 text-slate-200 font-medium text-[10px] focus:outline-none focus:border-purple-500 disabled:opacity-50 truncate"
                          title={row.allowanceReason || ''}
                        />
                      </td>
                      <td className="py-2 px-1 text-right font-mono text-white font-bold text-[10px] whitespace-nowrap">
                        {formatPKR(row.grossSalary)}
                      </td>
                      <td className="py-2 px-1 text-center">
                        <div className="font-mono text-[10px] font-bold text-emerald-300 leading-tight">
                          {row.presentDays}d / {row.totalDays}d
                        </div>
                        {row.lopDays > 0 && (
                          <div className="text-[9px] text-rose-400 font-bold leading-tight mt-0.5">{row.lopDays} LOP</div>
                        )}
                        {row.lateDays > 0 && (
                          <div className="text-[8px] text-amber-400 leading-tight">({row.lateDays} Late)</div>
                        )}
                      </td>
                      <td className="py-2 px-1 text-right font-mono font-bold text-rose-400 text-[10px] whitespace-nowrap">
                        {row.loanBalance > 0 ? formatPKR(row.loanBalance) : '—'}
                      </td>
                      <td className="py-2 px-1">
                        <input
                          type="number"
                          placeholder="0"
                          disabled={isPaid || isPendingApproval}
                          value={row.loanDeduction !== undefined ? row.loanDeduction : 0}
                          onChange={(e) => handleLoanDeductionChange(row.employeeId, e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-1 py-0.5 text-rose-300 font-mono font-bold text-right focus:outline-none focus:border-rose-500 disabled:opacity-50 text-[10px]"
                          title="Loan deduction"
                        />
                      </td>
                      <td className="py-2 px-1">
                        <input
                          type="number"
                          placeholder="0"
                          min="0"
                          step="0.01"
                          disabled={isPaid || Number(row.totalInstallmentsPaid || 0) > 0}
                          value={row.lopDeduction !== undefined ? row.lopDeduction : 0}
                          onChange={(e) => handleLopDeductionChange(row.employeeId, e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-1 py-0.5 text-amber-300 font-mono font-bold text-right focus:outline-none focus:border-amber-500 disabled:opacity-50 text-[10px]"
                          title="Absent / Leave deduction. Can be corrected before any installment is paid."
                        />
                      </td>
                      <td className="py-2 px-1 text-right font-mono font-black text-xs whitespace-nowrap">
                        {isPaid ? (
                          <div>
                            <span className="text-slate-500 font-bold">0</span>
                            <div className="text-[8.5px] text-slate-500 font-normal line-through" title="Full Net Salary">
                              {formatPKR(row.netPayable)}
                            </div>
                          </div>
                        ) : isPartial ? (
                          <div>
                            <span className="text-amber-400 font-black">{formatPKR(remainingPay)}</span>
                            <div className="text-[8.5px] text-slate-400 font-normal flex items-center justify-end gap-1">
                              <span className="line-through text-slate-500" title="Full Net Salary">{formatPKR(row.netPayable)}</span>
                              <span className="text-emerald-400 font-bold text-[8px]">Left</span>
                            </div>
                          </div>
                        ) : isPendingApproval ? (
                          <div>
                            <span className="text-purple-400 font-black">{formatPKR(remainingPay)}</span>
                            {remainingPay < (row.netPayable || 0) && (
                              <div className="text-[8.5px] text-slate-500 font-normal line-through" title="Full Net Salary">
                                {formatPKR(row.netPayable)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-emerald-400">{formatPKR(row.netPayable)}</span>
                        )}
                      </td>
                      <td className="py-2 px-1.5 min-w-0">
                        <div className="font-bold text-slate-300 text-[10px] truncate" title={row.accountTitle || row.name}>
                          {row.accountTitle || row.name}
                        </div>
                        <div className="text-[9px] text-purple-400 font-mono truncate" title={`${row.bankName} • ${row.ibanNumber || 'Cash'}`}>
                          {row.bankName} • {row.ibanNumber ? row.ibanNumber.slice(-6) : 'Cash'}
                        </div>
                      </td>

                      {/* Finance Status & Action Cell */}
                      <td className="py-2 px-1 text-center">
                        {isPaid ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-950 border border-emerald-800 text-emerald-300 font-bold text-[9px]">
                              <ShieldCheck size={10} /> PAID
                            </span>
                            <div className="text-[9px] text-slate-400 font-mono truncate">
                              Vn: <span className="text-emerald-400 font-bold">{row.voucherNo}</span>
                            </div>
                            <div className="text-[9px] text-slate-400">
                              Paid: {row.paymentDate ? new Date(row.paymentDate).toLocaleDateString('en-PK') : 'See installments'}
                            </div>
                            <div className="text-[9px] text-slate-500 truncate">
                              {row.paidFromAccountName || ''}
                            </div>
                            <button
                              onClick={() => openReverseModal(row)}
                              className="text-[9px] text-rose-400 hover:text-rose-300 underline font-semibold transition"
                            >
                              Reverse
                            </button>
                          </div>
                        ) : isPendingApproval ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-950 border border-blue-700 text-blue-300 font-bold text-[9px] shadow-sm">
                              ⏳ PAID (Pending Approval)
                            </span>
                            <div className="text-[9px] text-blue-300 font-mono">
                              Submitted: {formatPKR(pendingPaid || row.netPayable)}
                            </div>
                            <div className="text-[8px] text-slate-400 font-medium">
                              Awaiting Admin OK
                            </div>
                          </div>
                        ) : isPartial ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-950 border border-amber-700 text-amber-300 font-bold text-[9px]">
                              ◑ PARTIAL {pendingPaid > 0 ? '(In Review)' : ''}
                            </span>
                            <div className="text-[9px] text-emerald-400 font-mono">
                              {totalInstPaid > 0 && <span>Paid: {formatPKR(totalInstPaid)} </span>}
                              {pendingPaid > 0 && <span className="text-blue-300 font-semibold">({totalInstPaid > 0 ? '+' : ''}Pending {formatPKR(pendingPaid)})</span>}
                            </div>
                            <div className="text-[9px] text-amber-400 font-mono font-bold">
                              Left: {formatPKR(remainingPay)}
                            </div>
                            {totalInstPaid > 0 && (
                              <button
                                onClick={() => openReverseModal(row)}
                                className="text-[9px] text-rose-400 hover:text-rose-300 underline font-semibold transition"
                              >
                                Reverse
                              </button>
                            )}
                            <div>
                              <button
                                onClick={() => openPayModal(row)}
                                className="bg-amber-600 hover:bg-amber-500 text-white font-bold px-2 py-0.5 rounded text-[10px] shadow transition inline-flex items-center gap-0.5"
                                title={`Pay remaining ${formatPKR(remainingPay)}`}
                              >
                                <DollarSign size={11} /> Pay Next ({formatPKR(remainingPay)})
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-400 font-bold text-[9px]">
                              UNPAID
                            </span>
                            <div>
                              <button
                                onClick={() => openPayModal(row)}
                                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-2 py-0.5 rounded text-[10px] shadow transition inline-flex items-center gap-0.5"
                              >
                                <DollarSign size={11} /> Pay
                              </button>
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-2 px-1 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => handleDownloadSalarySlip(row)}
                            className="px-1.5 py-0.5 rounded bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-800/60 transition inline-flex items-center gap-0.5 font-bold text-[9px]"
                            title="Download Official Salary Slip PDF"
                          >
                            <Download size={10} /> Slip
                          </button>
                          <button
                            onClick={() => handlePrintSalarySlip(row)}
                            className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-blue-400 hover:text-blue-300 border border-slate-700 transition inline-flex items-center gap-0.5 font-bold text-[9px]"
                            title="Print Official Salary Slip"
                          >
                            <Printer size={10} /> Print
                          </button>
                          <button
                            onClick={() => openEmployeeLedgerModal(row.employeeId)}
                            className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-purple-400 hover:text-purple-300 border border-slate-700 transition inline-flex items-center gap-0.5 font-bold text-[9px]"
                            title="View Employee Ledger"
                          >
                            <BookOpen size={10} /> Ledger
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CONFIRM PAYOUT MODAL */}
      {payModalOpen && payTargetRow && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full max-h-[calc(100vh-2rem)] overflow-y-auto p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <CreditCard className="text-emerald-400" size={20} />
                <h3 className="text-lg font-black text-white">Confirm Finance Salary Payout</h3>
              </div>
              <button
                onClick={() => setPayModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
              >
                <X size={18} />
              </button>
            </div>

            {modalError && (
              <div className="bg-rose-950/90 border border-rose-800 text-rose-200 px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertCircle size={16} className="text-rose-400 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            {/* Full Salary Breakdown */}
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400 font-semibold">Employee Name:</span>
                <span className="text-white font-bold text-sm">{payTargetRow.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400 font-semibold">Designation / Department:</span>
                <span className="text-purple-400 font-bold">{payTargetRow.designation} ({payTargetRow.department})</span>
              </div>
              <div className="flex justify-between border-t border-slate-800/80 pt-2">
                <span className="text-slate-400 font-semibold">Salary For Month:</span>
                <span className="text-slate-300 font-mono font-bold">{selectedMonth}</span>
              </div>
              {/* Salary breakdown */}
              <div className="border-t border-slate-800/80 pt-2 space-y-1">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-400 font-semibold">Gross Salary:</span>
                  <span className="text-slate-300 font-mono font-bold">{formatPKR(payTargetRow.grossSalary)}</span>
                </div>
                {Number(payTargetRow.loanDeduction) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-orange-400 font-semibold">Loan Deduction (this month):</span>
                    <span className="text-orange-400 font-mono font-bold">− {formatPKR(payTargetRow.loanDeduction)}</span>
                  </div>
                )}
                {Number(payTargetRow.lopDeduction) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-rose-400 font-semibold">Absent / LOP Deduction:</span>
                    <span className="text-rose-400 font-mono font-bold">− {formatPKR(payTargetRow.lopDeduction)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center border-t border-slate-700 pt-1 text-sm">
                  <span className="text-white font-bold">Net Payable:</span>
                  <span className="text-white font-mono font-black">{formatPKR(payTargetRow.netPayable)}</span>
                </div>
              </div>
              {/* Payment progress */}
              <div className="border-t border-slate-800/80 pt-2 space-y-1">
                {Number(payTargetRow.totalInstallmentsPaid) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-emerald-400 font-semibold">Already Paid (Verified):</span>
                    <span className="text-emerald-400 font-mono font-bold">{formatPKR(payTargetRow.totalInstallmentsPaid)}</span>
                  </div>
                )}
                {Number(payTargetRow.pendingPaidAmount) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-blue-400 font-semibold">Awaiting Verification:</span>
                    <span className="text-blue-300 font-mono font-bold">{formatPKR(payTargetRow.pendingPaidAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center text-sm">
                  <span className="text-amber-300 font-bold">Remaining to Pay:</span>
                  <span className="text-amber-300 font-mono font-black">
                    {formatPKR(payTargetRow.remainingPayable)}
                  </span>
                </div>
              </div>
              {/* Previous installment breakdown */}
              {payTargetRow.salaryInstallments?.length > 0 && (
                <div className="border-t border-slate-800/80 pt-2">
                  <p className="text-slate-500 font-semibold mb-1">Previous installments:</p>
                  {payTargetRow.salaryInstallments.map((item, i) => (
                    <div key={i} className="flex justify-between text-slate-500">
                      <span>
                        Installment {i + 1} ({item.paidFromAccountName || 'Bank'})
                        {item.paymentDate && ` · Paid ${new Date(item.paymentDate).toLocaleDateString()}`}
                        {item.disbursementMonth && item.disbursementMonth !== selectedMonth && (
                          <span className="ml-1 text-[10px] text-amber-400 font-medium">({item.disbursementMonth} Report)</span>
                        )}:
                      </span>
                      <span className="font-mono">{formatPKR(item.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="text-slate-300 font-bold flex items-center justify-between">
                <span>Entry Date (Actual Payment Date):</span>
                <span className="text-[11px] font-normal text-slate-400">
                  Financial Report Month: <strong className="text-cyan-300 font-mono">{payDate ? payDate.slice(0, 7) : 'Select date'}</strong>
                </span>
              </label>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="flex-1 bg-slate-950 border border-slate-700 text-cyan-300 font-mono font-bold rounded-xl px-3 py-2.5 focus:outline-none focus:border-cyan-500"
                />
                {payDate !== getTodayDate() && (
                  <button
                    type="button"
                    onClick={() => setPayDate(getTodayDate())}
                    className="px-3 py-2 text-[11px] font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition shrink-0"
                  >
                    Reset (today)
                  </button>
                )}
              </div>
              {payDate && payDate.slice(0, 7) !== selectedMonth && (
                <div className="p-2.5 rounded-lg bg-blue-950/40 border border-blue-800/60 text-blue-300 text-[11px] leading-relaxed">
                  {payDate.slice(0, 7) < selectedMonth ? (
                    <>Advance salary for <strong>{selectedMonth}</strong>. This payment will appear in the <strong>{payDate.slice(0, 7)}</strong> financial report.</>
                  ) : (
                    <>Paid in a different month — this transaction will appear in the <strong>{payDate.slice(0, 7)}</strong> payment-date month&apos;s financial report. Salary For remains <strong>{selectedMonth}</strong>.</>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="text-slate-300 font-bold">This Payment Amount:</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                max={payTargetRow.remainingPayable}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-emerald-300 font-mono font-bold rounded-xl px-3 py-2.5 focus:outline-none focus:border-emerald-500"
              />
              <p className="text-slate-500">
                Remaining balance is {formatPKR(payTargetRow.remainingPayable)}. You can pay in full or enter an installment amount.
              </p>
            </div>

            {/* Live payment preview */}
            {Number(payAmount) > 0 && (() => {
              const thisPayment = Number(payAmount) || 0;
              const prevPaid = Number(payTargetRow.totalPaidOrPending ?? (Number(payTargetRow.totalInstallmentsPaid || 0) + Number(payTargetRow.pendingPaidAmount || 0)));
              const netPayable = Number(payTargetRow.netPayable) || 0;
              const remainingToPay = Math.max(0, netPayable - prevPaid);
              const totalAfter = prevPaid + thisPayment;
              const remainingAfter = Math.max(0, remainingToPay - thisPayment);
              const isOver = thisPayment > remainingToPay + 0.01;
              const isFullySettled = (remainingAfter <= 0.01 && !isOver);

              return (
                <div className={`p-3 rounded-xl border text-xs font-mono space-y-1 ${isOver ? 'bg-rose-950/60 border-rose-800' : 'bg-slate-950 border-slate-800'}`}>
                  <p className="text-slate-400 font-bold mb-1">Payment Preview:</p>
                  {prevPaid > 0 && (
                    <div className="flex justify-between text-slate-400">
                      <span>Previously Paid / Pending:</span>
                      <span>{formatPKR(prevPaid)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-emerald-400">
                    <span>This payment:</span>
                    <span>+ {formatPKR(thisPayment)}</span>
                  </div>
                  <div className="flex justify-between text-white border-t border-slate-800 pt-1">
                    <span>Total paid after:</span>
                    <span className="font-black">{formatPKR(totalAfter)}</span>
                  </div>
                  <div className={`flex justify-between font-black ${isOver ? 'text-rose-400' : isFullySettled ? 'text-emerald-400' : 'text-amber-400'}`}>
                    <span>Remaining after:</span>
                    <span>{isFullySettled ? 'Rs. 0.00 (Fully Settled)' : formatPKR(remainingAfter)}</span>
                  </div>
                  {isOver && (
                    <p className="text-rose-400 font-bold mt-1">⚠ Exceeds remaining net salary of {formatPKR(remainingToPay)}</p>
                  )}
                  {isFullySettled && (
                    <p className="text-emerald-400 font-bold mt-1">✓ Full salary settled (Gross = Loan Deduction + Net Payout). No remaining balance.</p>
                  )}
                </div>
              );
            })()}

            {/* Disbursing Finance Account Selector */}
            <div className="space-y-1.5 text-xs">
              <label className="text-slate-300 font-bold flex items-center justify-between">
                <span>Disbursing Finance Account (Bank or Cash):</span>
              </label>
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-emerald-300 font-mono font-bold rounded-xl px-3 py-2.5 focus:outline-none focus:border-emerald-500"
              >
                {financeAccounts.map((acc) => (
                  <option key={acc._id} value={acc._id}>
                    {acc.name} ({acc.type}) — Current Bal: {formatPKR(acc.currentBalance)}
                  </option>
                ))}
              </select>
            </div>

            {/* Account Balance Impact Preview */}
            {currentDisbursingAccount && (
              <div className="bg-emerald-950/40 border border-emerald-900/60 p-3.5 rounded-xl space-y-1.5 text-xs font-mono">
                <div className="flex justify-between text-slate-300">
                  <span>Current Account Balance:</span>
                  <span className="font-bold text-white">{formatPKR(currentDisbursingAccount.currentBalance)}</span>
                </div>
                <div className="flex justify-between text-rose-400">
                  <span>Salary Outflow (-):</span>
                  <span className="font-bold">- {formatPKR(Number(payAmount) || 0)}</span>
                </div>
                <div className="flex justify-between text-emerald-400 font-black border-t border-emerald-900/80 pt-1.5 text-sm">
                  <span>Balance After Payout:</span>
                  <span>{formatPKR(currentDisbursingAccount.currentBalance - (Number(payAmount) || 0))}</span>
                </div>
              </div>
            )}

            {/* Payment Notes / Method */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-slate-400 font-bold block mb-1">Payment Method:</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 text-white font-semibold rounded-xl px-3 py-2 focus:outline-none"
                >
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CASH">Cash in Hand</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
              <div>
                <label className="text-slate-400 font-bold block mb-1">Payment Notes / Ref:</label>
                <input
                  type="text"
                  placeholder="e.g. Online transfer ref #12345"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 text-white font-medium rounded-xl px-3 py-2 focus:outline-none"
                />
              </div>
            </div>

            {/* ── Evidence Upload Section ─────────────────────────────── */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ImagePlus size={15} className="text-blue-400" />
                  <span className="text-slate-300 font-bold">Payment Evidence <span className="text-slate-500 font-normal">(Optional)</span></span>
                </div>
                <span className="text-slate-500 text-[10px]">{evidenceFiles.length}/3 files</span>
              </div>

              <p className="text-slate-500 text-[10px] leading-snug">
                Attach a bank transfer screenshot, payment receipt or cash voucher photo. Admin (Khurshid) will see this when verifying.
              </p>

              {/* File input button */}
              <input
                ref={evidenceInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                className="hidden"
                disabled={processingPay || evidenceFiles.length >= 3}
                onChange={(e) => {
                  const selected = Array.from(e.target.files || []);
                  setEvidenceFiles((prev) => [...prev, ...selected].slice(0, 3));
                  e.target.value = '';
                }}
              />

              <button
                type="button"
                disabled={processingPay || evidenceFiles.length >= 3}
                onClick={() => evidenceInputRef.current?.click()}
                className="flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-blue-700/60 bg-blue-950/30 hover:bg-blue-950/60 text-blue-300 font-semibold text-[11px] w-full justify-center transition disabled:opacity-40"
              >
                <Upload size={13} />
                {evidenceFiles.length === 0 ? 'Select Evidence Image(s)' : 'Add More Images'}
              </button>

              {/* Thumbnail previews */}
              {evidenceFiles.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {evidenceFiles.map((file, idx) => {
                    const previewUrl = URL.createObjectURL(file);
                    return (
                      <div key={`${file.name}-${idx}`} className="relative group">
                        <img
                          src={previewUrl}
                          alt={file.name}
                          className="w-16 h-16 object-cover rounded-lg border border-slate-700 cursor-pointer hover:border-blue-500 transition"
                          onClick={() => setEvidencePreview(previewUrl)}
                          title={`Click to preview: ${file.name}`}
                        />
                        {/* Remove button */}
                        <button
                          type="button"
                          onClick={() => setEvidenceFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute -top-1.5 -right-1.5 bg-rose-600 hover:bg-rose-500 rounded-full p-0.5 text-white opacity-0 group-hover:opacity-100 transition shadow-lg"
                          title="Remove this file"
                          disabled={processingPay}
                        >
                          <X size={10} />
                        </button>
                        {/* Preview eye button */}
                        <button
                          type="button"
                          onClick={() => setEvidencePreview(previewUrl)}
                          className="absolute bottom-0.5 right-0.5 bg-slate-900/80 rounded px-1 py-0.5 text-[8px] text-blue-300 opacity-0 group-hover:opacity-100 transition"
                          title="Preview"
                        >
                          <Eye size={9} />
                        </button>
                        <div className="text-[8px] text-slate-500 truncate mt-0.5 max-w-[64px]" title={file.name}>{file.name}</div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Upload progress indicator */}
              {uploadingEvidence && (
                <div>
                  <DuroodLoader variant="inline" />
                </div>
              )}
            </div>

            {/* Evidence Lightbox Preview */}
            {evidencePreview && (
              <div
                className="fixed inset-0 bg-black/90 z-[200] flex items-center justify-center p-4"
                onClick={() => setEvidencePreview(null)}
              >
                <div className="relative max-w-2xl w-full" onClick={(e) => e.stopPropagation()}>
                  <img
                    src={evidencePreview}
                    alt="Evidence Preview"
                    className="w-full max-h-[80vh] object-contain rounded-xl shadow-2xl border border-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => setEvidencePreview(null)}
                    className="absolute top-2 right-2 bg-slate-900/90 hover:bg-slate-800 text-white rounded-full p-1.5 shadow-lg"
                  >
                    <X size={16} />
                  </button>
                  <p className="text-center text-slate-400 text-xs mt-2">Click anywhere outside to close</p>
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-between border-t border-slate-800 pt-4">
              <div className="text-[10px] text-slate-500 font-medium">
                {evidenceFiles.length > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-950 border border-blue-800 text-blue-300 font-semibold">
                    <ImagePlus size={9} />
                    {evidenceFiles.length} evidence {evidenceFiles.length === 1 ? 'file' : 'files'} attached
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => { setPayModalOpen(false); setEvidenceFiles([]); setEvidencePreview(null); }}
                  disabled={processingPay}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPayout}
                  disabled={processingPay || !selectedAccountId}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-lg disabled:opacity-50"
                >
                  {uploadingEvidence || processingPay ? (
                    <DuroodLoader variant="inline" className="text-white" />
                  ) : (
                    <>
                      <CheckCircle size={15} />
                      Disburse & Record Payout
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REVERSE SALARY PAYMENT MODAL */}
      {reverseModalOpen && reverseTargetRow && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="text-rose-400" size={20} />
                <h3 className="text-lg font-black text-white">Reverse & Return Salary to Verification</h3>
              </div>
              <button
                onClick={() => setReverseModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              This will reverse all posted salary payments for{' '}
              <strong className="text-white">{reverseTargetRow.name}</strong> (Rs.{' '}
              {formatPKR(reverseTargetRow.totalInstallmentsPaid || reverseTargetRow.netPayable)}), restore the bank/cash and loan balances, and create pending item(s) for Khurshid to verify again. Salary month remains {selectedMonth}.
            </p>

            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-xs space-y-1 font-mono">
              <div className="text-slate-400">Linked Voucher: <span className="text-emerald-400 font-bold">{reverseTargetRow.voucherNo}</span></div>
              <div className="text-slate-400">Paid Account: <span className="text-white font-bold">{reverseTargetRow.paidFromAccountName}</span></div>
            </div>

            <div className="text-xs text-rose-300 bg-rose-950/60 p-3 rounded-xl border border-rose-900/60 space-y-1">
              <div>• Every linked salary transaction will be marked REVERSED. New queue entries will be created for approval; no new financial transaction is posted until verification.</div>
              {Number(reverseTargetRow.loanDeduction) > 0 && (
                <div className="text-amber-300 font-semibold">
                  • Rs. {formatPKR(reverseTargetRow.loanDeduction)} deducted for staff loan will be reversed and restored back to {reverseTargetRow.name}&apos;s loan balance.
                </div>
              )}
            </div>

            <div className="text-xs space-y-1">
              <label className="text-slate-400 font-bold">Reversal Reason (Optional):</label>
              <input
                type="text"
                placeholder="e.g. Correcting the payment/report month"
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 text-white font-medium rounded-xl px-3 py-2 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={() => setReverseModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReverse}
                disabled={processingReverse}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs disabled:opacity-50"
              >
                {processingReverse ? <DuroodLoader variant="inline" className="text-white" /> : 'Reverse & Return to Khurshid Queue'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INDIVIDUAL EMPLOYEE ACCOUNT LEDGER MODAL */}
      {ledgerModalOpen && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-purple-950 border border-purple-800 text-purple-300">
                  <BookOpen size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-white tracking-tight">
                    Individual Employee Account Ledger Statement
                  </h3>
                  {selectedLedgerData?.employee && (
                    <div className="text-xs text-purple-300 font-medium">
                      <strong className="text-white">{selectedLedgerData.employee.name}</strong> ({selectedLedgerData.employee.employeeCode || 'EMP-PIX'}) • {selectedLedgerData.employee.designation} | {selectedLedgerData.employee.department}
                    </div>
                  )}
                </div>
              </div>
              <button
                onClick={() => {
                  setLedgerModalOpen(false);
                  setSelectedLedgerData(null);
                }}
                className="text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-slate-800 transition"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {ledgerLoading ? (
                <DuroodLoader variant="section" className="py-12" />
              ) : selectedLedgerData ? (
                <>
                  {/* Summary Metric Cards */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-center">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Total Salary Accrued
                      </div>
                      <div className="text-lg font-black text-purple-400 font-mono mt-1">
                        Rs. {formatPKR(selectedLedgerData.summary?.totalAccrued)}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">Total payroll obligation</div>
                    </div>

                    <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-center">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Total Disbursed
                      </div>
                      <div className="text-lg font-black text-emerald-400 font-mono mt-1">
                        Rs. {formatPKR(selectedLedgerData.summary?.totalPaid)}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">Paid via Bank / Cash</div>
                    </div>

                    <div className={`p-4 rounded-xl border text-center ${
                      selectedLedgerData.summary?.pendingBalance > 0
                        ? 'bg-amber-950/40 border-amber-800/80'
                        : 'bg-emerald-950/40 border-emerald-800/80'
                    }`}>
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Salary Remaining
                      </div>
                      <div className={`text-lg font-black font-mono mt-1 ${
                        selectedLedgerData.summary?.pendingBalance > 0 ? 'text-amber-400' : 'text-emerald-400'
                      }`}>
                        Rs. {formatPKR(selectedLedgerData.summary?.pendingBalance)}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {selectedLedgerData.summary?.pendingBalance > 0 ? 'Outstanding Unpaid' : 'FULLY PAID ✓'}
                      </div>
                    </div>

                    {(selectedLedgerData.employee?.loanBalance ?? 0) > 0 && (
                      <div className="bg-orange-950/40 border border-orange-800/60 p-4 rounded-xl text-center">
                        <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                          Outstanding Loan
                        </div>
                        <div className="text-lg font-black text-orange-400 font-mono mt-1">
                          Rs. {formatPKR(selectedLedgerData.employee?.loanBalance)}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">Loan / Advance balance</div>
                      </div>
                    )}
                  </div>

                  {selectedLedgerData.summary?.paymentDatesRequiringCorrection > 0 && (
                    <div className="rounded-xl border border-amber-800/70 bg-amber-950/40 px-4 py-3 text-xs text-amber-200">
                      {selectedLedgerData.summary.paymentDatesRequiringCorrection} historical salary payment(s) have no verified payment date. Their dates are not inferred from the salary month; correct the payment date before relying on their monthly financial classification.
                    </div>
                  )}

                  {/* Ledger Table */}
                  <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-950">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-900 border-b border-slate-800 text-slate-400 uppercase font-bold text-[10px] tracking-wider">
                          <th className="py-2.5 px-3">Payment / Accrual Date</th>
                          <th className="py-2.5 px-3">Financial Month / Salary For</th>
                          <th className="py-2.5 px-3">Voucher No.</th>
                          <th className="py-2.5 px-3">Detail / Narration</th>
                          <th className="py-2.5 px-3 text-right">Accrued (+)</th>
                          <th className="py-2.5 px-3 text-right">Disbursed (-)</th>
                          <th className="py-2.5 px-3 text-right">Pending Balance</th>
                          <th className="py-2.5 px-3 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 font-medium">
                        {selectedLedgerData.ledger?.length === 0 ? (
                          <tr>
                            <td colSpan="8" className="py-6 text-center text-slate-500 font-semibold">
                              No ledger entries recorded for this employee.
                            </td>
                          </tr>
                        ) : (
                          selectedLedgerData.ledger?.map((entry, i) => {
                            const isAccrual = entry.type === 'SALARY_ACCRUAL';
                            return (
                              <tr key={i} className={`hover:bg-slate-900/40 transition ${isAccrual ? 'bg-slate-950' : 'bg-slate-900/20'}`}>
                                <td className="py-2.5 px-3 font-mono text-slate-300">
                                  {entry.date ? new Date(entry.date).toLocaleDateString('en-PK') : 'Date needed'}
                                </td>
                                <td className="py-2.5 px-3 font-bold text-purple-400 font-mono">
                                  <div>{isAccrual ? '—' : (entry.paymentMonth || 'Date needed')}</div>
                                  <div className="text-[9px] text-slate-500">
                                    Salary For: {entry.salaryForMonth || entry.month}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 font-mono font-bold text-blue-400">
                                  {entry.voucherNo}
                                </td>
                                <td className="py-2.5 px-3 text-white">
                                  <div className={isAccrual ? 'font-bold' : ''}>{entry.detail}</div>
                                  {!isAccrual && entry.paidFromAccount && entry.paidFromAccount !== '-' && (
                                    <div className="text-[10px] text-slate-400 font-mono">
                                      Paid Date: {entry.date ? new Date(entry.date).toLocaleDateString('en-PK') : 'Correction required'} • Account: {entry.paymentAccount || entry.paidFromAccount}
                                      {entry.paidBy ? ` • By: ${entry.paidBy}` : ''}
                                    </div>
                                  )}
                                  {isAccrual && entry.loanDeduction > 0 && (
                                    <div className="text-[10px] text-orange-400 font-mono">
                                      Gross: Rs. {formatPKR(entry.grossSalary)} − Loan Ded: Rs. {formatPKR(entry.loanDeduction)}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-purple-300">
                                  {entry.accruedAmount > 0 ? `Rs. ${formatPKR(entry.accruedAmount)}` : '—'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400">
                                  {entry.paidAmount > 0 ? `Rs. ${formatPKR(entry.paidAmount)}` : '—'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-black text-amber-300">
                                  Rs. {formatPKR(entry.runningPendingBalance)}
                                </td>
                                <td className="py-2.5 px-3 text-center">
                                  <span className={`px-2 py-0.5 rounded-full font-bold text-[9px] ${
                                    entry.requiresPaymentDateCorrection
                                      ? 'bg-amber-950 text-amber-300 border border-amber-800'
                                      : entry.status === 'PAID'
                                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                      : entry.status === 'PARTIAL'
                                      ? 'bg-amber-950 text-amber-300 border border-amber-700'
                                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                                  }`}>
                                    {entry.requiresPaymentDateCorrection
                                      ? 'DATE REQUIRED'
                                      : entry.status === 'PARTIAL' ? 'PARTIAL' : entry.status}
                                  </span>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </>

              ) : null}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-800 bg-slate-950 flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  setLedgerModalOpen(false);
                  setSelectedLedgerData(null);
                }}
                className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition"
              >
                Close Ledger
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StaffPayrollSubTab;
