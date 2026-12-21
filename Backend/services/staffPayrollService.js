import xlsx from 'xlsx';
import {
  isFoundationExpenseContext,
  isHrSalaryTransaction,
  isNonExpenseTransaction,
  isSalaryHeadName,
  salaryChildHeadName,
} from './expenseClassificationService.js';
import { formatSalaryMonth, getSalaryPaymentPeriod } from './salaryReportingService.js';
import { isCountableAttendanceAbsence } from '../utils/attendanceRules.js';

/**
 * Converts numbers into Pakistani English Words for Salary Slips
 * e.g., 48276 -> "Rupees Forty Eight Thousand Two Hundred Seventy Six Only"
 */
export const numberToWords = (num) => {
  const amount = Math.floor(Math.abs(Number(num) || 0));
  if (amount === 0) return 'Rupees Zero Only';

  const a = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'
  ];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function inWords(n) {
    if (n < 20) return a[n];
    if (n < 100) return b[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + a[n % 10] : '');
    if (n < 1000) return a[Math.floor(n / 100)] + ' Hundred' + (n % 100 !== 0 ? ' ' + inWords(n % 100) : '');
    if (n < 100000) return inWords(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 !== 0 ? ' ' + inWords(n % 1000) : '');
    if (n < 10000000) return inWords(Math.floor(n / 100000)) + ' Lakh' + (n % 100000 !== 0 ? ' ' + inWords(n % 100000) : '');
    return inWords(Math.floor(n / 10000000)) + ' Crore' + (n % 10000000 !== 0 ? ' ' + inWords(n % 10000000) : '');
  }

  return `Rupees ${inWords(amount)} Only`;
};

export const getPayrollPendingPaymentAdjustment = ({
  pendingEntries,
  previousNetPayable,
  nextNetPayable,
  verifiedPaidAmount = 0,
}) => {
  const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const verified = round2(verifiedPaidAmount);
  const previousRemaining = round2(Math.max(0, previousNetPayable - verified));

  if (nextNetPayable < verified - 0.01) {
    throw new Error('Updated net salary cannot be less than the amount already paid.');
  }
  const nextRemaining = round2(Math.max(0, nextNetPayable - verified));

  const pendingTotal = round2(
    pendingEntries.reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0)
  );
  if (pendingEntries.length === 0 || Math.abs(pendingTotal - previousRemaining) > 0.01) {
    return pendingEntries.map((entry) => ({ entry, amount: round2(Number(entry.amount) || 0) }));
  }

  if (nextRemaining < pendingEntries.length * 0.01) {
    throw new Error('The updated salary is too low to retain the submitted pending payment entries.');
  }

  const amounts = pendingEntries.map((entry) => round2(Number(entry.amount) || 0));
  let difference = round2(nextRemaining - pendingTotal);
  if (difference > 0) {
    amounts[amounts.length - 1] = round2(amounts[amounts.length - 1] + difference);
  } else {
    for (let index = amounts.length - 1; index >= 0 && difference < 0; index -= 1) {
      const reduction = Math.min(amounts[index] - 0.01, Math.abs(difference));
      amounts[index] = round2(amounts[index] - reduction);
      difference = round2(difference + reduction);
    }
  }
  return pendingEntries.map((entry, index) => ({ entry, amount: amounts[index] }));
};

export const hasPayrollFinancialChanges = (payroll, record) => {
  const round2 = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
  return ['basicSalary', 'allowance', 'loanDeduction', 'lopDeduction', 'otherDeduction'].some(
    (field) => round2(payroll?.[field]) !== round2(record?.[field])
  );
};

/**
 * Central Payroll Calculation Service
 */
export const calculateMonthlyPayrollRecord = (employee, attRecords = [], monthStr = '2026-08', options = {}) => {
  const [y, m] = monthStr.split('-').map(Number);
  const calendarDays = new Date(y, m, 0).getDate();

  const basisOption = options.salaryCalculationBasis || 'FIXED_30_DAYS';
  let calculationBasisDays = 30;
  if (basisOption === 'CALENDAR_DAYS') calculationBasisDays = calendarDays;
  if (basisOption === 'WORKING_DAYS') calculationBasisDays = 26; // Standard 26 working days

  // Aggregate Attendance
  let presentDays = 0;
  let lateDays = 0;
  let totalLateMinutes = 0;
  let leaveDays = 0;
  let absentDays = 0;
  let halfDays = 0;

  attRecords.forEach((r) => {
    if (r.status === 'PRESENT') presentDays += 1;
    if (r.status === 'LATE') {
      presentDays += 1;
      lateDays += 1;
      totalLateMinutes += r.lateMinutes || 0;
    }
    if (r.status === 'HALF_DAY') {
      halfDays += 1;
      presentDays += 0.5;
    }
    if (r.status === 'LEAVE') leaveDays += 1;
    if (isCountableAttendanceAbsence(employee, r)) absentDays += 1;
  });

  const allowedLeaves = employee.allowedMonthlyLeaves ?? (options.defaultAllowedLeaves || 2);
  const excessLeaves = Math.max(0, leaveDays - allowedLeaves);
  const lopDays = excessLeaves + absentDays;
  const totalSalaryDays = Math.max(0, calculationBasisDays - lopDays);

  // Salary & Allowances
  const baseSalary = employee.basicSalary || 0;
  const fuel = employee.fuelAllowance || 0;
  const food = employee.foodAllowance || 0;
  const mobile = employee.mobileAllowance || 0;
  const transport = employee.transportAllowance || 0;
  const perf = employee.performanceAllowance || 0;
  const otherAllow = employee.otherAllowances || 0;

  const overtime = Number(options.overtimeAmount) || 0;
  const bonus = Number(options.bonusAmount) || 0;
  const leaveEncashment = Number(options.leaveEncashmentAmount) || 0;
  const otherReceipts = Number(options.otherReceiptsAmount) || 0;

  const totalAllowances = fuel + food + mobile + transport + perf + otherAllow;
  const grossSalary = baseSalary + totalAllowances + overtime + bonus + leaveEncashment + otherReceipts;

  // LOP Deduction
  const dailyRate = baseSalary / calculationBasisDays;
  const lopDeduction = Math.round(dailyRate * lopDays);

  // Deductions
  const loanDeduction = Number(options.loanDeduction) || 0;
  const otherDeduction = Number(options.otherDeduction) || 0;
  const whtDeduction = Number(options.whtDeduction) || 0;

  const totalDeductions = lopDeduction + loanDeduction + otherDeduction + whtDeduction;
  const netTakeHome = Math.max(0, grossSalary - totalDeductions);
  const amountInWords = numberToWords(netTakeHome);

  return {
    payrollMonth: monthStr,
    employeeId: employee._id,
    employeeCode: employee.employeeCode,
    employeeName: employee.name,
    designation: employee.designation,
    locationName: employee.department || employee.staffLocation || 'IT Office',
    department: employee.department || 'IT Office',

    // Attendance
    totalWorkingDays: calculationBasisDays,
    presentDays,
    lateDays,
    totalLateMinutes,
    leaveDays,
    allowedLeaves,
    lopDays,
    totalSalaryDays,

    // Earnings
    baseSalary,
    fuelAllowance: fuel,
    foodAllowance: food,
    mobileAllowance: mobile,
    transportAllowance: transport,
    performanceAllowance: perf,
    otherAllowances: otherAllow,
    overtimeAmount: overtime,
    bonusAmount: bonus,
    leaveEncashmentAmount: leaveEncashment,
    otherReceiptsAmount: otherReceipts,
    grossSalary,

    // Deductions
    lopDeduction,
    loanDeduction,
    remainingLoanBalance: Math.max(0, (employee.loanBalance || 0) - loanDeduction),
    otherDeduction,
    whtDeduction,
    totalDeductions,

    // Final
    netTakeHome,
    amountInWords,

    // Bank
    accountTitle: employee.accountTitle || employee.name,
    ibanNumber: employee.ibanNumber || '',
    bankName: employee.bankName || 'Cash / Bank',
    paymentMethod: employee.paymentMethod || 'BANK_TRANSFER',
  };
};

const MONTH_NAME_TO_NUMBER = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const HONORIFIC_WORDS = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'qari', 'hafiz', 'sb', 'sahib', 'sahab']);

const normalizeSalaryName = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[()]/g, ' ')
    .replace(/['’`.]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const stripHonorifics = (value) =>
  normalizeSalaryName(value)
    .split(' ')
    .filter((token) => token && !HONORIFIC_WORDS.has(token))
    .join(' ');

const compactNormalized = (value) => normalizeSalaryName(value).replace(/\s+/g, '');

const editDistance = (left, right) => {
  const row = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 1; i <= left.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const old = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        previous + (left[i - 1] === right[j - 1] ? 0 : 1)
      );
      previous = old;
    }
  }
  return row[right.length];
};

const categorySimilarity = (query, candidate) => {
  const q = normalizeSalaryName(query);
  const c = normalizeSalaryName(candidate);
  if (!q || !c) return 0;
  if (q === c || compactNormalized(q) === compactNormalized(c)) return 1;

  const qCore = stripHonorifics(q);
  const cCore = stripHonorifics(c);
  if (qCore && cCore && (qCore === cCore || qCore.replace(/\s+/g, '') === cCore.replace(/\s+/g, ''))) {
    return 0.98;
  }

  const maxLen = Math.max(compactNormalized(qCore || q).length, compactNormalized(cCore || c).length);
  if (maxLen < 4) return 0;
  const dist = editDistance(compactNormalized(qCore || q), compactNormalized(cCore || c));
  const sim = 1 - dist / maxLen;
  return sim >= 0.84 ? sim : 0;
};

/**
 * Infer salary period (YYYY-MM) from free-text salary voucher narrations such as
 * "November 2026", "m/o nov.26", "period 11/26", or "2026-11".
 */
export const inferSalaryMonthFromDetail = (detail = '') => {
  const text = String(detail || '');
  if (!text) return null;

  const isoMatch = text.match(/\b(20\d{2})-(0[1-9]|1[0-2])\b/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;

  const monthWordMatch = text.match(
    /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\b[\s.,/-]*(?:20(\d{2})|(\d{2}))\b/i
  );
  if (monthWordMatch) {
    const monNum = MONTH_NAME_TO_NUMBER[monthWordMatch[1].toLowerCase()];
    const yrTwo = monthWordMatch[2] || monthWordMatch[3];
    if (monNum && yrTwo) {
      return `20${yrTwo}-${String(monNum).padStart(2, '0')}`;
    }
  }

  const slashMatch = text.match(/(?:period|m\/o|for)\s+(?:the\s+month\s+of\s+)?(0?[1-9]|1[0-2])[/-](?:20)?(\d{2})\b/i);
  if (slashMatch) {
    return `20${slashMatch[2]}-${String(Number(slashMatch[1])).padStart(2, '0')}`;
  }

  return null;
};

const getEmployeeAliases = (employee, allEmployees = []) => {
  const pool = allEmployees.length > 0 ? allEmployees : [employee];
  const full = normalizeSalaryName(employee?.name);
  const core = stripHonorifics(employee?.name);
  const aliases = new Set([full, core].filter((item) => item && item.length >= 3));

  // Add distinctive non-honorific single/first/last tokens only when unique across all employees
  const empIdStr = String(employee?._id || '');
  const otherEmployeeTokens = new Set();
  for (const other of pool) {
    if (String(other?._id || '') === empIdStr) continue;
    const otherCore = stripHonorifics(other?.name);
    for (const token of otherCore.split(' ')) {
      if (token.length >= 4) otherEmployeeTokens.add(token);
    }
  }

  if (core) {
    for (const token of core.split(' ')) {
      if (token.length >= 5 && !otherEmployeeTokens.has(token)) {
        aliases.add(token);
      }
    }
  }

  return Array.from(aliases);
};

/**
 * Determine whether a salary expense Transaction or PendingEntry belongs to `employee`
 * without cross-matching similar names (e.g., two employees named Usman) or non-salary expenses.
 */
export const doesSalaryEntryMatchEmployee = (entry, employee, allEmployees = []) => {
  if (!entry || !employee) return false;
  const empIdStr = String(employee._id || '');
  const explicitEmpId =
    entry.tenantId?._id?.toString() ||
    entry.tenantId?.toString() ||
    entry.entryData?.employeeId?.toString() ||
    entry.entryData?.payrollSnapshot?.employeeId?.toString() ||
    null;

  if (explicitEmpId) {
    return explicitEmpId === empIdStr;
  }

  const category = entry.categoryId && typeof entry.categoryId === 'object' ? entry.categoryId : {};
  const categoryName = String(category.name || entry.categoryName || '').trim();
  const parentName = String(category.parentCategoryId?.name || '').trim();
  const detail = String(entry.detail || entry.entryData?.detail || '').trim();

  if (isFoundationExpenseContext(categoryName, parentName)) return false;

  const isSalaryEntry =
    entry.entryType === 'SALARY' ||
    String(entry.sourceModule || '').toUpperCase() === 'SALARY' ||
    /^salary$/i.test(String(entry.reportCategory || '').trim()) ||
    isHrSalaryTransaction(entry) ||
    /salaries\s+expense/i.test(String(entry.drAccountId?.name || ''));

  if (!isSalaryEntry) return false;

  const pool = allEmployees.length > 0 ? allEmployees : [employee];

  // 1. Sub-category match (e.g. "Sarfraz Khan" nested under "Salary")
  if (categoryName && !isSalaryHeadName(categoryName)) {
    const scored = pool
      .map((candidate) => ({
        id: String(candidate._id || ''),
        score: categorySimilarity(categoryName, candidate.name),
      }))
      .filter((item) => item.score >= 0.84)
      .sort((a, b) => b.score - a.score);

    if (scored.length > 0) {
      const top = scored[0];
      const tied = scored.length > 1 && top.score - scored[1].score < 0.05;
      return !tied && top.id === empIdStr;
    }
  }

  // 2. Narration match (check child-head extraction + employee aliases in detail)
  const extractedName = salaryChildHeadName(categoryName, detail);
  if (extractedName && !isSalaryHeadName(extractedName)) {
    const scored = pool
      .map((candidate) => ({
        id: String(candidate._id || ''),
        score: categorySimilarity(extractedName, candidate.name),
      }))
      .filter((item) => item.score >= 0.84)
      .sort((a, b) => b.score - a.score);

    if (scored.length > 0 && (scored.length === 1 || scored[0].score - scored[1].score >= 0.05)) {
      return scored[0].id === empIdStr;
    }
  }

  const normalizedDetail = normalizeSalaryName(detail);
  const compactDetail = compactNormalized(detail);
  if (!normalizedDetail) return false;

  const aliases = getEmployeeAliases(employee, pool);
  return aliases.some((alias) => {
    const compactAlias = alias.replace(/\s+/g, '');
    return (
      normalizedDetail.includes(alias) ||
      (compactAlias.length >= 6 && compactDetail.includes(compactAlias))
    );
  });
};

/**
 * Collect salary payouts from direct posted Transactions and live PendingEntry staging records
 * that belong to `employee` and are not already represented in Payroll.salaryInstallments.
 */
export const buildExternalEmployeeSalaryLedgerEntries = ({
  employee,
  allEmployees = [],
  payrollDocs = [],
  postedTransactions = [],
  pendingSalaryEntries = [],
}) => {
  const round2 = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
  const payrollById = new Map();
  const payrollByMonth = new Map();
  const recordedTxIds = new Set();
  const recordedVoucherNos = new Set();

  for (const p of payrollDocs || []) {
    if (!p) continue;
    payrollById.set(String(p._id), p);
    if (p.payrollMonth) payrollByMonth.set(String(p.payrollMonth), p);
    if (p.transactionId) recordedTxIds.add(String(p.transactionId));
    const installments = Array.isArray(p.salaryInstallments) ? p.salaryInstallments : [];
    for (const inst of installments) {
      if (inst?.transactionId) recordedTxIds.add(String(inst.transactionId));
      if (inst?.voucherNo) recordedVoucherNos.add(String(inst.voucherNo).trim().toUpperCase());
    }
    if (installments.length === 0 && p.voucherNo && (p.paymentStatus === 'PAID' || Number(p.totalInstallmentsPaid || 0) > 0)) {
      recordedVoucherNos.add(String(p.voucherNo).trim().toUpperCase());
    }
  }

  const entries = [];
  const seenPostedIds = new Set();
  const seenVoucherKeys = new Set();

  // 1. Direct posted salary transactions (Voucher Entry, AI Salary, Manual Vouchers)
  for (const tx of postedTransactions || []) {
    if (!tx) continue;
    if (/^(?:REVERSED|VOID)$/i.test(String(tx.status || '').trim())) continue;
    if (isNonExpenseTransaction(tx)) continue;

    const txIdStr = tx._id ? String(tx._id) : '';
    const voucherKey = tx.voucherNo ? String(tx.voucherNo).trim().toUpperCase() : '';
    if ((txIdStr && recordedTxIds.has(txIdStr)) || (voucherKey && recordedVoucherNos.has(voucherKey))) {
      continue;
    }

    const linkedPayroll = tx.sourceId ? payrollById.get(String(tx.sourceId)) : null;
    if (!linkedPayroll && !doesSalaryEntryMatchEmployee(tx, employee, allEmployees)) {
      continue;
    }

    if (txIdStr && seenPostedIds.has(txIdStr)) continue;
    if (voucherKey && seenVoucherKeys.has(voucherKey)) continue;
    if (txIdStr) seenPostedIds.add(txIdStr);
    if (voucherKey) seenVoucherKeys.add(voucherKey);

    const amount = round2(tx.amount);
    if (amount <= 0) continue;

    const paymentDate = tx.date || tx.createdAt || null;
    const salaryForMonth =
      linkedPayroll?.payrollMonth ||
      inferSalaryMonthFromDetail(tx.detail) ||
      (tx.rentMonth && /^\d{4}-\d{2}$/.test(tx.rentMonth) ? tx.rentMonth : null) ||
      getSalaryPaymentPeriod(null, paymentDate).paymentMonth;
    const paymentPeriod = getSalaryPaymentPeriod(salaryForMonth, paymentDate);
    const matchedPayroll = linkedPayroll || (salaryForMonth ? payrollByMonth.get(salaryForMonth) : null);

    entries.push({
      date: paymentDate,
      month: paymentPeriod.paymentMonth,
      salaryForMonth,
      paymentMonth: paymentPeriod.paymentMonth,
      type: 'SALARY_DISBURSAL',
      voucherNo: tx.voucherNo || 'PAID',
      detail: tx.detail || `Salary payment for ${formatSalaryMonth(salaryForMonth)}`,
      accruedAmount: 0,
      paidAmount: amount,
      status: tx.status === 'POSTED' ? 'PAID' : (tx.status || 'VERIFIED'),
      isPendingVerification: false,
      requiresPaymentDateCorrection: paymentPeriod.requiresPaymentDateCorrection,
      paymentDate,
      paymentAccount: tx.crAccountId?.name || 'Finance Account',
      paidFromAccount: tx.crAccountId?.name || 'Finance Account',
      payrollId: matchedPayroll?._id || null,
      transactionId: tx._id || null,
      paymentMethod: tx.paymentMethod || 'VOUCHER',
      paidBy: tx.checkedBy || tx.createdBy?.name || '',
    });
  }

  // 2. Live unverified pending salary entries (awaiting Khurshid's verification)
  for (const pending of pendingSalaryEntries || []) {
    if (!pending) continue;
    if (!['PENDING_VERIFICATION', 'EDITED'].includes(String(pending.status || '').trim())) continue;
    if (pending.entryType && !['SALARY', 'EXPENSE'].includes(pending.entryType)) continue;

    const linkedPayroll = pending.entryData?.payrollId
      ? payrollById.get(String(pending.entryData.payrollId))
      : null;
    if (!linkedPayroll && !doesSalaryEntryMatchEmployee(pending, employee, allEmployees)) {
      continue;
    }

    const amount = round2(pending.amount);
    if (amount <= 0) continue;

    const paymentDate = pending.date || pending.entryData?.paymentDate || pending.submittedAt || null;
    const salaryForMonth =
      linkedPayroll?.payrollMonth ||
      (pending.rentMonth && /^\d{4}-\d{2}$/.test(pending.rentMonth) ? pending.rentMonth : null) ||
      inferSalaryMonthFromDetail(pending.detail) ||
      getSalaryPaymentPeriod(null, paymentDate).paymentMonth;
    const paymentPeriod = getSalaryPaymentPeriod(salaryForMonth, paymentDate);
    const paidFromName =
      pending.crAccountId?.name ||
      pending.receivingAccountId?.name ||
      'Finance Account';

    entries.push({
      date: paymentDate,
      month: paymentPeriod.paymentMonth,
      salaryForMonth,
      paymentMonth: paymentPeriod.paymentMonth,
      type: 'SALARY_DISBURSAL',
      voucherNo: pending.voucherNo || `PENDING-${String(pending._id || '').slice(-6)}`,
      detail: pending.detail || `Salary payment (Pending Verification) for ${formatSalaryMonth(salaryForMonth)}`,
      accruedAmount: 0,
      paidAmount: amount,
      status: 'UNVERIFIED',
      pendingStatus: pending.status,
      isPendingVerification: true,
      requiresPaymentDateCorrection: paymentPeriod.requiresPaymentDateCorrection,
      paymentDate,
      paymentAccount: paidFromName,
      paidFromAccount: paidFromName,
      payrollId: linkedPayroll?._id || null,
      pendingEntryId: pending._id || null,
      paymentMethod: pending.entryData?.paymentMethod || 'PENDING',
      paidBy: pending.submittedByName || pending.submittedBy?.name || 'Data Entry',
    });
  }

  return entries;
};
