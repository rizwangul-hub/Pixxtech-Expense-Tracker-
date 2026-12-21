import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import Employee from '../models/Employee.js';
import Attendance from '../models/Attendance.js';
import StaffLoan from '../models/StaffLoan.js';
import Payroll from '../models/Payroll.js';
import Account from '../models/Account.js';
import Category from '../models/Category.js';
import Transaction from '../models/Transaction.js';
import Voucher from '../models/Voucher.js';
import StaffAuditLog from '../models/StaffAuditLog.js';
import PendingEntry from '../models/PendingEntry.js';
import { apiSuccess, apiError } from '../utils/apiResponse.js';
import { launchPdfBrowser } from '../utils/puppeteerLauncher.js';
import { createTransaction, round2, suggestNextVoucherNumber, syncAccountBalances } from '../services/ledgerService.js';
import {
  formatSalaryMonth,
  groupSalaryPaymentsByAccount,
  getSalaryPaymentDetail,
  getSalaryPaymentPeriod,
  normalizeBusinessPaymentDate,
} from '../services/salaryReportingService.js';
import { ensureCanonicalSalaryHead } from '../services/expenseClassificationService.js';
import { isCountableAttendanceAbsence } from '../utils/attendanceRules.js';
import {
  buildExternalEmployeeSalaryLedgerEntries,
  getPayrollPendingPaymentAdjustment,
  hasPayrollFinancialChanges,
} from '../services/staffPayrollService.js';

/**
 * Helper to ensure canonical Salaries category head exists
 */
export const getOrCreateSalariesCategory = async () => {
  return ensureCanonicalSalaryHead();
};

export const getOrCreateEmployeeSalaryCategory = async (employeeName, salariesCategory = null) => {
  const parent = salariesCategory || await getOrCreateSalariesCategory();
  const normalizedName = String(employeeName || '').trim();
  if (!normalizedName) throw new Error('Employee name is required for the salary expense head.');

  const matches = await Category.find({
    type: 'EXPENSE',
    name: { $regex: `^${normalizedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
    expenseClassification: 'GENERAL_EXPENSE',
    propertyId: null,
    unitId: null,
  });

  let category = matches.find((item) => String(item.parentCategoryId || '') === String(parent._id)) || matches[0];

  if (!category) {
    category = await Category.create({
      name: normalizedName,
      type: 'EXPENSE',
      expenseClassification: 'GENERAL_EXPENSE',
      propertyId: null,
      unitId: null,
      parentCategoryId: parent._id,
      isMainHead: false,
      isRentalHead: false,
    });
  } else {
    category.name = normalizedName;
    category.parentCategoryId = parent._id;
    category.isMainHead = false;
    category.isRentalHead = false;
    await category.save();
    for (const extra of matches.filter((item) => String(item._id) !== String(category._id))) {
      await Transaction.updateMany({ categoryId: extra._id }, { categoryId: category._id });
      await PendingEntry.updateMany({ categoryId: extra._id }, { categoryId: category._id });
      await Category.findByIdAndDelete(extra._id);
    }
  }

  return category;
};

export const getOrCreateSalaryExpenseAccount = async () => {
  let account = await Account.findOne({ name: { $regex: /^Salaries Expense$/i } });
  if (!account) {
    account = await Account.create({
      name: 'Salaries Expense',
      accountName: 'Salaries Expense',
      type: 'CASH',
      accountType: 'CASH',
      cashHolder: 'Payroll Expense',
      openingBalance: 0,
      currentBalance: 0,
      isClearing: true,
      isActive: true,
      notes: 'Dedicated debit account for all employee salary payouts.',
    });
  }
  return account;
};

/**
 * Format number into Pakistani Rupees string
 */
const formatPKR = (val) => {
  const num = Number(val) || 0;
  return new Intl.NumberFormat('en-PK', {
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(num);
};

/**
 * Smart Puppeteer launcher — works on Vercel, cPanel, Linux, and Windows.
 */
const launchPuppeteer = async () => {
  return await launchPdfBrowser();
};


/**
 * @desc    Get / Calculate monthly payroll records for YYYY-MM
 * @route   GET /api/staff/payroll
 * @access  Private
 */
export const getMonthlyPayroll = async (req, res) => {
  try {
    const currentMonthStr = new Date().toISOString().slice(0, 7);
    const { month = currentMonthStr, department } = req.query;

    const [y, m] = month.split('-').map(Number);
    const totalDays = new Date(y, m, 0).getDate();
    const startDate = new Date(Date.UTC(y, m - 1, 1));
    const endDate = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));

    // Check if payroll already saved for this month
    const existingPayroll = await Payroll.find({ payrollMonth: month }).lean();
    const existingMap = new Map();
    existingPayroll.forEach((p) => existingMap.set(String(p.employeeId), p));

    // Fetch pending salary entries currently awaiting verification in review queue
    const pendingSalaryEntries = await PendingEntry.find({
      entryType: 'SALARY',
      rentMonth: month,
      status: { $in: ['PENDING_VERIFICATION', 'EDITED'] },
    }).lean();

    const pendingMap = new Map();
    pendingSalaryEntries.forEach((entry) => {
      const empIdStr = String(entry.tenantId || entry.entryData?.employeeId || entry.entryData?.payrollSnapshot?.employeeId || '');
      const pIdStr = String(entry.entryData?.payrollId || '');
      if (empIdStr) {
        if (!pendingMap.has(empIdStr)) pendingMap.set(empIdStr, []);
        pendingMap.get(empIdStr).push(entry);
      }
      if (pIdStr) {
        if (!pendingMap.has(pIdStr)) pendingMap.set(pIdStr, []);
        pendingMap.get(pIdStr).push(entry);
      }
    });

    // Fetch active employees eligible for salary
    const empQuery = {
      isActive: true,
      isExcludedFromSalary: { $ne: true },
    };
    if (department && department !== 'ALL') empQuery.department = department;
    const employees = await Employee.find(empQuery).sort({ department: 1, name: 1 }).lean();

    // Fetch attendance summary for month directly matching Attendance collection
    const attRecords = await Attendance.find({
      $or: [
        { dateStr: new RegExp(`^${month}`) },
        { date: { $gte: startDate, $lte: endDate } },
      ],
    }).lean();

    const empAttMap = new Map();
    attRecords.forEach((rec) => {
      const idStr = String(rec.employeeId?._id || rec.employeeId);
      if (!empAttMap.has(idStr)) empAttMap.set(idStr, []);
      empAttMap.get(idStr).push(rec);
    });

    let grandGrossSalary = 0;
    let grandLoanDeductions = 0;
    let grandNetPayable = 0;

    const payrollRows = employees.map((emp) => {
      const empIdStr = String(emp._id);
      const saved = existingMap.get(empIdStr);

      const basic = emp.basicSalary || 0;
      const legacyAllowances =
        (emp.fuelAllowance || 0) +
        (emp.foodAllowance || 0) +
        (emp.mobileAllowance || 0) +
        (emp.performanceAllowance || 0) +
        (emp.otherAllowances || 0);

      const allowance = saved && saved.allowance !== undefined
        ? saved.allowance
        : (emp.allowance || legacyAllowances);
      const allowanceReason = saved ? (saved.allowanceReason || '') : (emp.allowanceReason || '');

      const gross = basic + allowance;

      // Calculate attendance metrics from live Attendance records (identical to Monthly Aggregate Attendance Summary)
      const records = empAttMap.get(empIdStr) || [];
      let presentDays = 0;
      let lateDays = 0;
      let leaveDays = 0;
      let lopDays = 0;
      let halfDays = 0;

      records.forEach((r) => {
        if (r.status === 'PRESENT') presentDays += 1;
        if (r.status === 'LATE') {
          presentDays += 1;
          lateDays += 1;
        }
        if (r.status === 'LEAVE') leaveDays += 1;
        if (isCountableAttendanceAbsence(emp, r)) lopDays += 1;
        if (r.status === 'HALF_DAY') {
          halfDays += 1;
          presentDays += 0.5;
        }
      });

      // Always reflect actual attendance recorded in the backend
      const finalPresentDays = records.length > 0 ? presentDays : (saved && saved.presentDays !== undefined ? saved.presentDays : presentDays);
      const finalLateDays = records.length > 0 ? lateDays : (saved && saved.lateDays !== undefined ? saved.lateDays : lateDays);
      const finalLeaveDays = records.length > 0 ? leaveDays : (saved && saved.leaveDays !== undefined ? saved.leaveDays : leaveDays);
      const finalLopDays = records.length > 0 ? lopDays : (saved && saved.lopDays !== undefined ? saved.lopDays : lopDays);
      const allowedLeaves = Number(saved?.allowedLeaves ?? emp?.allowedMonthlyLeaves ?? emp?.allowedLeaves ?? 2) || 2;

      const loanDeduction = saved ? saved.loanDeduction : 0;
      const lopDeduction = saved ? saved.lopDeduction : 0;
      const otherDeduction = saved ? saved.otherDeduction : 0;

      const totalDeduction = loanDeduction + lopDeduction + otherDeduction;
      const netPayable = Math.max(0, gross - totalDeduction);

      grandGrossSalary += gross;
      grandLoanDeductions += loanDeduction;
      grandNetPayable += netPayable;

      const pIdStr = saved ? String(saved._id) : '';
      const rawPending = [
        ...(pendingMap.get(empIdStr) || []),
        ...(pIdStr ? (pendingMap.get(pIdStr) || []) : []),
      ];
      const uniquePending = Array.from(new Map(rawPending.map((e) => [String(e._id), e])).values());
      const pendingPaidAmount = round2(uniquePending.reduce((sum, item) => sum + (item.amount || 0), 0));
      const hasPendingVerification = uniquePending.length > 0;

      const verifiedPaidAmount = round2(saved?.totalInstallmentsPaid || 0);
      const totalPaidOrPending = round2(verifiedPaidAmount + pendingPaidAmount);
      const remainingPayable = round2(Math.max(0, netPayable - totalPaidOrPending));

      let paymentStatus = saved?.paymentStatus || (saved ? 'PENDING_PAYMENT' : 'DRAFT');
      if (verifiedPaidAmount >= netPayable - 0.01 && netPayable > 0) {
        paymentStatus = 'PAID';
      } else if (hasPendingVerification && remainingPayable <= 0.01) {
        paymentStatus = 'PENDING_VERIFICATION';
      } else if (totalPaidOrPending > 0) {
        paymentStatus = (hasPendingVerification && verifiedPaidAmount === 0) ? 'PARTIAL_PENDING' : 'PARTIAL_PAYMENT';
      } else if (saved) {
        paymentStatus = 'PENDING_PAYMENT';
      } else {
        paymentStatus = 'DRAFT';
      }

      return {
        payrollId: saved?._id || null,
        employeeId: emp._id,
        employeeCode: emp.employeeCode,
        name: emp.name,
        designation: emp.designation,
        department: emp.department,
        basicSalary: basic,
        allowance,
        allowanceReason,
        grossSalary: gross,
        totalDays,
        presentDays: finalPresentDays,
        lateDays: finalLateDays,
        leaveDays: finalLeaveDays,
        lopDays: finalLopDays,
        allowedLeaves,
        loanBalance: emp.loanBalance || 0,
        lopDeduction,
        loanDeduction,
        otherDeduction,
        totalDeduction,
        netPayable: netPayable,
        accountTitle: saved ? saved.accountTitle : emp.accountTitle || emp.name,
        ibanNumber: saved ? saved.ibanNumber : emp.ibanNumber || '',
        bankName: saved ? saved.bankName : emp.bankName || '',
        status: saved ? saved.status : 'DRAFT',
        paymentStatus,
        totalInstallmentsPaid: verifiedPaidAmount,
        pendingPaidAmount,
        totalPaidOrPending,
        remainingPayable,
        hasPendingVerification,
        pendingVoucherNos: uniquePending.map((e) => e.voucherNo).filter(Boolean),
        salaryInstallments: saved?.salaryInstallments || [],
        paidFromAccountId: saved?.paidFromAccountId || null,
        paidFromAccountName: saved?.paidFromAccountName || '',
        paymentDate: saved?.paymentDate || null,
        transactionId: saved?.transactionId || null,
        voucherId: saved?.voucherId || null,
        voucherNo: saved?.voucherNo || (uniquePending[0]?.voucherNo || ''),
        paymentMethod: saved?.paymentMethod || 'BANK_TRANSFER',
        paymentNotes: saved?.paymentNotes || '',
      };
    });

    const summary = {
      month,
      totalEmployees: payrollRows.length,
      grandGrossSalary,
      grandLoanDeductions,
      grandNetPayable,
    };

    return apiSuccess(res, { month, summary, payroll: payrollRows }, `Payroll summary for ${month}.`);
  } catch (error) {
    console.error('[Get Monthly Payroll Error]:', error);
    return apiError(res, 'Failed to fetch monthly payroll.', 500);
  }
};

/**
 * @desc    Save / Finalize monthly payroll records & record loan deductions
 * @route   POST /api/staff/payroll/save
 * @access  Private (Admin / Publisher)
 */
export const savePayroll = async (req, res) => {
  try {
    const { month, payrollRecords = [] } = req.body;

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '') || !Array.isArray(payrollRecords)) {
      return apiError(res, 'Valid month (YYYY-MM) and payrollRecords array are required.', 400);
    }

    const savedResults = [];

    for (const rec of payrollRecords) {
      const basic = Number(rec.basicSalary) || 0;
      const allowance = Number(rec.allowance) || 0;
      const gross = basic + allowance;

      const loanDed = Number(rec.loanDeduction) || 0;
      const lopDed = Number(rec.lopDeduction) || 0;
      const othDed = Number(rec.otherDeduction) || 0;
      const totDed = loanDed + lopDed + othDed;
      const netPayable = Math.max(0, gross - totDed);

      const existingDoc = await Payroll.findOne({ payrollMonth: month, employeeId: rec.employeeId });
      const isAlreadyPaid = existingDoc?.paymentStatus === 'PAID';
      const financialValuesChanged = existingDoc && hasPayrollFinancialChanges(existingDoc, {
        basicSalary: basic,
        allowance,
        loanDeduction: loanDed,
        lopDeduction: lopDed,
        otherDeduction: othDed,
      });
      const hasVerifiedPayments = isAlreadyPaid || Number(existingDoc?.totalInstallmentsPaid || 0) > 0;

      for (const [field, value] of Object.entries({
        basicSalary: rec.basicSalary,
        allowance: rec.allowance,
        loanDeduction: rec.loanDeduction,
        lopDeduction: rec.lopDeduction,
        otherDeduction: rec.otherDeduction,
      })) {
        if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
          return apiError(res, `${field} must be a non-negative number.`, 400);
        }
      }

      if (hasVerifiedPayments) {
        // Employees with verified payments (partial or full) are locked; preserve their existing record intact
        savedResults.push(existingDoc);
        continue;
      }

      let pendingPaymentAdjustments = [];
      if (existingDoc && Number(existingDoc.lopDeduction || 0) !== lopDed) {
        const pendingEntries = await PendingEntry.find({
          entryType: 'SALARY',
          status: { $in: ['PENDING_VERIFICATION', 'EDITED'] },
          rentMonth: month,
          $or: [
            { 'entryData.payrollId': existingDoc._id },
            { tenantId: rec.employeeId },
            { 'entryData.employeeId': rec.employeeId },
          ],
        });
        try {
          pendingPaymentAdjustments = getPayrollPendingPaymentAdjustment({
            pendingEntries,
            previousNetPayable: Number(existingDoc.netPayable || 0),
            nextNetPayable: netPayable,
            verifiedPaidAmount: Number(existingDoc.totalInstallmentsPaid || 0),
          });
        } catch (error) {
          return apiError(res, error.message, 400);
        }
      }

      // Fetch live attendance count if rec metrics are empty
      let pDays = Number(rec.presentDays) || 0;
      let lDays = Number(rec.lateDays) || 0;
      let lvDays = Number(rec.leaveDays) || 0;
      let lpDays = Number(rec.lopDays) || 0;

      if (pDays === 0) {
        const attRecs = await Attendance.find({
          employeeId: rec.employeeId,
          dateStr: new RegExp(`^${month}`),
        }).lean();

        attRecs.forEach((r) => {
          if (r.status === 'PRESENT') pDays += 1;
          if (r.status === 'LATE') {
            pDays += 1;
            lDays += 1;
          }
          if (r.status === 'LEAVE') lvDays += 1;
          if (isCountableAttendanceAbsence(rec, r)) lpDays += 1;
          if (r.status === 'HALF_DAY') pDays += 0.5;
        });
      }

      const updatePayload = {
        payrollMonth: month,
        employeeId: rec.employeeId,
        employeeName: rec.name,
        designation: rec.designation,
        department: rec.department,
        basicSalary: basic,
        allowance,
        allowanceReason: rec.allowanceReason || '',
        grossSalary: gross,
        totalDays: Number(rec.totalDays) || 30,
        presentDays: pDays,
        lateDays: lDays,
        leaveDays: lvDays,
        lopDays: lpDays,
        lopDeduction: lopDed,
        loanDeduction: loanDed,
        otherDeduction: othDed,
        totalDeduction: totDed,
        netPayable,
        accountTitle: rec.accountTitle || '',
        ibanNumber: rec.ibanNumber || '',
        bankName: rec.bankName || '',
      };

      if (!isAlreadyPaid) {
        updatePayload.status = 'FINALIZED';
        updatePayload.paymentStatus = 'PENDING_PAYMENT';
      }

      const pDoc = await Payroll.findOneAndUpdate(
        { payrollMonth: month, employeeId: rec.employeeId },
        updatePayload,
        { upsert: true, returnDocument: 'after', runValidators: true }
      );

      if (existingDoc && Number(existingDoc.lopDeduction || 0) !== lopDed) {
        for (const { entry, amount } of pendingPaymentAdjustments) {
          entry.amount = amount;
          entry.entryData = {
            ...(entry.entryData || {}),
            paymentAmount: amount,
            payrollSnapshot: {
              ...(entry.entryData?.payrollSnapshot || {}),
              employeeName: pDoc.employeeName,
              employeeId: pDoc.employeeId,
              basicSalary: pDoc.basicSalary,
              allowance: pDoc.allowance,
              grossSalary: pDoc.grossSalary,
              loanDeduction: pDoc.loanDeduction,
              lopDeduction: pDoc.lopDeduction,
              otherDeduction: pDoc.otherDeduction,
              totalDeduction: pDoc.totalDeduction,
              netPayable: pDoc.netPayable,
            },
          };
          entry.markModified('entryData');
          await entry.save();
        }

        await StaffAuditLog.create({
          userId: req.user?._id || null,
          userName: req.user?.name || 'Staff Payroll User',
          action: 'PAYROLL_LOP_DEDUCTION_UPDATED',
          recordId: String(pDoc._id),
          details: `Updated absent / leave deduction for ${pDoc.employeeName} in ${month}.`,
          oldValue: { lopDeduction: Number(existingDoc.lopDeduction || 0) },
          newValue: { lopDeduction: lopDed },
        });
      }

      // Manage employee loan deduction & StaffLoan ledger accurately
      const existingLoanRecord = await StaffLoan.findOne({
        employeeId: rec.employeeId,
        payrollMonth: month,
        type: 'REPAYMENT',
      });

      const emp = await Employee.findById(rec.employeeId);
      if (emp) {
        if (loanDed > (emp.loanBalance || 0) + 0.01 && !existingLoanRecord) {
          return apiError(
            res,
            `Loan deduction of Rs. ${formatPKR(loanDed)} cannot exceed ${emp.name}'s outstanding loan balance of Rs. ${formatPKR(emp.loanBalance || 0)}.`,
            400
          );
        }
        if (loanDed > 0) {
          if (existingLoanRecord) {
            // Adjust balance for difference in loan deduction
            const prevDeducted = existingLoanRecord.amount || 0;
            const diff = loanDed - prevDeducted;
            const newBal = Math.max(0, emp.loanBalance - diff);
            emp.loanBalance = newBal;
            await emp.save();

            existingLoanRecord.amount = loanDed;
            existingLoanRecord.previousBalance = emp.loanBalance + loanDed;
            existingLoanRecord.newBalance = emp.loanBalance;
            existingLoanRecord.description = `Salary Loan Deduction for ${month}`;
            await existingLoanRecord.save();
          } else {
            // New loan deduction
            const prevBal = emp.loanBalance || 0;
            const newBal = Math.max(0, prevBal - loanDed);
            emp.loanBalance = newBal;
            await emp.save();

            await StaffLoan.create({
              employeeId: emp._id,
              type: 'REPAYMENT',
              amount: loanDed,
              previousBalance: prevBal,
              newBalance: newBal,
              payrollMonth: month,
              description: `Salary Loan Deduction for ${month}`,
              createdBy: req.user?._id || null,
            });
          }
        } else if (existingLoanRecord) {
          // Loan deduction removed -> restore loan balance & remove repayment record
          const prevDeducted = existingLoanRecord.amount || 0;
          emp.loanBalance = (emp.loanBalance || 0) + prevDeducted;
          await emp.save();
          await StaffLoan.deleteOne({ _id: existingLoanRecord._id });
        }
      }

      savedResults.push(pDoc);
    }

    return apiSuccess(res, { month, count: savedResults.length }, `Payroll for ${month} saved successfully.`);
  } catch (error) {
    console.error('[Save Payroll Error]:', error);
    return apiError(res, 'Failed to save payroll.', 500);
  }
};

/**
 * @desc    Download Monthly Salary Sheet as Excel (.xlsx) file matching exact user format
 * @route   GET /api/staff/payroll/excel
 * @access  Private
 */
export const downloadSalarySheetExcel = async (req, res) => {
  try {
    const { month = '2026-08' } = req.query;

    const employees = await Employee.find({
      isActive: true,
      isExcludedFromSalary: { $ne: true },
    }).sort({ department: 1, name: 1 }).lean();
    const existingPayroll = await Payroll.find({ payrollMonth: month }).lean();
    const payrollMap = new Map();
    existingPayroll.forEach((p) => payrollMap.set(p.employeeId.toString(), p));

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Pixx Technologies HR System';
    workbook.created = new Date();

    // -------------------------------------------------------------
    // SHEET 1: OVERALL SALARY SHEET
    // -------------------------------------------------------------
    const ws1 = workbook.addWorksheet('Overall Salary Sheet', {
      views: [{ showGridLines: true }],
    });

    // Title Row 1: Company Name Banner
    ws1.mergeCells('A1:R1');
    const titleCell = ws1.getCell('A1');
    titleCell.value = 'PIXX TECHNOLOGIES PAKISTAN';
    titleCell.font = { name: 'Segoe UI', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws1.getRow(1).height = 36;

    // Subtitle Row 2: Month & Title
    ws1.mergeCells('A2:R2');
    const subCell = ws1.getCell('A2');
    subCell.value = `MONTHLY SALARY SHEET â€” ${month.toUpperCase()}`;
    subCell.font = { name: 'Segoe UI', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
    subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    subCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws1.getRow(2).height = 26;

    // Blank Row 3
    ws1.getRow(3).height = 12;

    // Header Row 4
    const headers = [
      'Sr.No',
      'Employee Name',
      'Designation',
      'Workplace / Dept',
      'Basic Salary (PKR)',
      'Allowances (PKR)',
      'Gross Salary (PKR)',
      'Loan / Advance Deduction (PKR)',
      'Net Payable Salary (PKR)',
      'Account Title',
      'IBAN Number',
      'Bank Name',
      'Salary For Month',
      'Paid Date(s)',
      'Payment Account(s)',
      'Paid Amount (PKR)',
      'Payment Status',
      'Voucher / Transaction Ref.',
    ];
    const headerRow = ws1.addRow(headers);
    headerRow.height = 28;

    headerRow.eachCell((cell) => {
      cell.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E1B4B' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF0F172A' } },
        bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
        left: { style: 'thin', color: { argb: 'FF334155' } },
        right: { style: 'thin', color: { argb: 'FF334155' } },
      };
    });

    let srNo = 1;
    let startRowIndex = 5;

    employees.forEach((emp, index) => {
      const saved = payrollMap.get(emp._id.toString());
      const basic = emp.basicSalary || 0;
      const fuel = emp.fuelAllowance || 0;
      const food = emp.foodAllowance || 0;
      const mobile = emp.mobileAllowance || 0;
      const perf = emp.performanceAllowance || 0;
      const other = emp.otherAllowances || 0;
      const gross = basic + fuel + food + mobile + perf + other;
      const loanDed = saved ? saved.loanDeduction : 0;
      const netPay = saved ? saved.netPayable : Math.max(0, gross - loanDed);
      const installments = Array.isArray(saved?.salaryInstallments) ? saved.salaryInstallments : [];
      const paidDates = installments
        .map((installment) => installment.paymentDate)
        .filter(Boolean)
        .map((date) => new Date(date).toISOString().slice(0, 10));
      if (paidDates.length === 0 && saved?.paymentDate) {
        paidDates.push(new Date(saved.paymentDate).toISOString().slice(0, 10));
      }
      const paymentAccounts = [...new Set(installments.map((installment) => installment.paidFromAccountName).filter(Boolean))];
      if (paymentAccounts.length === 0 && saved?.paidFromAccountName) paymentAccounts.push(saved.paidFromAccountName);
      const voucherReferences = [...new Set(installments.map((installment) => installment.voucherNo).filter(Boolean))];
      if (voucherReferences.length === 0 && saved?.voucherNo) voucherReferences.push(saved.voucherNo);
      const paidAmount = round2(saved?.totalInstallmentsPaid || 0);

      const row = ws1.addRow([
        srNo++,
        emp.name,
        emp.designation,
        emp.department,
        basic,
        fuel + food + mobile + perf + other,
        gross,
        loanDed,
        netPay,
        emp.accountTitle || emp.name,
        emp.ibanNumber || 'N/A',
        emp.bankName || 'Cash / Bank',
        month,
        paidDates.join(', ') || (paidAmount > 0 ? 'Payment date correction required' : '—'),
        paymentAccounts.join(', ') || '—',
        paidAmount,
        saved?.paymentStatus || 'PENDING_PAYMENT',
        voucherReferences.join(', ') || '—',
      ]);

      row.height = 22;
      const isEven = index % 2 === 0;
      const rowBgColor = isEven ? 'FFFFFFFF' : 'FFF8FAFC';

      row.eachCell((cell, colNumber) => {
        cell.font = { name: 'Segoe UI', size: 10 };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBgColor } };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };

        if (colNumber === 1) {
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        } else if ([5, 6, 7, 8, 9, 15].includes(colNumber)) {
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
          cell.numFmt = '#,##0';
          if (colNumber === 9) {
            cell.font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: 'FF047857' } };
          }
        } else {
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
        }
      });
    });

    const endRowIndex = startRowIndex + employees.length - 1;

    // Total Row
    const totalRow = ws1.addRow([
      '',
      'GRAND TOTAL',
      '',
      '',
      { formula: `SUM(E${startRowIndex}:E${endRowIndex})` },
      { formula: `SUM(F${startRowIndex}:F${endRowIndex})` },
      { formula: `SUM(G${startRowIndex}:G${endRowIndex})` },
      { formula: `SUM(H${startRowIndex}:H${endRowIndex})` },
      { formula: `SUM(I${startRowIndex}:I${endRowIndex})` },
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);

    totalRow.height = 26;
    totalRow.eachCell((cell, colNumber) => {
      cell.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF94A3B8' } },
        bottom: { style: 'double', color: { argb: 'FF0F172A' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };

      if ([5, 6, 7, 8, 9, 15].includes(colNumber)) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        cell.numFmt = '#,##0';
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    });

    ws1.mergeCells(`B${endRowIndex + 1}:D${endRowIndex + 1}`);

    // Precise Auto-Fit Column Widths
    ws1.columns = [
      { width: 8 },  // Sr.No
      { width: 26 }, // Employee Name
      { width: 24 }, // Designation
      { width: 22 }, // Workplace
      { width: 20 }, // Basic Salary
      { width: 18 }, // Allowances
      { width: 20 }, // Gross Salary
      { width: 26 }, // Loan Deduction
      { width: 24 }, // Net Payable
      { width: 26 }, // Account Title
      { width: 28 }, // IBAN Number
      { width: 24 }, // Bank Name
      { width: 20 }, // Salary For Month
      { width: 28 }, // Paid Date(s)
      { width: 28 }, // Payment Account(s)
      { width: 20 }, // Paid Amount
      { width: 22 }, // Payment Status
      { width: 32 }, // Voucher / Transaction Ref.
    ];

    // -------------------------------------------------------------
    // SHEET 2: BANK SALARY TRANSFER SHEET
    // -------------------------------------------------------------
    const ws2 = workbook.addWorksheet('Bank Transfer Sheet', {
      views: [{ showGridLines: true }],
    });

    ws2.mergeCells('A1:G1');
    const bTitle = ws2.getCell('A1');
    bTitle.value = 'PIXX TECHNOLOGIES PAKISTAN';
    bTitle.font = { name: 'Segoe UI', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
    bTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    bTitle.alignment = { horizontal: 'center', vertical: 'middle' };
    ws2.getRow(1).height = 36;

    ws2.mergeCells('A2:G2');
    const bSub = ws2.getCell('A2');
    bSub.value = `BANK SALARY TRANSFER SHEET â€” ${month.toUpperCase()}`;
    bSub.font = { name: 'Segoe UI', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
    bSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    bSub.alignment = { horizontal: 'center', vertical: 'middle' };
    ws2.getRow(2).height = 26;

    ws2.getRow(3).height = 12;

    const bHeaders = ['Sr.No', 'Employee Name', 'Designation', 'Net Salary (PKR)', 'Account Title', 'IBAN Number', 'Bank Name'];
    const bHeaderRow = ws2.addRow(bHeaders);
    bHeaderRow.height = 28;

    bHeaderRow.eachCell((cell) => {
      cell.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF065F46' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF064E3B' } },
        bottom: { style: 'medium', color: { argb: 'FF064E3B' } },
      };
    });

    let bSrNo = 1;
    let bStartRow = 5;

    employees.forEach((emp, index) => {
      const saved = payrollMap.get(emp._id.toString());
      const gross = (emp.basicSalary || 0) + (emp.fuelAllowance || 0) + (emp.foodAllowance || 0) + (emp.mobileAllowance || 0) + (emp.performanceAllowance || 0) + (emp.otherAllowances || 0);
      const loanDed = saved ? saved.loanDeduction : 0;
      const netPay = saved ? saved.netPayable : Math.max(0, gross - loanDed);

      const row = ws2.addRow([
        bSrNo++,
        emp.name,
        emp.designation,
        netPay,
        emp.accountTitle || emp.name,
        emp.ibanNumber || 'N/A',
        emp.bankName || 'Cash / Bank',
      ]);

      row.height = 22;
      const isEven = index % 2 === 0;
      row.eachCell((cell, colNumber) => {
        cell.font = { name: 'Segoe UI', size: 10 };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isEven ? 'FFFFFFFF' : 'FFF0FDF4' } };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };

        if (colNumber === 1) cell.alignment = { horizontal: 'center', vertical: 'middle' };
        else if (colNumber === 4) {
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
          cell.numFmt = '#,##0';
          cell.font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: 'FF047857' } };
        } else {
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
        }
      });
    });

    const bEndRow = bStartRow + employees.length - 1;

    const bTotalRow = ws2.addRow([
      '',
      'TOTAL BANK PAYOUT',
      '',
      { formula: `SUM(D${bStartRow}:D${bEndRow})` },
      '',
      '',
      '',
    ]);

    bTotalRow.height = 26;
    bTotalRow.eachCell((cell, colNumber) => {
      cell.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FF064E3B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF059669' } },
        bottom: { style: 'double', color: { argb: 'FF064E3B' } },
      };

      if (colNumber === 4) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        cell.numFmt = '#,##0';
      }
    });

    ws2.mergeCells(`B${bEndRow + 1}:C${bEndRow + 1}`);

    ws2.columns = [
      { width: 8 },  // Sr.No
      { width: 26 }, // Employee Name
      { width: 24 }, // Designation
      { width: 22 }, // Net Salary
      { width: 26 }, // Account Title
      { width: 28 }, // IBAN Number
      { width: 24 }, // Bank Name
    ];

    const buffer = await workbook.xlsx.writeBuffer();

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=Salary_Sheet_${month}.xlsx`);
    return res.status(200).send(buffer);
  } catch (error) {
    console.error('[Download Salary Sheet Excel Error]:', error);
    return apiError(res, 'Failed to generate Excel Salary Sheet.', 500);
  }
};

/**
 * Helper to encode assets (Logo & Signatures) to base64 data URIs
 */
const getAssetBase64 = (fileName) => {
  const possiblePaths = [
    path.join(process.cwd(), 'Frontend', 'src', 'assets', 'image', fileName),
    path.join(process.cwd(), '..', 'Frontend', 'src', 'assets', 'image', fileName),
    path.join(process.cwd(), 'src', 'assets', 'image', fileName),
    path.join(process.cwd(), 'assets', fileName),
  ];

  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      const fileData = fs.readFileSync(p);
      const ext = path.extname(p).replace('.', '');
      return `data:image/${ext === 'svg' ? 'svg+xml' : ext};base64,${fileData.toString('base64')}`;
    }
  }
  return '';
};

/**
 * @desc    Generate Printable PDF Salary Slip for an Employee matching official format
 * @route   GET /api/staff/payroll/slip/:employeeId/pdf
 * @access  Private
 */
export const generateSalarySlipPDF = async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { month = '2026-08' } = req.query;

    const employee = await Employee.findById(employeeId).lean();
    if (!employee) {
      return apiError(res, 'Employee not found.', 404);
    }

    const savedPayroll = await Payroll.findOne({ employeeId, payrollMonth: month }).lean();

    const [y, m] = month.split('-').map(Number);
    const startDate = new Date(Date.UTC(y, m - 1, 1));
    const endDate = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));

    // Query live attendance records for employee in target month
    const attRecords = await Attendance.find({
      employeeId,
      $or: [
        { dateStr: new RegExp(`^${month}`) },
        { date: { $gte: startDate, $lte: endDate } },
      ],
    }).lean();

    let livePresentDays = 0;
    let liveLateDays = 0;
    let liveLeaveDays = 0;
    let liveLopDays = 0;

    attRecords.forEach((r) => {
      if (r.status === 'PRESENT') livePresentDays += 1;
      if (r.status === 'LATE') {
        livePresentDays += 1;
        liveLateDays += 1;
      }
      if (r.status === 'LEAVE') liveLeaveDays += 1;
      if (isCountableAttendanceAbsence(employee, r)) liveLopDays += 1;
      if (r.status === 'HALF_DAY') livePresentDays += 0.5;
    });

    const basic = savedPayroll ? savedPayroll.basicSalary : (employee.basicSalary || 0);

    const reqAllowance = req.query.allowance !== undefined ? Number(req.query.allowance) : undefined;
    const reqAllowanceReason = req.query.allowanceReason;
    const reqLoanDed = req.query.loanDeduction !== undefined ? Number(req.query.loanDeduction) : undefined;
    const reqLopDed = req.query.lopDeduction !== undefined ? Number(req.query.lopDeduction) : undefined;
    const reqOthDed = req.query.otherDeduction !== undefined ? Number(req.query.otherDeduction) : undefined;

    const allowance = reqAllowance !== undefined && !isNaN(reqAllowance)
      ? reqAllowance
      : (savedPayroll && savedPayroll.allowance !== undefined
          ? savedPayroll.allowance
          : (employee.allowance || (
              (employee.fuelAllowance || 0) +
              (employee.foodAllowance || 0) +
              (employee.mobileAllowance || 0) +
              (employee.performanceAllowance || 0) +
              (employee.otherAllowances || 0)
            )));

    const allowanceReason = reqAllowanceReason !== undefined
      ? reqAllowanceReason
      : (savedPayroll ? (savedPayroll.allowanceReason || '') : (employee.allowanceReason || ''));

    const overtime = savedPayroll ? savedPayroll.overtimeAmount || 0 : 0;
    const bonus = savedPayroll ? savedPayroll.bonusAmount || 0 : 0;
    const leaveEncashment = savedPayroll ? savedPayroll.leaveEncashmentAmount || 0 : 0;
    const otherReceipts = savedPayroll ? savedPayroll.otherReceiptsAmount || 0 : 0;

    const gross = basic + allowance + overtime + bonus + leaveEncashment + otherReceipts;

    const loanDed = reqLoanDed !== undefined && !isNaN(reqLoanDed)
      ? reqLoanDed
      : (savedPayroll ? (savedPayroll.loanDeduction || 0) : 0);
    const lopDed = reqLopDed !== undefined && !isNaN(reqLopDed)
      ? reqLopDed
      : (savedPayroll ? (savedPayroll.lopDeduction || 0) : 0);
    const othDed = reqOthDed !== undefined && !isNaN(reqOthDed)
      ? reqOthDed
      : (savedPayroll ? (savedPayroll.otherDeduction || 0) : 0);
    const whtDed = savedPayroll ? (savedPayroll.whtDeduction || 0) : 0;

    const totDed = (Number(loanDed) || 0) + (Number(lopDed) || 0) + (Number(othDed) || 0) + (Number(whtDed) || 0);
    const netPayable = Math.max(0, gross - totDed);

    // Attendance metrics
    const presentDays = attRecords.length > 0 ? livePresentDays : (savedPayroll && savedPayroll.presentDays > 0 ? savedPayroll.presentDays : livePresentDays);
    const leaveDays = attRecords.length > 0 ? liveLeaveDays : (savedPayroll && savedPayroll.leaveDays > 0 ? savedPayroll.leaveDays : liveLeaveDays);
    const allowedLeaves = Number(savedPayroll?.allowedLeaves ?? employee?.allowedMonthlyLeaves ?? employee?.allowedLeaves ?? 2) || 2;
    const lopDays = attRecords.length > 0 ? liveLopDays : (savedPayroll && savedPayroll.lopDays > 0 ? savedPayroll.lopDays : liveLopDays);
    const totalSalaryDays = Math.max(0, 30 - lopDays);

    // Convert month to string e.g. "August 2026"
    const dateObj = new Date(y, m - 1, 1);
    const monthName = dateObj.toLocaleString('en-US', { month: 'long' });
    const formattedTitleDate = `${monthName} ${y}`;

    // Convert Net Payable to Words
    const { numberToWords } = await import('../services/staffPayrollService.js');
    const amountInWords = numberToWords(netPayable);
    const totalPaid = round2(savedPayroll?.totalInstallmentsPaid || 0);
    const remainingPayable = round2(Math.max(0, netPayable - totalPaid));
    const installmentRows = savedPayroll?.salaryInstallments || [];

    // Base64 Asset Images
    const logoBase64 = getAssetBase64('logo.png');
    const sarfrazSignBase64 = getAssetBase64('sarfrazsign.png');
    const khurshidSignBase64 = getAssetBase64('khurshidsign.png');

    const htmlContent = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>Salary Pay Slip - ${employee.name}</title>
      <style>
        @page { size: A4 portrait; margin: 10mm 12mm; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
          font-family: 'Segoe UI', Arial, sans-serif;
          color: #1e293b;
          background: #fff;
          font-size: 11px;
        }

        /* â”€â”€ HEADER â”€â”€ */
        .hdr {
          display: table;
          width: 100%;
          border-bottom: 2.5px solid #0f172a;
          padding-bottom: 8px;
          margin-bottom: 5px;
        }
        .hdr-logo { display: table-cell; width: 110px; vertical-align: middle; }
        .hdr-logo img { height: 36px; width: auto; object-fit: contain; display: block; }
        .hdr-info { display: table-cell; vertical-align: middle; text-align: right; }
        .hdr-title { font-size: 16px; font-weight: 900; color: #0f172a; line-height: 1.1; }
        .hdr-addr { font-size: 8px; color: #64748b; margin-top: 2px; }

        /* â”€â”€ GRADIENT BAR â”€â”€ */
        .grad { height: 3px; background: linear-gradient(90deg,#059669,#0284c7,#6366f1); border-radius:2px; margin: 5px 0; }

        /* â”€â”€ BANNER â”€â”€ */
        .banner {
          background: #0f172a; color: #fff;
          text-align: center; font-size: 11px; font-weight: 800;
          letter-spacing: 1.5px; padding: 6px 0; border-radius: 5px;
          margin-bottom: 8px; text-transform: uppercase;
        }

        /* â”€â”€ INFO GRID â”€â”€ */
        .info-tbl { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
        .info-tbl td { border: 1px solid #cbd5e1; padding: 5px 7px; font-size: 10.5px; }
        .lbl { background: #f1f5f9; font-weight: 700; color: #334155; width: 18%; white-space: nowrap; }
        .val { font-weight: 600; color: #0f172a; width: 32%; }

        /* â”€â”€ SECTION HEADER â”€â”€ */
        .sec-hdr {
          display: table; width: 100%;
          border-collapse: collapse; margin-bottom: 0;
        }
        .sec-earn { display: table-cell; width: 50%; background: #064e3b; color: #fff;
          font-size: 10px; font-weight: 800; text-transform: uppercase;
          letter-spacing: 0.8px; padding: 6px 8px;
          border: 1px solid #047857; }
        .sec-ded { display: table-cell; width: 50%; background: #7f1d1d; color: #fff;
          font-size: 10px; font-weight: 800; text-transform: uppercase;
          letter-spacing: 0.8px; padding: 6px 8px; text-align: right;
          border: 1px solid #991b1b; }

        /* â”€â”€ EARN / DEDUCT TABLES â”€â”€ */
        .ed-wrap { display: table; width: 100%; border-collapse: collapse; margin-bottom: 8px; }
        .earn-cell { display: table-cell; width: 50%; vertical-align: top; border: 1px solid #cbd5e1; border-right: none; }
        .ded-cell  { display: table-cell; width: 50%; vertical-align: top; border: 1px solid #cbd5e1; }
        .ed-row { display: table; width: 100%; border-collapse: collapse; }
        .ed-row-r { border-bottom: 1px solid #f1f5f9; }
        .ed-name { display: table-cell; padding: 5px 7px; font-size: 10.5px; color: #334155; }
        .ed-amt  { display: table-cell; padding: 5px 7px; font-size: 10.5px; text-align: right;
                   font-family: 'Courier New', monospace; font-weight: 700; }
        .total-row { background: #f8fafc; border-top: 1.5px solid #94a3b8; }
        .total-row .ed-name { font-weight: 800; font-size: 11px; color: #0f172a; }
        .total-row .ed-amt  { font-size: 11px; font-weight: 900; }
        .earn-col { color: #059669; }
        .ded-col  { color: #e11d48; }

        /* â”€â”€ ATTENDANCE BAR â”€â”€ */
        .att-tbl { width: 100%; border-collapse: collapse; background: #f8fafc;
                   border: 1px solid #e2e8f0; margin-bottom: 10px; }
        .att-tbl td { padding: 6px 8px; font-size: 10px; font-weight: 700;
                      border-right: 1px solid #e2e8f0; text-align: center; }
        .att-tbl td:last-child { border-right: none; }
        .att-val { display: block; font-family: 'Courier New', monospace;
                   font-size: 13px; font-weight: 900; margin-top: 1px; }

        /* â”€â”€ NET PAYOUT â”€â”€ */
        .payout {
          background: #f0fdf4; border: 2px solid #16a34a;
          border-radius: 8px; padding: 12px 16px;
          text-align: center; margin-bottom: 12px;
        }
        .payout-lbl { font-size: 9px; font-weight: 800; color: #166534;
                      text-transform: uppercase; letter-spacing: 1px; }
        .payout-amt { font-size: 28px; font-weight: 900; color: #15803d;
                      font-family: 'Courier New', monospace; margin: 4px 0; }
        .payout-words { font-size: 11px; font-weight: 700; color: #166534; font-style: italic; }

        /* â”€â”€ SIGNATURES â”€â”€ */
        .sign-tbl { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
        .sign-tbl td { width: 33.33%; text-align: center; padding: 0 10px; vertical-align: bottom; }
        .sign-tbl img { height: 36px; width: auto; object-fit: contain; margin-bottom: 3px; display: block; margin-left: auto; margin-right: auto; }
        .sign-line { border-top: 1.5px dashed #475569; padding-top: 4px; font-size: 9.5px; font-weight: 700; }
        .sign-line span { font-size: 8.5px; color: #94a3b8; font-weight: 400; }

        /* â”€â”€ FOOTER â”€â”€ */
        .slip-footer { font-size: 8px; color: #94a3b8; text-align: center;
                       border-top: 1px solid #e2e8f0; padding-top: 5px; }
      </style>
    </head>
    <body>

      <!-- HEADER -->
      <div class="hdr">
        <div class="hdr-logo">
          ${logoBase64
            ? `<img src="${logoBase64}" alt="Pixx Technologies" />`
            : `<span style="font-size:15px;font-weight:900;color:#059669;">PIXX</span>`}
        </div>
        <div class="hdr-info">
          <div class="hdr-title">PIXX TECHNOLOGIES PAKISTAN</div>
          <div class="hdr-addr">Basement Office 4C chanbeli Block Bahria Town Lahore</div>
        </div>
      </div>

      <!-- GRADIENT BAR -->
      <div class="grad"></div>

      <!-- BANNER -->
      <div class="banner">SALARY PAY SLIP &mdash; ${formattedTitleDate.toUpperCase()}</div>

      <!-- EMPLOYEE INFO GRID -->
      <table class="info-tbl">
        <tr>
          <td class="lbl">Employee Name</td>
          <td class="val" style="color:#0f172a;font-size:12px;font-weight:800;">${employee.name}</td>
          <td class="lbl">Employee Code</td>
          <td class="val" style="font-family:monospace;">${employee.employeeCode || 'EMP-PIX'}</td>
        </tr>
        <tr>
          <td class="lbl">Designation</td>
          <td class="val" style="color:#4f46e5;">${employee.designation}</td>
          <td class="lbl">Department</td>
          <td class="val" style="color:#059669;">${employee.department}</td>
        </tr>
        <tr>
          <td class="lbl">Pay Period</td>
          <td class="val" style="font-family:monospace;">${formattedTitleDate}</td>
          <td class="lbl">Payment Status</td>
          <td class="val" style="color:#15803d;font-weight:800;">${savedPayroll?.paymentStatus || 'FINALIZED'}</td>
        </tr>
        <tr>
          <td class="lbl">Bank Name</td>
          <td class="val">${savedPayroll?.bankName || employee.bankName || 'Cash / Bank'}</td>
          <td class="lbl">IBAN / Account</td>
          <td class="val" style="font-family:monospace;">${savedPayroll?.ibanNumber || employee.ibanNumber || 'N/A'}</td>
        </tr>
      </table>

      <!-- EARNINGS & DEDUCTIONS SECTION HEADERS -->
      <div class="sec-hdr">
        <div class="sec-earn">&#9654; Earnings Itemization</div>
        <div class="sec-ded">Deductions Itemization &#9664;</div>
      </div>

      <!-- EARNINGS & DEDUCTIONS BODY -->
      <div class="ed-wrap">
        <!-- LEFT: EARNINGS -->
        <div class="earn-cell">
          <div class="ed-row ed-row-r">
            <div class="ed-name">Basic Salary</div>
            <div class="ed-amt earn-col">PKR ${formatPKR(basic)}</div>
          </div>
          ${allowance > 0 ? `
          <div class="ed-row ed-row-r">
            <div class="ed-name">Allowance<br/><span style="font-size:9px;color:#64748b;">(${allowanceReason || 'General'})</span></div>
            <div class="ed-amt earn-col">+PKR ${formatPKR(allowance)}</div>
          </div>` : ''}
          ${overtime > 0 ? `
          <div class="ed-row ed-row-r">
            <div class="ed-name">Overtime (OT)</div>
            <div class="ed-amt earn-col">PKR ${formatPKR(overtime)}</div>
          </div>` : ''}
          ${bonus > 0 ? `
          <div class="ed-row ed-row-r">
            <div class="ed-name">Bonus</div>
            <div class="ed-amt earn-col">PKR ${formatPKR(bonus)}</div>
          </div>` : ''}
          ${otherReceipts > 0 ? `
          <div class="ed-row ed-row-r">
            <div class="ed-name">Other Receipts</div>
            <div class="ed-amt earn-col">PKR ${formatPKR(otherReceipts)}</div>
          </div>` : ''}
          <div class="ed-row total-row">
            <div class="ed-name">TOTAL GROSS SALARY</div>
            <div class="ed-amt" style="color:#0f172a;">PKR ${formatPKR(gross)}</div>
          </div>
        </div>

        <!-- RIGHT: DEDUCTIONS -->
        <div class="ded-cell">
          ${loanDed > 0 ? `
          <div class="ed-row ed-row-r">
            <div class="ed-name">Loan / Advance Deduction</div>
            <div class="ed-amt ded-col">-PKR ${formatPKR(loanDed)}</div>
          </div>` : ''}
          ${lopDed > 0 ? `
          <div class="ed-row ed-row-r">
            <div class="ed-name">Absent / Leave Cut (LOP)</div>
            <div class="ed-amt ded-col">-PKR ${formatPKR(lopDed)}</div>
          </div>` : ''}
          ${othDed > 0 ? `
          <div class="ed-row ed-row-r">
            <div class="ed-name">Other Deductions</div>
            <div class="ed-amt ded-col">-PKR ${formatPKR(othDed)}</div>
          </div>` : ''}
          ${whtDed > 0 ? `
          <div class="ed-row ed-row-r">
            <div class="ed-name">WHT Tax</div>
            <div class="ed-amt ded-col">-PKR ${formatPKR(whtDed)}</div>
          </div>` : ''}
          ${totDed === 0 ? `
          <div class="ed-row ed-row-r">
            <div class="ed-name">Nil (No Deductions)</div>
            <div class="ed-amt" style="color:#059669;font-weight:700;">PKR 0</div>
          </div>` : ''}
          <div class="ed-row total-row">
            <div class="ed-name" style="color:#9f1239;">TOTAL DEDUCTIONS</div>
            <div class="ed-amt ded-col">-PKR ${formatPKR(totDed)}</div>
          </div>
        </div>
      </div>

      <!-- ATTENDANCE BAR -->
      <table class="att-tbl">
        <tr>
          <td>
            <span style="color:#64748b;font-size:9px;">Attendance</span>
            <span class="att-val" style="color:#059669;">${presentDays} Days</span>
          </td>
          <td>
            <span style="color:#64748b;font-size:9px;">Leaves Taken</span>
            <span class="att-val" style="color:#334155;">${leaveDays} Days</span>
          </td>
          <td>
            <span style="color:#64748b;font-size:9px;">Allowed Leaves</span>
            <span class="att-val" style="color:#334155;">${allowedLeaves} Days</span>
          </td>
          <td>
            <span style="color:#64748b;font-size:9px;">LOP Days</span>
            <span class="att-val" style="color:#e11d48;">${lopDays} Days</span>
          </td>
          <td>
            <span style="color:#64748b;font-size:9px;">Salary Days</span>
            <span class="att-val" style="color:#4f46e5;">${totalSalaryDays} Days</span>
          </td>
        </tr>
      </table>

      <!-- NET PAYOUT BOX -->
      <div class="payout">
        <div class="payout-lbl">NET PAYABLE SALARY</div>
        <div class="payout-amt">PKR ${formatPKR(netPayable)}</div>
        <div class="payout-words">&ldquo;${amountInWords}&rdquo;</div>
      </div>
      <table class="info-tbl" style="margin-top:8px;">
        <tr>
          <td class="lbl">Verified / Paid</td>
          <td class="val" style="color:#15803d;font-weight:800;">PKR ${formatPKR(totalPaid)}</td>
          <td class="lbl">Remaining Balance</td>
          <td class="val" style="color:${remainingPayable > 0 ? '#b45309' : '#15803d'};font-weight:800;">PKR ${formatPKR(remainingPayable)}</td>
        </tr>
      </table>
      ${installmentRows.length > 0 ? `
      <div style="margin-top:10px;font-size:10px;font-weight:800;color:#334155;">VERIFIED PAYMENT INSTALLMENTS</div>
      <table class="info-tbl" style="margin-top:3px;">
        <tr>
          <td class="lbl">Date</td><td class="lbl">Voucher</td><td class="lbl">Account</td><td class="lbl">Amount</td>
        </tr>
        ${installmentRows.map((item) => `
        <tr>
          <td class="val">${item.paymentDate ? new Date(item.paymentDate).toLocaleDateString('en-GB') : '—'}</td>
          <td class="val" style="font-family:monospace;">${item.voucherNo || '—'}</td>
          <td class="val">${item.paidFromAccountName || '—'}</td>
          <td class="val" style="font-weight:800;">PKR ${formatPKR(item.amount)}</td>
        </tr>`).join('')}
      </table>` : ''}

      <!-- SIGNATURES -->
      <table class="sign-tbl">
        <tr>
          <td>
            ${sarfrazSignBase64 ? `<img src="${sarfrazSignBase64}" alt="Sarfraz Sign" />` : '<div style="height:36px;"></div>'}
            <div class="sign-line">Sarfraz Khan (Accountant - Data Entry)<br/><span>Prepared &amp; Checked By</span></div>
          </td>
          <td>
            ${khurshidSignBase64 ? `<img src="${khurshidSignBase64}" alt="Khurshid Sign" />` : '<div style="height:36px;"></div>'}
            <div class="sign-line">Khurshid Anwar (Assistant Manager)<br/><span>Approved &amp; Verified</span></div>
          </td>
          <td>
            <div style="height:36px;"></div>
            <div class="sign-line">${employee.name}<br/><span>Employee Acknowledgement</span></div>
          </td>
        </tr>
      </table>

      <!-- FOOTER -->
      <div class="slip-footer">
        Official Computer-Generated Salary Pay Slip &mdash; Pixx Technologies Pakistan &mdash; Generated: ${new Date().toLocaleDateString('en-PK')} &mdash; Confidential Record
      </div>

    </body>
    </html>
    `;

    // Try Puppeteer PDF rendering
    let browser;
    try {
      browser = await launchPuppeteer();
      const page = await browser.newPage();
      await page.setContent(htmlContent, { waitUntil: 'domcontentloaded' });

      const pdfBuffer = await page.pdf({
        format: 'A4',
        margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
        printBackground: true,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename=Salary_Slip_${employee.name.replace(/\s+/g, '_')}_${month}.pdf`);
      return res.status(200).send(pdfBuffer);
    } catch (pdfErr) {
      console.error('[Puppeteer Error] Salary Slip PDF failed:', pdfErr.message);
      return res.status(500).json({
        success: false,
        message: `PDF generation failed: ${pdfErr.message}`,
      });
    } finally {
      if (browser) {
        await browser.close().catch((err) => console.error('[Puppeteer Cleanup Error]:', err.message));
      }
    }
  } catch (error) {
    console.error('[Generate Salary Slip PDF Error]:', error);
    return apiError(res, 'Failed to generate Salary Slip PDF.', 500);
  }
};

/**
 * @desc    Pay single employee salary from existing Finance Bank/Cash Account
 * @route   POST /api/staff/payroll/pay-single
 * @access  Private
 */
export const paySingleSalary = async (req, res) => {
  try {
    const {
      month,
      employeeId,
      payrollId,
      paidFromAccountId,
      paymentMethod = 'BANK_TRANSFER',
      paymentNotes = '',
      paymentDate = new Date(),
      paymentAmount,
      amount,
      basicSalary,
      allowance,
      allowanceReason,
      grossSalary,
      loanDeduction,
      lopDeduction,
      otherDeduction,
      totalDeduction,
      netPayable,
      attachments = [],
    } = req.body;

    if (!month || (!employeeId && !payrollId) || !paidFromAccountId) {
      return apiError(res, 'Month (YYYY-MM), employeeId/payrollId, and paidFromAccountId are required.', 400);
    }

    let pDoc = null;
    if (payrollId) {
      pDoc = await Payroll.findById(payrollId);
    } else {
      pDoc = await Payroll.findOne({ payrollMonth: month, employeeId });
    }

    if (!pDoc) {
      return apiError(res, 'Payroll record not found. Please calculate and save payroll first.', 404);
    }

    // Sync any updated salary / deduction metrics passed from client
    if (loanDeduction !== undefined) pDoc.loanDeduction = Number(loanDeduction) || 0;
    if (lopDeduction !== undefined) pDoc.lopDeduction = Number(lopDeduction) || 0;
    if (otherDeduction !== undefined) pDoc.otherDeduction = Number(otherDeduction) || 0;
    if (grossSalary !== undefined) pDoc.grossSalary = Number(grossSalary) || pDoc.grossSalary;
    if (totalDeduction !== undefined) pDoc.totalDeduction = Number(totalDeduction) || pDoc.totalDeduction;
    if (netPayable !== undefined) pDoc.netPayable = Number(netPayable) || pDoc.netPayable;
    if (basicSalary !== undefined) pDoc.basicSalary = Number(basicSalary) || pDoc.basicSalary;
    if (allowance !== undefined) pDoc.allowance = Number(allowance) || pDoc.allowance;
    if (allowanceReason !== undefined) pDoc.allowanceReason = allowanceReason;

    const totalPaid = round2(pDoc.totalInstallmentsPaid || 0);
    const remainingAmount = round2(Math.max(0, pDoc.netPayable - totalPaid));

    if (pDoc.paymentStatus === 'PAID' || remainingAmount <= 0) {
      return apiError(res, `Salary for ${pDoc.employeeName} for ${month} is already fully PAID (Voucher: ${pDoc.voucherNo || 'N/A'}).`, 400);
    }

    const rawAmount = paymentAmount !== undefined && paymentAmount !== '' ? paymentAmount : amount;
    const requestedAmount = rawAmount === undefined || rawAmount === '' ? remainingAmount : round2(Number(rawAmount));
    if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
      return apiError(res, 'Payment amount must be greater than zero.', 400);
    }
    if (requestedAmount > remainingAmount + 0.01) {
      return apiError(
        res,
        `Payment amount of Rs. ${formatPKR(requestedAmount)} cannot exceed the remaining salary of Rs. ${formatPKR(remainingAmount)}.`,
        400
      );
    }

    const netAmount = Math.min(requestedAmount, remainingAmount);

    const account = await Account.findById(paidFromAccountId);
    if (!account) {
      return apiError(res, 'Selected Finance Bank/Cash Account not found.', 404);
    }
    if (!account.isActive) {
      return apiError(res, `Account "${account.name}" is inactive.`, 400);
    }

    const salariesCategory = await getOrCreateSalariesCategory();
    const salaryCategory = await getOrCreateEmployeeSalaryCategory(pDoc.employeeName, salariesCategory);
    const clearingAccount = await getOrCreateSalaryExpenseAccount();

    // The payout belongs to the selected salary month but posts on its actual payment date.
    const pDate = paymentDate ? normalizeBusinessPaymentDate(paymentDate) : null;
    if (!pDate || Number.isNaN(pDate.getTime())) {
      return apiError(res, 'A valid actual salary payment date is required.', 400);
    }
    const { paymentMonth: pDateMonth } = getSalaryPaymentPeriod(month, pDate);
    const detailNarration = getSalaryPaymentDetail({
      employeeName: pDoc.employeeName,
      designation: pDoc.designation,
      salaryMonth: month,
      paymentDate: pDate,
      notes: paymentNotes,
    });

    // Only approvers may post directly. All operational payout submissions are
    // staged for verification so the bank is never debited before approval.
    const canPostDirectly = ['ADMIN', 'ADMIN_PUBLISHER', 'VERIFIER', 'VERIFICATION_MANAGER'].includes(req.user?.role);
    if (!canPostDirectly) {
      const pendingEntries = await PendingEntry.find({
        entryType: 'SALARY',
        status: { $in: ['PENDING_VERIFICATION', 'EDITED'] },
        $or: [
          { 'entryData.payrollId': pDoc._id },
          { tenantId: pDoc.employeeId, rentMonth: month },
          { 'entryData.employeeId': pDoc.employeeId, rentMonth: month },
        ],
      });

      const pendingSum = round2(pendingEntries.reduce((sum, item) => sum + (item.amount || 0), 0));
      const unsubmittedRemaining = round2(Math.max(0, remainingAmount - pendingSum));

      if (unsubmittedRemaining <= 0) {
        return apiError(
          res,
          `Full salary payout for ${pDoc.employeeName} (Rs. ${formatPKR(pendingSum)}) has already been submitted and is awaiting verification by Khurshid Anwar.`,
          400
        );
      }

      if (netAmount > unsubmittedRemaining + 0.01) {
        return apiError(
          res,
          `Requested amount of Rs. ${formatPKR(netAmount)} exceeds the remaining unsubmitted salary of Rs. ${formatPKR(unsubmittedRemaining)} (Rs. ${formatPKR(pendingSum)} is currently awaiting verification).`,
          400
        );
      }

      const voucherNo = await suggestNextVoucherNumber(pDate);

      // Normalize & validate evidence attachments (must have url + publicId)
      const validAttachments = Array.isArray(attachments)
        ? attachments.filter((a) => a && typeof a.url === 'string' && a.url && typeof a.publicId === 'string' && a.publicId)
        : [];

      const pending = await PendingEntry.create({
        entryType: 'SALARY',
        amount: netAmount,
        date: pDate,
        voucherNo,
        rentMonth: month,
        crAccountId: account._id,
        drAccountId: clearingAccount._id,
        categoryId: salaryCategory._id,
        receivingAccountId: account._id,
        detail: detailNarration.trim(),
        tenantId: pDoc.employeeId,
        attachments: validAttachments,
        entryData: {
          payrollId: pDoc._id,
          employeeId: pDoc.employeeId,
          month,
          disbursementMonth: pDateMonth,
          paymentDate: pDate,
          loanDeduction: pDoc.loanDeduction || 0,
          paidFromAccountId: account._id,
          paymentMethod,
          paymentNotes,
          paymentAmount: netAmount,
          payrollSnapshot: {
            employeeName: pDoc.employeeName || '',
            employeeId: pDoc.employeeId,
            designation: pDoc.designation || '',
            department: pDoc.department || '',
            basicSalary: pDoc.basicSalary || 0,
            allowance: pDoc.allowance || 0,
            allowanceReason: pDoc.allowanceReason || '',
            grossSalary: pDoc.grossSalary || 0,
            loanDeduction: pDoc.loanDeduction || 0,
            lopDeduction: pDoc.lopDeduction || 0,
            otherDeduction: pDoc.otherDeduction || 0,
            totalDeduction: pDoc.totalDeduction || 0,
            netPayable: pDoc.netPayable || 0,
            totalInstallmentsPaid: pDoc.totalInstallmentsPaid || 0,
            salaryInstallments: pDoc.salaryInstallments || [],
            paymentStatus: pDoc.paymentStatus || 'PENDING_PAYMENT',
          },
        },
        status: 'PENDING_VERIFICATION',
        submittedBy: req.user._id,
        submittedByName: req.user?.name || 'Sarfraz Khan',
        submittedAt: new Date(),
        auditLog: [
          {
            action: 'SUBMITTED',
            performedBy: req.user?.name || 'Sarfraz Khan',
            performedById: req.user._id,
            timestamp: new Date(),
            notes: `Salary installment of Rs. ${formatPKR(netAmount)} submitted by Data Entry Operator${validAttachments.length > 0 ? ` with ${validAttachments.length} evidence file(s) attached` : ''}. Awaiting review and verification by Khurshid Anwar.`,
          },
        ],
      });

      pDoc.paymentStatus = 'PENDING_PAYMENT';
      await pDoc.save();

      return apiSuccess(
        res,
        { pendingEntry: pending, isPending: true, status: 'PENDING_VERIFICATION' },
        `Salary payout installment of Rs. ${formatPKR(netAmount)} for ${pDoc.employeeName} submitted to Verification Queue. Bank funds will be disbursed upon Khurshid Anwar's approval.`,
        201
      );
    }

    // Direct payout for Administrators (Khurshid Anwar / Fahad Sb)
    if (account.currentBalance < netAmount) {
      return apiError(
        res,
        `Insufficient balance in "${account.name}". Current Balance: Rs. ${formatPKR(account.currentBalance)}, Required: Rs. ${formatPKR(netAmount)}.`,
        400
      );
    }

    const voucherNo = await suggestNextVoucherNumber(pDate);

    const transaction = await createTransaction({
      date: pDate,
      voucherNo,
      detail: detailNarration.trim(),
      categoryId: salaryCategory._id,
      drAccountId: clearingAccount._id,
      crAccountId: account._id,
      amount: netAmount,
      transactionType: 'EXPENSE',
      expenseClassification: 'GENERAL_EXPENSE',
      reportCategory: 'Payments',
      sourceModule: 'EXPENSE',
      sourceId: pDoc._id,
      createdBy: req.user?._id || null,
    });

    const updatedTotalPaid = round2(totalPaid + netAmount);
    const isFullyPaid = updatedTotalPaid >= round2(pDoc.netPayable) - 0.01;
    pDoc.totalInstallmentsPaid = updatedTotalPaid;
    pDoc.paymentStatus = isFullyPaid ? 'PAID' : 'PARTIAL_PAYMENT';
    pDoc.status = isFullyPaid ? 'PAID' : 'FINALIZED';
    pDoc.paidFromAccountId = account._id;
    pDoc.paidFromAccountName = account.name;
    pDoc.paymentDate = pDate;
    pDoc.paidDate = pDate;
    pDoc.transactionId = transaction._id;
    pDoc.voucherId = transaction.voucherId;
    pDoc.voucherNo = transaction.voucherNo;
    pDoc.paymentMethod = paymentMethod;
    pDoc.paymentNotes = paymentNotes;
    pDoc.salaryInstallments = pDoc.salaryInstallments || [];
    pDoc.salaryInstallments.push({
      amount: netAmount,
      paymentDate: pDate,
      disbursementMonth: pDateMonth,
      paidFromAccountId: account._id,
      paidFromAccountName: account.name,
      paymentMethod,
      voucherNo: transaction.voucherNo,
      transactionId: transaction._id,
      notes: paymentNotes,
      paidBy: req.user?.name || 'Finance Manager',
      createdAt: new Date(),
    });
    await pDoc.save();

    // If an existing pending entry was waiting for this payroll record, mark it verified
    const activePending = await PendingEntry.findOne({
      entryType: 'SALARY',
      status: { $in: ['PENDING_VERIFICATION', 'EDITED'] },
      'entryData.payrollId': pDoc._id,
    });
    if (activePending) {
      activePending.status = 'VERIFIED';
      activePending.verifiedBy = req.user._id;
      activePending.verifiedByName = req.user.name;
      activePending.verifiedAt = new Date();
      activePending.postedTransactionId = transaction._id;
      await activePending.save();
    }

    // Process loan deduction if specified and not already recorded for this month
    if (pDoc.loanDeduction > 0) {
      const emp = await Employee.findById(pDoc.employeeId);
      if (emp) {
        const existingLoanRec = await StaffLoan.findOne({
          employeeId: emp._id,
          payrollMonth: month,
          type: 'REPAYMENT',
        });
        if (!existingLoanRec) {
          const prevBal = emp.loanBalance || 0;
          const newBal = Math.max(0, prevBal - pDoc.loanDeduction);
          emp.loanBalance = newBal;
          await emp.save();

          await StaffLoan.create({
            employeeId: emp._id,
            type: 'REPAYMENT',
            amount: pDoc.loanDeduction,
            previousBalance: prevBal,
            newBalance: newBal,
            payrollMonth: month,
            description: `Salary Loan Deduction for ${month} (Paid by ${req.user?.name || 'Finance Manager'})`,
            createdBy: req.user?._id || null,
          });
        }
      }
    }

    await StaffAuditLog.create({
      userId: req.user?._id || null,
      userName: req.user?.name || 'Finance Manager',
      action: 'SALARY_PAID',
      recordId: pDoc._id.toString(),
      details: `Paid salary of Rs. ${formatPKR(netAmount)} to ${pDoc.employeeName} from ${account.name} (Voucher: ${transaction.voucherNo}).`,
      newValue: {
        amount: netAmount,
        account: account.name,
        voucherNo: transaction.voucherNo,
        remainingBalance: Math.max(0, pDoc.netPayable - updatedTotalPaid),
      },
    });

    return apiSuccess(
      res,
      {
        payroll: pDoc,
        transaction,
        voucherNo: transaction.voucherNo,
        updatedAccountBalance: round2((account.currentBalance || 0) - netAmount),
        isFullyPaid,
        amountPaid: netAmount,
        remainingBalance: round2(Math.max(0, pDoc.netPayable - updatedTotalPaid)),
      },
      isFullyPaid
        ? `Salary of Rs. ${formatPKR(netAmount)} fully paid to ${pDoc.employeeName} from ${account.name}. Voucher: ${transaction.voucherNo}`
        : `Partial salary payout of Rs. ${formatPKR(netAmount)} recorded for ${pDoc.employeeName}. Remaining: Rs. ${formatPKR(pDoc.netPayable - updatedTotalPaid)}. Voucher: ${transaction.voucherNo}`,
      201
    );
  } catch (error) {
    console.error('[Pay Single Salary Error]:', error);
    return apiError(res, error.message || 'Failed to process salary payment.', 500);
  }
};

/**
 * @desc    Pay multiple employee salaries in bulk from single Finance Account
 * @route   POST /api/staff/payroll/pay-bulk
 * @access  Private
 */
export const payBulkSalary = async (req, res) => {
  try {
    const {
      month,
      payrollIds = [],
      paidFromAccountId,
      paymentMethod = 'BANK_TRANSFER',
      paymentNotes = '',
      paymentDate = new Date(),
    } = req.body;

    if (!month || !Array.isArray(payrollIds) || payrollIds.length === 0 || !paidFromAccountId) {
      return apiError(res, 'Month, non-empty payrollIds array, and paidFromAccountId are required.', 400);
    }

    const account = await Account.findById(paidFromAccountId);
    if (!account || !account.isActive) {
      return apiError(res, 'Valid, active Finance Bank/Cash Account is required.', 400);
    }

    const payrollDocs = await Payroll.find({
      _id: { $in: payrollIds },
      payrollMonth: month,
      paymentStatus: { $ne: 'PAID' },
    });

    if (payrollDocs.length === 0) {
      return apiError(res, 'No eligible unpaid payroll records found for payout.', 400);
    }

    const totalRequired = round2(payrollDocs.reduce((sum, p) => sum + (p.netPayable - (p.totalInstallmentsPaid || 0)), 0));
    if (account.currentBalance < totalRequired) {
      return apiError(
        res,
        `Insufficient account balance in "${account.name}". Current: Rs. ${formatPKR(account.currentBalance)}, Total Required for ${payrollDocs.length} employees: Rs. ${formatPKR(totalRequired)}.`,
        400
      );
    }

    const salariesCategory = await getOrCreateSalariesCategory();
    const clearingAccount = await getOrCreateSalaryExpenseAccount();
    
    // The payout belongs to the selected salary month but posts on its actual payment date.
    const pDate = paymentDate ? normalizeBusinessPaymentDate(paymentDate) : null;
    if (!pDate || Number.isNaN(pDate.getTime())) {
      return apiError(res, 'A valid actual salary payment date is required.', 400);
    }
    const { paymentMonth: pDateMonth } = getSalaryPaymentPeriod(month, pDate);

    // Routing for Data Entry role (Sarfraz Khan): Create PendingEntry for each unpaid salary record
    if (req.user?.role === 'DATA_ENTRY') {
      const pendingResults = [];

      for (const pDoc of payrollDocs) {
        const remaining = round2(pDoc.netPayable - (pDoc.totalInstallmentsPaid || 0));
        if (remaining <= 0) continue;

        const existingPending = await PendingEntry.findOne({
          entryType: 'SALARY',
          status: { $in: ['PENDING_VERIFICATION', 'EDITED'] },
          'entryData.payrollId': pDoc._id,
        });

        if (existingPending) continue;

        const voucherNo = await suggestNextVoucherNumber(pDate);
        const detailNarration = getSalaryPaymentDetail({
          employeeName: pDoc.employeeName,
          designation: pDoc.designation,
          salaryMonth: month,
          paymentDate: pDate,
          notes: paymentNotes,
        });

        const pending = await PendingEntry.create({
          entryType: 'SALARY',
          amount: remaining,
          date: pDate,
          voucherNo,
          rentMonth: month,
          crAccountId: account._id,
          drAccountId: clearingAccount._id,
          categoryId: (await getOrCreateEmployeeSalaryCategory(pDoc.employeeName, salariesCategory))._id,
          receivingAccountId: account._id,
          detail: detailNarration,
          tenantId: pDoc.employeeId,
          entryData: {
            payrollId: pDoc._id,
            employeeId: pDoc.employeeId,
            month,
            disbursementMonth: pDateMonth,
            paymentDate: pDate,
            loanDeduction: pDoc.loanDeduction || 0,
            paidFromAccountId: account._id,
            paymentMethod,
            paymentNotes,
          },
          status: 'PENDING_VERIFICATION',
          submittedBy: req.user._id,
          submittedByName: req.user?.name || 'Sarfraz Khan',
          submittedAt: new Date(),
          auditLog: [
            {
              action: 'SUBMITTED',
              performedBy: req.user?.name || 'Sarfraz Khan',
              performedById: req.user._id,
              timestamp: new Date(),
              notes: `Bulk salary payout entry submitted by Data Entry Operator. Awaiting review and verification by Khurshid Anwar.`,
            },
          ],
        });

        pDoc.paymentStatus = 'PENDING_PAYMENT';
        await pDoc.save();

        pendingResults.push({
          employeeName: pDoc.employeeName,
          amount: remaining,
          voucherNo,
          pendingEntryId: pending._id,
        });
      }

      return apiSuccess(
        res,
        { count: pendingResults.length, totalAmount: totalRequired, pendingList: pendingResults, isPending: true },
        `Submitted ${pendingResults.length} salary payouts totaling Rs. ${formatPKR(totalRequired)} to Verification Queue for Khurshid Anwar's approval.`,
        201
      );
    }

    const results = [];
    for (const pDoc of payrollDocs) {
      const remaining = round2(pDoc.netPayable - (pDoc.totalInstallmentsPaid || 0));
      if (remaining <= 0) continue;

      const voucherNo = await suggestNextVoucherNumber(pDate);
      const detailNarration = getSalaryPaymentDetail({
        employeeName: pDoc.employeeName,
        designation: pDoc.designation,
        salaryMonth: month,
        paymentDate: pDate,
        notes: paymentNotes,
      });

      const transaction = await createTransaction({
        date: pDate,
        voucherNo,
        detail: detailNarration,
        categoryId: (await getOrCreateEmployeeSalaryCategory(pDoc.employeeName, salariesCategory))._id,
        drAccountId: clearingAccount._id,
        crAccountId: account._id,
        amount: remaining,
        transactionType: 'EXPENSE',
        expenseClassification: 'GENERAL_EXPENSE',
        reportCategory: 'Payments',
        sourceModule: 'EXPENSE',
        sourceId: pDoc._id,
        createdBy: req.user?._id || null,
      });

      pDoc.status = 'PAID';
      pDoc.paymentStatus = 'PAID';
      pDoc.totalInstallmentsPaid = round2((pDoc.totalInstallmentsPaid || 0) + remaining);
      pDoc.paidFromAccountId = account._id;
      pDoc.paidFromAccountName = account.name;
      pDoc.paymentDate = pDate;
      pDoc.paidDate = pDate;
      pDoc.transactionId = transaction._id;
      pDoc.voucherId = transaction.voucherId;
      pDoc.voucherNo = transaction.voucherNo;
      pDoc.paymentMethod = paymentMethod;
      pDoc.paymentNotes = paymentNotes;
      pDoc.salaryInstallments = pDoc.salaryInstallments || [];
      pDoc.salaryInstallments.push({
        amount: remaining,
        paymentDate: pDate,
        disbursementMonth: pDateMonth,
        paidFromAccountId: account._id,
        paidFromAccountName: account.name,
        paymentMethod,
        voucherNo: transaction.voucherNo,
        transactionId: transaction._id,
        notes: paymentNotes || 'Bulk Payout',
        paidBy: req.user?.name || 'Finance Manager',
        createdAt: new Date(),
      });
      await pDoc.save();

      results.push({
        employeeName: pDoc.employeeName,
        amount: remaining,
        voucherNo: transaction.voucherNo,
      });
    }

    await StaffAuditLog.create({
      userId: req.user?._id || null,
      userName: req.user?.name || 'Finance Manager',
      action: 'BULK_SALARY_PAID',
      recordId: month,
      details: `Bulk paid ${results.length} employee salaries totaling Rs. ${formatPKR(totalRequired)} from ${account.name}.`,
      newValue: { count: results.length, totalPaid: totalRequired, account: account.name },
    });

    return apiSuccess(
      res,
      { count: results.length, totalAmountPaid: totalRequired, paidList: results },
      `Successfully disbursed ${results.length} employee salaries totaling Rs. ${formatPKR(totalRequired)} from ${account.name}.`,
      201
    );
  } catch (error) {
    console.error('[Pay Bulk Salary Error]:', error);
    return apiError(res, error.message || 'Failed to process bulk salary payments.', 500);
  }
};

/**
 * @desc    Reverse a paid salary transaction & restore bank/cash balance
 */
export const reverseSalaryPayment = async (req, res) => {
  try {
    const { payrollId, employeeId, month, reason = '' } = req.body;

    let pDoc = null;
    if (payrollId) {
      pDoc = await Payroll.findById(payrollId);
    } else {
      pDoc = await Payroll.findOne({ payrollMonth: month, employeeId });
    }

    if (!pDoc) {
      return apiError(res, 'Payroll record not found.', 404);
    }

    if (!['PAID', 'PARTIAL_PAYMENT'].includes(pDoc.paymentStatus)) {
      return apiError(res, `Salary for ${pDoc.employeeName} has no recorded payout to reverse.`, 400);
    }

    const transactionIds = [
      ...(pDoc.salaryInstallments || []).map((installment) => installment.transactionId).filter(Boolean),
      pDoc.transactionId,
    ].filter((id, index, ids) => ids.findIndex((item) => String(item) === String(id)) === index);
    const linkedTransactions = transactionIds.length > 0
      ? await Transaction.find({ _id: { $in: transactionIds }, status: { $nin: ['REVERSED', 'VOID'] } })
      : [];
    if (linkedTransactions.some((tx) => !tx.crAccountId)) {
      return apiError(res, 'A salary transaction is missing its payment account and cannot be safely returned to verification.', 400);
    }
    const pendingPaymentsByAccount = groupSalaryPaymentsByAccount(
      linkedTransactions,
      {
        amount: pDoc.totalInstallmentsPaid || pDoc.netPayable || 0,
        accountId: pDoc.paidFromAccountId,
        paymentMethod: pDoc.paymentMethod,
      }
    );
    if (pendingPaymentsByAccount.size === 0) {
      return apiError(res, 'The original salary payment account could not be identified; no reversal was made.', 400);
    }
    const paymentAccounts = new Map();
    for (const payment of pendingPaymentsByAccount.values()) {
      const account = await Account.findById(payment.accountId);
      if (!account || !account.isActive) {
        return apiError(res, 'The original salary payment account is no longer active; no reversal was made.', 409);
      }
      paymentAccounts.set(payment.accountId.toString(), account);
    }

    let paidAmount = 0;
    const affectedAccountIds = new Set();

    for (const tx of linkedTransactions) {
      if (tx.crAccountId) affectedAccountIds.add(tx.crAccountId.toString());
      if (tx.drAccountId) affectedAccountIds.add(tx.drAccountId.toString());
      const transactionAmount = round2(tx.amount);
      paidAmount = round2(paidAmount + transactionAmount);
      tx.status = 'REVERSED';
      await tx.save();

      if (tx.voucherId) {
        await Voucher.findByIdAndUpdate(tx.voucherId, { status: 'REVERSED' });
      }

      await Promise.all([
        Account.findByIdAndUpdate(tx.crAccountId, { $inc: { currentBalance: transactionAmount } }),
        Account.findByIdAndUpdate(tx.drAccountId, { $inc: { currentBalance: -transactionAmount } }),
      ]);
    }

    // Rebuild affected bank/cash balances from the non-reversed ledger. This
    // corrects legacy cached balances as well as the transactions reversed now.
    await syncAccountBalances(affectedAccountIds);

    // Legacy payroll rows may not have installment transaction links. Keep the
    // audit amount useful without changing balances a second time.
    if (paidAmount <= 0) {
      paidAmount = round2(
        Array.from(pendingPaymentsByAccount.values()).reduce((sum, payment) => sum + payment.amount, 0)
      );
    }

    // Reverse any loan repayments / deductions processed for this employee and payroll month
    const loanRepayments = await StaffLoan.find({
      employeeId: pDoc.employeeId,
      payrollMonth: pDoc.payrollMonth,
      type: 'REPAYMENT',
    });

    let totalLoanRestored = 0;
    if (loanRepayments.length > 0) {
      for (const rec of loanRepayments) {
        totalLoanRestored = round2(totalLoanRestored + (rec.amount || 0));
      }
      await StaffLoan.deleteMany({
        employeeId: pDoc.employeeId,
        payrollMonth: pDoc.payrollMonth,
        type: 'REPAYMENT',
      });
    } else if (pDoc.loanDeduction > 0) {
      totalLoanRestored = round2(pDoc.loanDeduction);
    }

    if (totalLoanRestored > 0) {
      const emp = await Employee.findById(pDoc.employeeId);
      if (emp) {
        const prevBal = emp.loanBalance || 0;
        emp.loanBalance = round2(prevBal + totalLoanRestored);
        await emp.save();
      }
    }

    // Also cancel any pending entries linked to this payroll
    await PendingEntry.updateMany(
      { 'entryData.payrollId': pDoc._id, status: { $in: ['PENDING_VERIFICATION', 'EDITED', 'VERIFIED'] } },
      { $set: { status: 'REJECTED', rejectionReason: `Salary payout reversed: ${reason || 'Payment Reversed'}` } }
    );

    const prevVoucher = pDoc.voucherNo;
    pDoc.status = 'FINALIZED';
    pDoc.paymentStatus = 'PENDING_PAYMENT';
    pDoc.totalInstallmentsPaid = 0;
    pDoc.salaryInstallments = [];
    pDoc.paidFromAccountId = null;
    pDoc.paidFromAccountName = '';
    pDoc.paymentDate = null;
    pDoc.paidDate = null;
    pDoc.transactionId = null;
    pDoc.voucherId = null;
    pDoc.voucherNo = '';
    pDoc.paymentMethod = 'BANK_TRANSFER';
    pDoc.paymentNotes = '';
    await pDoc.save();

    const paymentDate = new Date();
    const salaryMonth = pDoc.payrollMonth;
    const disbursementMonth = paymentDate.toISOString().slice(0, 7);
    const salarySnapshot = {
      employeeName: pDoc.employeeName,
      employeeId: pDoc.employeeId,
      designation: pDoc.designation,
      department: pDoc.department,
      basicSalary: pDoc.basicSalary || 0,
      allowance: pDoc.allowance || 0,
      allowanceReason: pDoc.allowanceReason || '',
      grossSalary: pDoc.grossSalary || 0,
      loanDeduction: pDoc.loanDeduction || 0,
      lopDeduction: pDoc.lopDeduction || 0,
      otherDeduction: pDoc.otherDeduction || 0,
      totalDeduction: pDoc.totalDeduction || 0,
      netPayable: pDoc.netPayable || 0,
      totalInstallmentsPaid: 0,
      salaryInstallments: [],
      paymentStatus: 'PENDING_PAYMENT',
    };
    const pendingEntries = [];
    for (const payment of pendingPaymentsByAccount.values()) {
      const amount = round2(payment.amount);
      if (amount <= 0) continue;
      const account = paymentAccounts.get(payment.accountId.toString());
      const salaryCategory = payment.categoryId
        ? payment.categoryId
        : (await getOrCreateEmployeeSalaryCategory(pDoc.employeeName))._id;
      const voucherNo = await suggestNextVoucherNumber(paymentDate);
      const detail = getSalaryPaymentDetail({
        employeeName: pDoc.employeeName,
        designation: pDoc.designation,
        salaryMonth,
        paymentDate,
        notes: reason ? `Re-submitted for verification after reversal: ${reason}` : 'Re-submitted for verification after reversal',
      });
      const pendingEntry = await PendingEntry.create({
        entryType: 'SALARY',
        amount,
        date: paymentDate,
        voucherNo,
        rentMonth: salaryMonth,
        crAccountId: account._id,
        drAccountId: payment.debitAccountId,
        categoryId: salaryCategory,
        receivingAccountId: account._id,
        detail,
        tenantId: pDoc.employeeId,
        paymentMethod: payment.paymentMethod,
        entryData: {
          payrollId: pDoc._id,
          employeeId: pDoc.employeeId,
          month: salaryMonth,
          disbursementMonth,
          paymentDate,
          paidFromAccountId: account._id,
          paymentMethod: payment.paymentMethod,
          paymentNotes: reason,
          paymentAmount: amount,
          payrollSnapshot: salarySnapshot,
          returnedForVerificationAfterReversal: true,
        },
        status: 'PENDING_VERIFICATION',
        submittedBy: req.user._id,
        submittedByName: req.user?.name || 'Finance Manager',
        submittedAt: paymentDate,
        auditLog: [{
          action: 'RESUBMITTED_AFTER_REVERSAL',
          performedBy: req.user?.name || 'Finance Manager',
          performedById: req.user._id,
          timestamp: paymentDate,
          notes: `Previously recorded salary payment reversed and returned to Khurshid Anwar's verification queue. Salary for ${salaryMonth}.`,
        }],
      });
      pendingEntries.push(pendingEntry);
    }

    await StaffAuditLog.create({
      userId: req.user?._id || null,
      userName: req.user?.name || 'System Operator',
      action: 'SALARY_PAYMENT_REVERSED',
      recordId: pDoc._id.toString(),
      details: `Reversed salary payment of Rs. ${formatPKR(paidAmount)} for ${pDoc.employeeName} (Voucher ${prevVoucher}) and returned it to the verification queue${totalLoanRestored > 0 ? `. Restored Rs. ${formatPKR(totalLoanRestored)} to employee loan balance.` : ''}. Reason: ${reason || 'N/A'}.`,
      newValue: {
        paidAmount,
        totalLoanRestored,
        reason,
        pendingEntryIds: pendingEntries.map((entry) => entry._id),
      },
    });

    return apiSuccess(
      res,
      { payroll: pDoc, totalLoanRestored, pendingEntries },
      totalLoanRestored > 0
        ? `Salary payment for ${pDoc.employeeName} reversed and returned to Khurshid Anwar's verification queue. Disbursing account balance restored and Rs. ${formatPKR(totalLoanRestored)} restored to employee loan balance.`
        : `Salary payment for ${pDoc.employeeName} reversed and returned to Khurshid Anwar's verification queue. Disbursing account balance restored.`
    );
  } catch (error) {
    console.error('[Reverse Salary Payment Error]:', error);
    return apiError(res, error.message || 'Failed to reverse salary payment.', 500);
  }
};

/**
 * @desc    Get monthly salary liability vs finance payouts reconciliation
 * @route   GET /api/staff/payroll/reconciliation
 * @access  Private
 */
export const getSalaryReconciliation = async (req, res) => {
  try {
    const { month = '2026-08' } = req.query;

    const payrollDocs = await Payroll.find({ payrollMonth: month }).lean();

    let totalLiability = 0;
    let totalPaid = 0;
    let totalPending = 0;

    const accountBreakdown = {};

    payrollDocs.forEach((p) => {
      const net = round2(p.netPayable);
      totalLiability += net;

      if (p.paymentStatus === 'PAID') {
        totalPaid += net;
        const accName = p.paidFromAccountName || 'Unknown Finance Account';
        accountBreakdown[accName] = round2((accountBreakdown[accName] || 0) + net);
      } else {
        totalPending += net;
      }
    });

    return apiSuccess(
      res,
      {
        month,
        totalEmployees: payrollDocs.length,
        totalLiability: round2(totalLiability),
        totalPaid: round2(totalPaid),
        totalPending: round2(totalPending),
        accountBreakdown,
        payroll: payrollDocs,
      },
      `Salary reconciliation for ${month}.`
    );
  } catch (error) {
    console.error('[Get Salary Reconciliation Error]:', error);
    return apiError(res, 'Failed to fetch salary reconciliation data.', 500);
  }
};

/**
 * @desc    Generate official Monthly Salary Sheet & Finance Payout PDF Report
 * @route   GET /api/staff/payroll/monthly-sheet-pdf
 * @access  Private
 */
export const generateMonthlySalarySheetPDF = async (req, res) => {
  try {
    const currentMonthStr = new Date().toISOString().slice(0, 7);
    const { month = currentMonthStr } = req.query;

    const [y, m] = month.split('-').map(Number);
    const dateObj = new Date(y, m - 1, 1);
    const monthName = dateObj.toLocaleString('en-US', { month: 'long' });
    const formattedTitleDate = `${monthName} ${y}`;
    const totalDaysInMonth = new Date(y, m, 0).getDate();
    const startDate = new Date(Date.UTC(y, m - 1, 1));
    const endDate = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));

    // 1. Fetch Employees & Payroll Records eligible for salary
    const employees = await Employee.find({
      isActive: true,
      isExcludedFromSalary: { $ne: true },
    }).sort({ name: 1 }).lean();
    const savedPayrolls = await Payroll.find({ payrollMonth: month }).lean();

    const savedMap = new Map();
    savedPayrolls.forEach((p) => savedMap.set(String(p.employeeId), p));

    // Fetch live attendance records for target month
    const attRecords = await Attendance.find({
      $or: [
        { dateStr: new RegExp(`^${month}`) },
        { date: { $gte: startDate, $lte: endDate } },
      ],
    }).lean();

    const empAttMap = new Map();
    attRecords.forEach((rec) => {
      const idStr = String(rec.employeeId?._id || rec.employeeId);
      if (!empAttMap.has(idStr)) empAttMap.set(idStr, []);
      empAttMap.get(idStr).push(rec);
    });

    let grandBasic = 0;
    let grandAllowance = 0;
    let grandOvertime = 0;
    let grandBonus = 0;
    let grandGross = 0;
    let grandLoanDed = 0;
    let grandLopDed = 0;
    let grandOtherDed = 0;
    let grandTotalDed = 0;
    let grandNetPay = 0;
    let totalPaid = 0;
    let totalPending = 0;

    const accountBreakdownMap = {};

    const itemizedRows = employees.map((emp, index) => {
      const empIdStr = String(emp._id);
      const pDoc = savedMap.get(empIdStr);

      const basic = pDoc ? pDoc.basicSalary : (emp.basicSalary || 0);
      const allowance = pDoc && pDoc.allowance !== undefined
        ? pDoc.allowance
        : (emp.allowance || (
            (emp.fuelAllowance || 0) +
            (emp.foodAllowance || 0) +
            (emp.mobileAllowance || 0) +
            (emp.performanceAllowance || 0) +
            (emp.otherAllowances || 0)
          ));
      const allowanceReason = pDoc ? (pDoc.allowanceReason || '') : (emp.allowanceReason || '');

      const overtime = pDoc ? pDoc.overtimeAmount || 0 : 0;
      const bonus = pDoc ? pDoc.bonusAmount || 0 : 0;
      const gross = pDoc ? pDoc.grossSalary : (basic + allowance + overtime + bonus);

      const loanDed = pDoc ? pDoc.loanDeduction || 0 : 0;
      const lopDed = pDoc ? pDoc.lopDeduction || 0 : 0;
      const othDed = pDoc ? (pDoc.otherDeduction || 0) + (pDoc.whtDeduction || 0) : 0;
      const totDed = loanDed + lopDed + othDed;
      const netPayable = Math.max(0, gross - totDed);

      // Live attendance calculation matching Monthly Aggregate Attendance Summary
      const records = empAttMap.get(empIdStr) || [];
      let livePresentDays = 0;
      let liveLopDays = 0;
      records.forEach((r) => {
        if (r.status === 'PRESENT' || r.status === 'LATE') livePresentDays += 1;
        if (r.status === 'HALF_DAY') livePresentDays += 0.5;
        if (isCountableAttendanceAbsence(emp, r)) liveLopDays += 1;
      });

      const actualPresentDays = records.length > 0 ? livePresentDays : (pDoc?.presentDays ?? livePresentDays);
      const actualLopDays = records.length > 0 ? liveLopDays : (pDoc?.lopDays ?? liveLopDays);

      const status = pDoc?.paymentStatus || 'PENDING_PAYMENT';
      const paidAccount = pDoc?.paidFromAccountName || '-';
      const voucherNo = pDoc?.voucherNo || '-';
      const paidAmount = round2(pDoc?.totalInstallmentsPaid || 0);
      const salaryInstallments = Array.isArray(pDoc?.salaryInstallments) ? pDoc.salaryInstallments : [];
      const paidDates = salaryInstallments
        .map((installment) => installment.paymentDate)
        .filter(Boolean)
        .map((date) => new Date(date).toLocaleDateString('en-GB'));
      if (paidDates.length === 0 && pDoc?.paymentDate) {
        paidDates.push(new Date(pDoc.paymentDate).toLocaleDateString('en-GB'));
      }

      grandBasic += basic;
      grandAllowance += allowance;
      grandOvertime += overtime;
      grandBonus += bonus;
      grandGross += gross;
      grandLoanDed += loanDed;
      grandLopDed += lopDed;
      grandOtherDed += othDed;
      grandTotalDed += totDed;
      grandNetPay += netPayable;

      totalPaid += paidAmount;
      totalPending += Math.max(0, netPayable - paidAmount);
      if (paidAmount > 0) {
        if (pDoc?.paidFromAccountName) {
          accountBreakdownMap[pDoc.paidFromAccountName] = round2((accountBreakdownMap[pDoc.paidFromAccountName] || 0) + paidAmount);
        }
      }

      return {
        srNo: index + 1,
        code: emp.employeeCode || `EMP-${index + 101}`,
        name: emp.name,
        designation: emp.designation || 'Staff',
        department: emp.department || 'General',
        presentDays: actualPresentDays,
        lopDays: actualLopDays,
        totalDays: totalDaysInMonth,
        basic,
        allowance,
        allowanceReason,
        overtime,
        bonus,
        gross,
        loanDed,
        lopDed,
        othDed,
        totDed,
        netPayable,
        status,
        paidAccount,
        voucherNo,
        paidAmount,
        paidDates,
      };
    });

    const logoBase64 = getAssetBase64('logo.png');
    const sarfrazSignBase64 = getAssetBase64('sarfrazsign.png');
    const khurshidSignBase64 = getAssetBase64('khurshidsign.png');

    const htmlContent = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>Monthly Salary Sheet - ${formattedTitleDate}</title>
      <style>
        @page { size: A4 landscape; margin: 7mm 8mm; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
          font-family: 'Segoe UI', Arial, sans-serif;
          color: #1e293b;
          background: #fff;
          font-size: 9.5px;
        }
        /* â”€â”€â”€ HEADER â”€â”€â”€ */
        .page-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-bottom: 2.5px solid #0f172a;
          padding-bottom: 6px;
          margin-bottom: 6px;
        }
        .logo-wrap img {
          height: 34px;
          width: auto;
          object-fit: contain;
          display: block;
        }
        .company-block { text-align: right; }
        .company-name {
          font-size: 15px;
          font-weight: 900;
          color: #0f172a;
          letter-spacing: 0.4px;
          line-height: 1.1;
        }
        .company-addr {
          font-size: 8px;
          color: #64748b;
          margin-top: 2px;
        }
        /* â”€â”€â”€ GRADIENT LINE â”€â”€â”€ */
        .grad-bar {
          height: 3px;
          background: linear-gradient(90deg, #059669 0%, #0284c7 50%, #6366f1 100%);
          border-radius: 2px;
          margin-bottom: 5px;
        }
        /* â”€â”€â”€ DOCUMENT TITLE STRIP â”€â”€â”€ */
        .doc-title {
          background: #0f172a;
          color: #fff;
          text-align: center;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.2px;
          padding: 5px 0;
          border-radius: 5px;
          margin-bottom: 6px;
        }
        /* â”€â”€â”€ METRICS BAR â”€â”€â”€ */
        .metrics-bar {
          display: flex;
          gap: 5px;
          margin-bottom: 7px;
        }
        .metric-box {
          flex: 1;
          border: 1px solid #e2e8f0;
          border-radius: 6px;
          padding: 5px 8px;
          text-align: center;
          background: #f8fafc;
        }
        .metric-box.green { background: #f0fdf4; border-color: #bbf7d0; }
        .metric-box.amber { background: #fffbeb; border-color: #fde68a; }
        .metric-lbl {
          font-size: 7.5px;
          font-weight: 700;
          color: #64748b;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }
        .metric-val {
          font-size: 12px;
          font-weight: 900;
          color: #0f172a;
          margin-top: 1px;
        }
        .metric-val.indigo { color: #4f46e5; }
        .metric-val.gn { color: #166534; }
        .metric-val.am { color: #92400e; }
        /* â”€â”€â”€ SALARY TABLE â”€â”€â”€ */
        .sal-table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 10px;
          font-size: 8.5px;
        }
        .sal-table thead tr {
          background: #0f172a;
          color: #fff;
        }
        .sal-table th {
          padding: 5px 4px;
          text-align: center;
          font-weight: 700;
          font-size: 8px;
          text-transform: uppercase;
          letter-spacing: 0.3px;
          border: 1px solid #1e293b;
        }
        .sal-table th.left { text-align: left; }
        .sal-table td {
          padding: 4px 4px;
          border: 1px solid #e2e8f0;
          vertical-align: top;
        }
        .sal-table tbody tr:nth-child(even) td { background: #f8fafc; }
        .sal-table tbody tr:hover td { background: #eff6ff; }
        /* â”€â”€â”€ TOTALS ROW â”€â”€â”€ */
        .sal-table .totals-row td {
          background: #0f172a !important;
          color: #fff !important;
          font-weight: 800 !important;
          font-size: 9px !important;
          border-color: #1e293b;
        }
        /* â”€â”€â”€ STATUS BADGES â”€â”€â”€ */
        .badge-paid {
          display: inline-block;
          background: #dcfce7;
          color: #15803d;
          border: 1px solid #86efac;
          font-weight: 800;
          font-size: 7.5px;
          padding: 1px 5px;
          border-radius: 3px;
        }
        .badge-pending {
          display: inline-block;
          background: #fef3c7;
          color: #b45309;
          border: 1px solid #fcd34d;
          font-weight: 800;
          font-size: 7.5px;
          padding: 1px 5px;
          border-radius: 3px;
        }
        /* ─── SIGNATURES ─── */
        .sign-section {
          display: flex;
          justify-content: space-around;
          max-width: 650px;
          margin: 10px auto 0 auto;
          gap: 60px;
        }
        .sign-block {
          flex: 1;
          text-align: center;
        }
        .sign-block img {
          height: 32px;
          width: auto;
          object-fit: contain;
          margin-bottom: 3px;
          display: block;
          margin-left: auto;
          margin-right: auto;
        }
        .sign-line {
          border-top: 1px solid #64748b;
          padding-top: 3px;
          font-size: 8px;
          font-weight: 700;
          color: #1e293b;
        }
        .sign-line span { font-size: 7px; color: #94a3b8; font-weight: 400; }
        /* â”€â”€â”€ FOOTER â”€â”€â”€ */
        .doc-footer {
          font-size: 7.5px;
          color: #94a3b8;
          text-align: center;
          border-top: 1px solid #e2e8f0;
          padding-top: 4px;
          margin-top: 6px;
        }
        /* â”€â”€â”€ UTILS â”€â”€â”€ */
        .tr { text-align: right; }
        .tc { text-align: center; }
        .tl { text-align: left; }
        .fw9 { font-weight: 900; }
        .fw7 { font-weight: 700; }
        .mono { font-family: 'Courier New', monospace; }
        .col-indigo { color: #4f46e5; }
        .col-green { color: #059669; }
        .col-red { color: #e11d48; }
        .col-slate { color: #64748b; }
        .col-blue { color: #0284c7; }
      </style>
    </head>
    <body>

      <!-- PAGE HEADER -->
      <div class="page-header">
        <div class="logo-wrap">
          ${logoBase64
            ? `<img src="${logoBase64}" alt="Pixx Technologies" />`
            : `<div style="font-size:16px;font-weight:900;color:#059669;">PIXX TECH</div>`
          }
        </div>
        <div class="company-block">
          <div class="company-name">PIXX TECHNOLOGIES PAKISTAN</div>
          <div class="company-addr">Basement Office 4C chanbeli Block Bahria Town Lahore</div>
        </div>
      </div>

      <!-- GRADIENT BAR -->
      <div class="grad-bar"></div>

      <!-- DOCUMENT TITLE -->
      <div class="doc-title">
        MONTHLY SALARY SHEET &amp; FINANCE PAYOUT REPORT &mdash; ${formattedTitleDate.toUpperCase()}
      </div>

      <!-- METRICS BAR -->
      <div class="metrics-bar">
        <div class="metric-box">
          <div class="metric-lbl">Total Employees</div>
          <div class="metric-val">${itemizedRows.length}</div>
        </div>
        <div class="metric-box">
          <div class="metric-lbl">Total Basic Salary</div>
          <div class="metric-val mono">Rs. ${formatPKR(grandBasic)}</div>
        </div>
        <div class="metric-box">
          <div class="metric-lbl">Gross Payroll Amount</div>
          <div class="metric-val indigo mono">Rs. ${formatPKR(grandGross)}</div>
        </div>
        <div class="metric-box">
          <div class="metric-lbl">Total Deductions</div>
          <div class="metric-val mono" style="color:#e11d48;">Rs. ${formatPKR(grandTotalDed)}</div>
        </div>
        <div class="metric-box">
          <div class="metric-lbl">Net Salary Liability</div>
          <div class="metric-val fw9 mono">Rs. ${formatPKR(grandNetPay)}</div>
        </div>
        <div class="metric-box green">
          <div class="metric-lbl" style="color:#15803d;">Total Disbursed</div>
          <div class="metric-val gn mono">Rs. ${formatPKR(totalPaid)}</div>
        </div>
        <div class="metric-box amber">
          <div class="metric-lbl" style="color:#b45309;">Total Pending</div>
          <div class="metric-val am mono">Rs. ${formatPKR(totalPending)}</div>
        </div>
      </div>

      <!-- ITEMIZED SALARY TABLE -->
      <table class="sal-table">
        <thead>
          <tr>
            <th style="width:2.5%;">#</th>
            <th class="left" style="width:12%;">Employee Name</th>
            <th class="left" style="width:9%;">Designation / Dept</th>
            <th style="width:4.5%;">Days</th>
            <th style="width:8%;">Basic (Rs.)</th>
            <th style="width:9%;">Allowance &amp; Reason</th>
            <th style="width:7%;">Gross (Rs.)</th>
            <th style="width:6%;">Loan Ded.</th>
            <th style="width:5%;">LOP Ded.</th>
            <th style="width:5%;">Other Ded.</th>
            <th style="width:8%;">Net Payable (Rs.)</th>
            <th style="width:6%;">Status</th>
            <th style="width:18%;">Paid Account &amp; Voucher</th>
          </tr>
        </thead>
        <tbody>
          ${itemizedRows.map((r) => `
          <tr>
            <td class="tc mono fw7" style="color:#94a3b8;">${r.srNo}</td>
            <td>
              <div class="fw7" style="color:#0f172a;">${r.name}</div>
              <div class="mono col-slate" style="font-size:7px;">${r.code}</div>
            </td>
            <td>
              <div class="fw7" style="color:#334155;">${r.designation}</div>
              <div style="font-size:7px;color:#7c3aed;">${r.department}</div>
            </td>
            <td class="tc mono">
              <span class="fw7">${r.presentDays}</span><span class="col-slate">/30</span>
              ${r.lopDays > 0 ? `<div class="col-red" style="font-size:7px;">${r.lopDays} LOP</div>` : ''}
            </td>
            <td class="tr mono">${formatPKR(r.basic)}</td>
            <td class="tr">
              <div class="mono fw7">${r.allowance > 0 ? formatPKR(r.allowance) : 'â€”'}</div>
              ${r.allowanceReason ? `<div style="font-size:7px;color:#64748b;">${r.allowanceReason}</div>` : ''}
            </td>
            <td class="tr mono fw7 col-indigo">${formatPKR(r.gross)}</td>
            <td class="tr mono ${r.loanDed > 0 ? 'col-red' : 'col-slate'}">${r.loanDed > 0 ? formatPKR(r.loanDed) : 'â€”'}</td>
            <td class="tr mono ${r.lopDed > 0 ? 'col-red' : 'col-slate'}">${r.lopDed > 0 ? formatPKR(r.lopDed) : 'â€”'}</td>
            <td class="tr mono ${r.othDed > 0 ? 'col-red' : 'col-slate'}">${r.othDed > 0 ? formatPKR(r.othDed) : 'â€”'}</td>
            <td class="tr mono fw9 col-green" style="font-size:9.5px;">Rs. ${formatPKR(r.netPayable)}</td>
            <td class="tc">
              <span class="${r.status === 'PAID' ? 'badge-paid' : 'badge-pending'}">${r.status}</span>
            </td>
            <td>
              <div class="fw7" style="font-size:8px;color:#1e293b;">${r.paidAccount}</div>
              <div style="font-size:7px;color:#475569;">Paid: Rs. ${formatPKR(r.paidAmount)}${r.paidDates.length ? ` • ${r.paidDates.join(', ')}` : r.paidAmount > 0 ? ' • Payment date correction required' : ''}</div>
              ${r.voucherNo !== '-' ? `<div class="mono col-blue" style="font-size:7px;">Vn: ${r.voucherNo}</div>` : ''}
            </td>
          </tr>
          `).join('')}

          <!-- GRAND TOTALS ROW -->
          <tr class="totals-row">
            <td colspan="4" class="tc fw9" style="letter-spacing:0.5px;">TOTAL MONTHLY PAYROLL SUMMARY</td>
            <td class="tr mono">${formatPKR(grandBasic)}</td>
            <td class="tr mono">${formatPKR(grandAllowance)}</td>
            <td class="tr mono">${formatPKR(grandGross)}</td>
            <td class="tr mono">${formatPKR(grandLoanDed)}</td>
            <td class="tr mono">${formatPKR(grandLopDed)}</td>
            <td class="tr mono">${formatPKR(grandOtherDed)}</td>
            <td class="tr mono fw9" style="font-size:10px;">Rs. ${formatPKR(grandNetPay)}</td>
            <td class="tc">${totalPending === 0 ? 'ALL PAID' : `${itemizedRows.filter(r => r.status === 'PAID').length} PAID`}</td>
            <td class="tr mono" style="font-size:7.5px;">Paid: Rs. ${formatPKR(totalPaid)}<br/>Pending: Rs. ${formatPKR(totalPending)}</td>
          </tr>
        </tbody>
      </table>

      <!-- SIGNATURES -->
      <div class="sign-section">
        <div class="sign-block">
          ${sarfrazSignBase64 ? `<img src="${sarfrazSignBase64}" alt="Sarfraz Sign" />` : '<div style="height:32px;"></div>'}
          <div class="sign-line">Sarfraz Khan (Accountant - Data Entry)<br/><span>Prepared &amp; Disbursed</span></div>
        </div>
        <div class="sign-block">
          ${khurshidSignBase64 ? `<img src="${khurshidSignBase64}" alt="Khurshid Sign" />` : '<div style="height:32px;"></div>'}
          <div class="sign-line">Khurshid Anwar (Assistant Manager)<br/><span>Approved &amp; Verified</span></div>
        </div>
      </div>

      <!-- FOOTER -->
      <div class="doc-footer">
        Official Monthly Salary Sheet &amp; Finance Payout System Document &mdash; Pixx Technologies Pakistan &mdash; Generated: ${new Date().toLocaleDateString('en-PK')} &mdash; Confidential Internal Record
      </div>

    </body>
    </html>
    `;

    let browser;
    try {
      browser = await launchPuppeteer();
      const page = await browser.newPage();
      await page.setContent(htmlContent, { waitUntil: 'domcontentloaded' });

      const pdfBuffer = await page.pdf({
        format: 'A4',
        landscape: true,
        margin: { top: '6mm', right: '6mm', bottom: '6mm', left: '6mm' },
        printBackground: true,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename=Monthly_Salary_Sheet_${month}.pdf`);
      return res.status(200).send(pdfBuffer);
    } catch (pdfErr) {
      console.error('[Puppeteer Error] Monthly Salary Sheet PDF failed:', pdfErr.message);
      return res.status(500).json({
        success: false,
        message: `PDF generation failed: ${pdfErr.message}`,
      });
    } finally {
      if (browser) {
        await browser.close().catch((closeErr) => {
          console.error('[Puppeteer Cleanup Error] Monthly Salary Sheet PDF:', closeErr.message);
        });
      }
    }
  } catch (error) {
    console.error('[Generate Monthly Salary Sheet PDF Error]:', error);
    return apiError(res, error.message || 'Failed to generate Monthly Salary Sheet PDF.', 500);
  }
};

/**
 * @desc    Get Pending Salary Report for Boss grouped by workplace/department
 *          Only includes employees whose salary is pending (excludes PAID / fully settled)
 * @route   GET /api/staff/payroll/boss-pending-report
 * @access  Private
 */
export const getPendingSalaryBossReport = async (req, res) => {
  try {
    const currentMonthStr = new Date().toISOString().slice(0, 7);
    const month = req.body?.month || req.query?.month || currentMonthStr;
    const department = req.body?.department || req.query?.department;
    const clientPayrollRecords = Array.isArray(req.body?.payrollRecords) ? req.body.payrollRecords : null;

    const employees = await Employee.find({
      isActive: true,
      isExcludedFromSalary: { $ne: true },
    }).sort({ department: 1, name: 1 }).lean();
    const savedPayrolls = await Payroll.find({ payrollMonth: month }).lean();
    const savedMap = new Map();
    savedPayrolls.forEach((p) => savedMap.set(String(p.employeeId), p));

    // If client provided live/active edited payrollRecords from the UI table, merge them!
    const clientRecordMap = new Map();
    if (clientPayrollRecords) {
      clientPayrollRecords.forEach((rec) => {
        if (rec.employeeId) clientRecordMap.set(String(rec.employeeId), rec);
      });
    }

    // Fetch pending salary entries awaiting verification
    const pendingSalaryEntries = await PendingEntry.find({
      entryType: 'SALARY',
      rentMonth: month,
      status: { $in: ['PENDING_VERIFICATION', 'EDITED'] },
    }).lean();

    const pendingMap = new Map();
    pendingSalaryEntries.forEach((entry) => {
      const empIdStr = String(entry.tenantId || entry.entryData?.employeeId || entry.entryData?.payrollSnapshot?.employeeId || '');
      const pIdStr = String(entry.entryData?.payrollId || '');
      if (empIdStr) {
        if (!pendingMap.has(empIdStr)) pendingMap.set(empIdStr, []);
        pendingMap.get(empIdStr).push(entry);
      }
      if (pIdStr) {
        if (!pendingMap.has(pIdStr)) pendingMap.set(pIdStr, []);
        pendingMap.get(pIdStr).push(entry);
      }
    });

    const pendingRows = [];

    employees.forEach((emp) => {
      const empIdStr = String(emp._id);
      const saved = savedMap.get(empIdStr);

      const basic = emp.basicSalary || 0;
      const legacyAllowances =
        (emp.fuelAllowance || 0) +
        (emp.foodAllowance || 0) +
        (emp.mobileAllowance || 0) +
        (emp.performanceAllowance || 0) +
        (emp.otherAllowances || 0);

      const clientRec = clientRecordMap.get(empIdStr);

      const allowance = clientRec && clientRec.allowance !== undefined
        ? Number(clientRec.allowance) || 0
        : (saved && saved.allowance !== undefined
            ? saved.allowance
            : (emp.allowance || legacyAllowances));

      const gross = basic + allowance;
      const loanDeduction = clientRec && clientRec.loanDeduction !== undefined
        ? Number(clientRec.loanDeduction) || 0
        : (saved ? (Number(saved.loanDeduction) || 0) : 0);
      const lopDeduction = clientRec && clientRec.lopDeduction !== undefined
        ? Number(clientRec.lopDeduction) || 0
        : (saved ? (Number(saved.lopDeduction) || 0) : 0);
      const otherDeduction = clientRec && clientRec.otherDeduction !== undefined
        ? Number(clientRec.otherDeduction) || 0
        : (saved ? (Number(saved.otherDeduction) || 0) : 0);
      const totalDeduction = loanDeduction + lopDeduction + otherDeduction;
      const netPayable = Math.max(0, gross - totalDeduction);

      const pIdStr = saved ? String(saved._id) : '';
      const rawPending = [
        ...(pendingMap.get(empIdStr) || []),
        ...(pIdStr ? (pendingMap.get(pIdStr) || []) : []),
      ];
      const uniquePending = Array.from(new Map(rawPending.map((e) => [String(e._id), e])).values());
      const pendingPaidAmount = round2(uniquePending.reduce((sum, item) => sum + (item.amount || 0), 0));
      const verifiedPaidAmount = round2(saved?.totalInstallmentsPaid || 0);
      const totalPaidOrPending = round2(verifiedPaidAmount + pendingPaidAmount);
      const remainingPayable = round2(Math.max(0, netPayable - totalPaidOrPending));

      // Skip employees who are fully PAID or verified paid
      if (saved?.paymentStatus === 'PAID' || remainingPayable <= 0.01) {
        return;
      }

      // Filter by department if requested
      const deptName = emp.department || 'General Office';
      if (department && department !== 'ALL' && deptName !== department) {
        return;
      }

      pendingRows.push({
        employeeId: emp._id,
        employeeCode: emp.employeeCode || '',
        name: emp.name,
        designation: emp.designation || 'Staff',
        department: deptName,
        basicSalary: basic,
        allowance,
        totalDeduction,
        finalSalary: netPayable,
        paidAmount: verifiedPaidAmount,
        pendingVerificationAmount: pendingPaidAmount,
        remainingSalary: remainingPayable,
        paymentStatus: saved?.paymentStatus || (saved ? 'PENDING_PAYMENT' : 'DRAFT'),
        accountTitle: emp.accountTitle || emp.name,
        ibanNumber: emp.ibanNumber || '',
        accountNumber: emp.accountNumber || '',
        bankName: emp.bankName || 'Cash / Bank',
      });
    });

    // Group rows by Location / Workplace
    const departmentGroups = {};
    pendingRows.forEach((row) => {
      const dept = row.department;
      if (!departmentGroups[dept]) {
        departmentGroups[dept] = {
          department: dept,
          employees: [],
          totalFinalSalary: 0,
          totalRemaining: 0,
        };
      }
      departmentGroups[dept].employees.push(row);
      departmentGroups[dept].totalFinalSalary += row.finalSalary;
      departmentGroups[dept].totalRemaining += row.remainingSalary;
    });

    const groupsList = Object.values(departmentGroups);
    const grandFinalSalary = pendingRows.reduce((sum, r) => sum + r.finalSalary, 0);
    const grandRemainingSalary = pendingRows.reduce((sum, r) => sum + r.remainingSalary, 0);

    return apiSuccess(
      res,
      {
        month,
        totalPendingEmployees: pendingRows.length,
        grandFinalSalary: round2(grandFinalSalary),
        grandRemainingSalary: round2(grandRemainingSalary),
        departments: groupsList,
        rows: pendingRows,
      },
      `Boss pending salary report for ${month}.`
    );
  } catch (error) {
    console.error('[Get Boss Pending Salary Report Error]:', error);
    return apiError(res, 'Failed to fetch boss pending salary report.', 500);
  }
};

/**
 * @desc    Generate Printable PDF for Boss containing Pending Salaries grouped by workplace
 * @route   GET /api/staff/payroll/boss-pending-report-pdf
 * @access  Private
 */
export const generatePendingSalaryBossReportPDF = async (req, res) => {
  try {
    const currentMonthStr = new Date().toISOString().slice(0, 7);
    const month = req.body?.month || req.query?.month || currentMonthStr;
    const department = req.body?.department || req.query?.department;
    const clientPayrollRecords = Array.isArray(req.body?.payrollRecords) ? req.body.payrollRecords : null;

    const [y, m] = month.split('-').map(Number);
    const dateObj = new Date(y, m - 1, 1);
    const monthName = dateObj.toLocaleString('en-US', { month: 'long' });
    const formattedTitleDate = `${monthName} ${y}`;

    const employees = await Employee.find({
      isActive: true,
      isExcludedFromSalary: { $ne: true },
    }).sort({ department: 1, name: 1 }).lean();
    const savedPayrolls = await Payroll.find({ payrollMonth: month }).lean();
    const savedMap = new Map();
    savedPayrolls.forEach((p) => savedMap.set(String(p.employeeId), p));

    // If client provided live/active edited payrollRecords from the UI table, merge them!
    const clientRecordMap = new Map();
    if (clientPayrollRecords) {
      clientPayrollRecords.forEach((rec) => {
        if (rec.employeeId) clientRecordMap.set(String(rec.employeeId), rec);
      });
    }

    const pendingSalaryEntries = await PendingEntry.find({
      entryType: 'SALARY',
      rentMonth: month,
      status: { $in: ['PENDING_VERIFICATION', 'EDITED'] },
    }).lean();

    const pendingMap = new Map();
    pendingSalaryEntries.forEach((entry) => {
      const empIdStr = String(entry.tenantId || entry.entryData?.employeeId || entry.entryData?.payrollSnapshot?.employeeId || '');
      const pIdStr = String(entry.entryData?.payrollId || '');
      if (empIdStr) {
        if (!pendingMap.has(empIdStr)) pendingMap.set(empIdStr, []);
        pendingMap.get(empIdStr).push(entry);
      }
      if (pIdStr) {
        if (!pendingMap.has(pIdStr)) pendingMap.set(pIdStr, []);
        pendingMap.get(pIdStr).push(entry);
      }
    });

    const pendingRows = [];

    employees.forEach((emp) => {
      const empIdStr = String(emp._id);
      const saved = savedMap.get(empIdStr);
      const clientRec = clientRecordMap.get(empIdStr);

      const basic = emp.basicSalary || 0;
      const legacyAllowances =
        (emp.fuelAllowance || 0) +
        (emp.foodAllowance || 0) +
        (emp.mobileAllowance || 0) +
        (emp.performanceAllowance || 0) +
        (emp.otherAllowances || 0);

      const allowance = clientRec && clientRec.allowance !== undefined
        ? Number(clientRec.allowance) || 0
        : (saved && saved.allowance !== undefined
            ? saved.allowance
            : (emp.allowance || legacyAllowances));

      const gross = basic + allowance;
      const loanDeduction = clientRec && clientRec.loanDeduction !== undefined
        ? Number(clientRec.loanDeduction) || 0
        : (saved ? (Number(saved.loanDeduction) || 0) : 0);
      const lopDeduction = clientRec && clientRec.lopDeduction !== undefined
        ? Number(clientRec.lopDeduction) || 0
        : (saved ? (Number(saved.lopDeduction) || 0) : 0);
      const otherDeduction = clientRec && clientRec.otherDeduction !== undefined
        ? Number(clientRec.otherDeduction) || 0
        : (saved ? (Number(saved.otherDeduction) || 0) : 0);
      const totalDeduction = loanDeduction + lopDeduction + otherDeduction;
      const netPayable = Math.max(0, gross - totalDeduction);

      const pIdStr = saved ? String(saved._id) : '';
      const rawPending = [
        ...(pendingMap.get(empIdStr) || []),
        ...(pIdStr ? (pendingMap.get(pIdStr) || []) : []),
      ];
      const uniquePending = Array.from(new Map(rawPending.map((e) => [String(e._id), e])).values());
      const pendingPaidAmount = round2(uniquePending.reduce((sum, item) => sum + (item.amount || 0), 0));
      const verifiedPaidAmount = round2(saved?.totalInstallmentsPaid || 0);
      const totalPaidOrPending = round2(verifiedPaidAmount + pendingPaidAmount);
      const remainingPayable = round2(Math.max(0, netPayable - totalPaidOrPending));

      // Strictly exclude already PAID or settled employees
      if (saved?.paymentStatus === 'PAID' || remainingPayable <= 0.01) {
        return;
      }

      const deptName = emp.department || 'General Office';
      if (department && department !== 'ALL' && deptName !== department) {
        return;
      }

      pendingRows.push({
        name: emp.name,
        designation: emp.designation || 'Staff',
        department: deptName,
        finalSalary: netPayable,
        remainingSalary: remainingPayable,
        accountTitle: emp.accountTitle || emp.name,
        ibanNumber: emp.ibanNumber || emp.accountNumber || '—',
        bankName: emp.bankName || 'Cash / Bank',
      });
    });

    // Group by department
    const departmentGroups = {};
    pendingRows.forEach((row) => {
      const dept = row.department;
      if (!departmentGroups[dept]) {
        departmentGroups[dept] = [];
      }
      departmentGroups[dept].push(row);
    });

    const grandRemainingSalary = pendingRows.reduce((sum, r) => sum + r.remainingSalary, 0);
    const logoBase64 = getAssetBase64('logo.png');

    const htmlContent = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>Pending Salary Payout Details - ${formattedTitleDate}</title>
      <style>
        @page { size: A4 portrait; margin: 5mm 6mm 4mm 6mm; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
          font-family: 'Segoe UI', Arial, sans-serif;
          color: #000000;
          background: #ffffff;
          font-size: 13.5px;
          line-height: 1.25;
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-bottom: 2.5px solid #000000;
          padding-bottom: 4px;
          margin-bottom: 6px;
        }
        .header-logo img {
          height: 36px;
          width: auto;
          object-fit: contain;
        }
        .header-company {
          text-align: right;
        }
        .header-company h1 {
          font-size: 18px;
          font-weight: 900;
          color: #000000;
          letter-spacing: 0.5px;
          line-height: 1.1;
        }
        .header-company p {
          font-size: 11px;
          color: #000000;
          font-weight: 600;
          margin-top: 1px;
        }
        .title-banner {
          background: #000000;
          color: #ffffff;
          padding: 6px 10px;
          border-radius: 5px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 6px;
        }
        .title-banner h2 {
          font-size: 15px;
          font-weight: 900;
          letter-spacing: 0.4px;
          text-transform: uppercase;
          line-height: 1.15;
          color: #ffffff;
        }
        .title-banner .meta {
          font-size: 11px;
          color: #ffffff;
          font-weight: 700;
        }
        .summary-cards {
          display: flex;
          gap: 8px;
          margin-bottom: 6px;
        }
        .summary-card {
          flex: 1;
          border: 1.5px solid #000000;
          border-radius: 5px;
          padding: 4px 8px;
          background: #ffffff;
          text-align: center;
        }
        .summary-card.highlight {
          background: #ffffff;
          border: 2px solid #000000;
        }
        .summary-card .lbl {
          font-size: 10px;
          font-weight: 800;
          color: #000000;
          text-transform: uppercase;
          letter-spacing: 0.4px;
        }
        .summary-card .val {
          font-size: 17px;
          font-weight: 900;
          color: #000000;
          line-height: 1.15;
          margin-top: 1px;
          font-family: 'Courier New', monospace;
        }
        .summary-card.highlight .val {
          color: #000000;
        }
        .section-block {
          margin-bottom: 6px;
          page-break-inside: avoid;
        }
        .section-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: #ffffff;
          border: 1px solid #000000;
          border-left: 5px solid #000000;
          padding: 3px 8px;
          border-radius: 4px;
          margin-bottom: 3px;
        }
        .section-header h3 {
          font-size: 12.5px;
          font-weight: 900;
          color: #000000;
          text-transform: uppercase;
          letter-spacing: 0.4px;
        }
        .section-header .badge {
          font-size: 11px;
          font-weight: 800;
          background: #000000;
          color: #ffffff;
          padding: 1px 8px;
          border-radius: 10px;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 2px;
          font-size: 12.5px;
        }
        thead { display: table-header-group; }
        tr { page-break-inside: avoid; }
        th {
          background: #000000;
          color: #ffffff;
          font-weight: 800;
          padding: 3.5px 5px;
          text-align: left;
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.3px;
          border: 1px solid #000000;
        }
        th.center, td.center { text-align: center; }
        th.right, td.right { text-align: right; }
        td {
          padding: 2.5px 5px;
          border: 1px solid #000000;
          color: #000000;
          vertical-align: middle;
          font-size: 12.5px;
          line-height: 1.2;
        }
        tbody tr:nth-child(even) td { background: #fdfdfd; }
        .dept-total-row td {
          background: #f4f4f4 !important;
          font-weight: 900 !important;
          border-top: 2px solid #000000;
          border-bottom: 1.5px solid #000000;
          color: #000000;
          padding: 2.5px 5px;
          font-size: 12px;
        }
        .grand-total-box {
          margin-top: 6px;
          padding: 5px 12px;
          background: #000000;
          color: #ffffff;
          border-radius: 5px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          page-break-inside: avoid;
        }
        .grand-total-box .title {
          font-size: 13px;
          font-weight: 900;
          text-transform: uppercase;
          letter-spacing: 0.4px;
          color: #ffffff;
        }
        .grand-total-box .amount {
          font-size: 19px;
          font-weight: 900;
          font-family: 'Courier New', monospace;
          color: #ffffff;
        }
        .footer-note {
          margin-top: 5px;
          font-size: 9.5px;
          color: #000000;
          font-weight: 600;
          text-align: center;
          border-top: 1px solid #000000;
          padding-top: 3px;
          line-height: 1.3;
        }
        .nowrap { white-space: nowrap; }
        .mono { font-family: 'Courier New', monospace; font-weight: 800; }
        .iban-text {
          font-family: 'Courier New', monospace;
          font-weight: 800;
          font-size: 11.5px;
          letter-spacing: -0.2px;
          white-space: nowrap;
          color: #000000;
        }
      </style>
    </head>
    <body>
      <!-- HEADER -->
      <div class="header">
        <div class="header-logo">
          ${logoBase64
            ? `<img src="${logoBase64}" alt="Pixx Technologies" />`
            : `<div style="font-size:18px;font-weight:900;color:#000000;">PIXX TECHNOLOGIES</div>`
          }
        </div>
        <div class="header-company">
          <h1>PIXX TECHNOLOGIES PAKISTAN</h1>
          <p>Office 4C Chanbeli Block, Bahria Town Lahore &bull; Standalone Staff HR &amp; Payroll</p>
        </div>
      </div>

      <!-- TITLE BANNER -->
      <div class="title-banner">
        <div>
          <h2>Executive Pending Salary Payout Statement</h2>
          <div class="meta">Month: ${formattedTitleDate} &bull; Filter: Strictly Pending Salaries (Paid / Verified Excluded)</div>
        </div>
        <div class="meta" style="text-align:right;">
          Date Generated: ${new Date().toLocaleDateString('en-PK')}<br/>
          Boss Transfer Order
        </div>
      </div>

      <!-- SUMMARY CARDS -->
      <div class="summary-cards">
        <div class="summary-card">
          <div class="lbl">Total Pending Staff</div>
          <div class="val">${pendingRows.length}</div>
        </div>
        <div class="summary-card">
          <div class="lbl">Workplace Offices</div>
          <div class="val">${Object.keys(departmentGroups).length}</div>
        </div>
        <div class="summary-card highlight">
          <div class="lbl">Total Pending Net Payout</div>
          <div class="val">Rs. ${formatPKR(grandRemainingSalary)}</div>
        </div>
      </div>

      <!-- SECTIONS PER WORKPLACE / DEPARTMENT -->
      ${Object.entries(departmentGroups).map(([deptName, emps]) => {
        const subtotal = emps.reduce((sum, e) => sum + e.remainingSalary, 0);
        return `
          <div class="section-block">
            <div class="section-header">
              <h3>Office / Location: ${deptName}</h3>
              <span class="badge">${emps.length} Staff Member${emps.length === 1 ? '' : 's'} &bull; Subtotal: Rs. ${formatPKR(subtotal)}</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th class="center" style="width: 4%;">#</th>
                  <th style="width: 19%;">Employee Name</th>
                  <th style="width: 15%;">Designation</th>
                  <th class="right" style="width: 14%;">Final Salary</th>
                  <th style="width: 16%;">Account Title</th>
                  <th style="width: 22%;">IBAN / Account No</th>
                  <th style="width: 10%;">Bank Name</th>
                </tr>
              </thead>
              <tbody>
                ${emps.map((emp, idx) => `
                  <tr>
                    <td class="center font-bold">${idx + 1}</td>
                    <td><strong>${emp.name}</strong></td>
                    <td style="color:#000000;font-weight:600;">${emp.designation}</td>
                    <td class="right mono nowrap" style="color:#000000;font-weight:900;">Rs. ${formatPKR(emp.remainingSalary)}</td>
                    <td style="color:#000000;">${emp.accountTitle || emp.name}</td>
                    <td class="iban-text">${emp.ibanNumber || '—'}</td>
                    <td style="color:#000000;">${emp.bankName || 'Cash'}</td>
                  </tr>
                `).join('')}
                <tr class="dept-total-row">
                  <td colspan="3" class="right" style="text-transform:uppercase;letter-spacing:0.5px;color:#000000;">Subtotal for ${deptName}:</td>
                  <td class="right mono nowrap" style="color:#000000;font-size:13px;font-weight:900;">Rs. ${formatPKR(subtotal)}</td>
                  <td colspan="3"></td>
                </tr>
              </tbody>
            </table>
          </div>
        `;
      }).join('')}

      <!-- GRAND TOTAL BANNER -->
      <div class="grand-total-box">
        <div class="title">Grand Total Pending Payout (All Workplace Branches)</div>
        <div class="amount">Rs. ${formatPKR(grandRemainingSalary)}</div>
      </div>

      <!-- FOOTER NOTE -->
      <div class="footer-note">
        This document contains strictly unverified and pending staff salaries awaiting disbursement approval. Paid and settled salaries are excluded.<br/>
        Confidential Management Document &bull; Pixx Technologies Pakistan
      </div>

    </body>
    </html>
    `;

    let browser;
    try {
      browser = await launchPuppeteer();
      const page = await browser.newPage();
      await page.setContent(htmlContent, { waitUntil: 'domcontentloaded' });

      const pdfBuffer = await page.pdf({
        format: 'A4',
        landscape: false,
        margin: { top: '5mm', right: '6mm', bottom: '4mm', left: '6mm' },
        printBackground: true,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename=Pending_Salary_Report_Boss_${month}.pdf`);
      return res.status(200).send(pdfBuffer);
    } catch (pdfErr) {
      console.error('[Puppeteer Error] Boss Pending Salary PDF failed:', pdfErr.message);
      return res.status(500).json({
        success: false,
        message: `PDF generation failed: ${pdfErr.message}`,
      });
    } finally {
      if (browser) {
        await browser.close().catch((closeErr) => {
          console.error('[Puppeteer Cleanup Error] Boss Pending Salary PDF:', closeErr.message);
        });
      }
    }
  } catch (error) {
    console.error('[Generate Boss Pending Salary Report PDF Error]:', error);
    return apiError(res, error.message || 'Failed to generate Boss Pending Salary Report PDF.', 500);
  }
};

/**
 * @desc    Get detailed individual Employee Account Ledger (Accruals, Payouts, & Pending Balance)
 * @route   GET /api/staff/payroll/employee-ledger/:employeeId
 * @access  Private
 */
export const getEmployeeLedger = async (req, res) => {
  try {
    const { employeeId } = req.params;

    const employee = await Employee.findById(employeeId).lean();
    if (!employee) {
      return apiError(res, 'Employee record not found.', 404);
    }

    const payrollDocs = await Payroll.find({ employeeId })
      .sort({ payrollMonth: 1, updatedAt: -1, createdAt: -1 })
      .lean();

    // The schema requires one payroll record per employee/month, but older
    // records may predate that unique index. Never show duplicate accruals in
    // the employee statement; retain the most recently updated record so a
    // reversal is reflected instead of an older stale copy.
    const payrollByMonth = new Map();
    for (const payroll of payrollDocs) {
      const existing = payrollByMonth.get(payroll.payrollMonth);
      if (!existing) {
        payrollByMonth.set(payroll.payrollMonth, payroll);
        continue;
      }

      const existingUpdated = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
      const currentUpdated = new Date(payroll.updatedAt || payroll.createdAt || 0).getTime();
      if (currentUpdated > existingUpdated) payrollByMonth.set(payroll.payrollMonth, payroll);
    }

    const uniquePayrollDocs = Array.from(payrollByMonth.values()).sort(
      (a, b) => String(a.payrollMonth).localeCompare(String(b.payrollMonth))
    );

    const paymentTransactionIds = uniquePayrollDocs.flatMap((payroll) => [
      payroll.transactionId,
      ...(Array.isArray(payroll.salaryInstallments)
        ? payroll.salaryInstallments.map((installment) => installment.transactionId)
        : []),
    ]).filter(Boolean);
    const paymentTransactions = paymentTransactionIds.length > 0
      ? await Transaction.find({ _id: { $in: paymentTransactionIds } }, { date: 1 }).lean()
      : [];
    const paymentDateByTransactionId = new Map(
      paymentTransactions.map((transaction) => [transaction._id.toString(), transaction.date])
    );

    const rawLedgerEntries = [];
    let totalAccrued = 0;
    let totalPaid = 0;
    let paymentDatesRequiringCorrection = 0;

    for (const p of uniquePayrollDocs) {
      const netPay = round2(p.netPayable);
      if (netPay <= 0) continue;

      const [yStr, mStr] = p.payrollMonth.split('-');
      const year = parseInt(yStr, 10);
      const monthNum = parseInt(mStr, 10);
      const accrualDate = new Date(Date.UTC(year, monthNum, 0, 23, 59, 59, 999));

      // Correct status label — PARTIAL_PAYMENT must not show as PENDING
      let accrualStatus = 'PENDING';
      if (p.paymentStatus === 'PAID') accrualStatus = 'PAID';
      else if (p.paymentStatus === 'PARTIAL_PAYMENT') accrualStatus = 'PARTIAL';

      // 1. ONE Accrual Entry per salary period (the salary obligation — never duplicated)
      rawLedgerEntries.push({
        date: accrualDate,
        month: p.payrollMonth,
        salaryForMonth: p.payrollMonth,
        paymentMonth: null,
        type: 'SALARY_ACCRUAL',
        voucherNo: `ACCRUAL-${p.payrollMonth}`,
        detail: `Monthly Salary Accrual \u2014 ${p.payrollMonth}${p.loanDeduction > 0 ? ` (Loan Ded: Rs. ${formatPKR(p.loanDeduction)})` : ''}`,
        accruedAmount: netPay,
        paidAmount: 0,
        status: accrualStatus,
        paidFromAccount: '-',
        payrollId: p._id,
        grossSalary: p.grossSalary || 0,
        loanDeduction: p.loanDeduction || 0,
        netPayable: netPay,
        totalInstallmentsPaid: round2(p.totalInstallmentsPaid || 0),
      });

      totalAccrued += netPay;

      // 2. ONE Disbursal Entry PER INSTALLMENT (handles partial payments correctly)
      const installments = Array.isArray(p.salaryInstallments) ? p.salaryInstallments : [];

      if (installments.length > 0) {
        installments.forEach((inst, idx) => {
          const instAmount = round2(inst.amount || 0);
          if (instAmount <= 0) return;

          const linkedTransactionDate = inst.transactionId
            ? paymentDateByTransactionId.get(inst.transactionId.toString())
            : null;
          const instDate = inst.paymentDate || linkedTransactionDate || null;
          const paymentPeriod = getSalaryPaymentPeriod(p.payrollMonth, instDate);
          if (paymentPeriod.requiresPaymentDateCorrection) paymentDatesRequiringCorrection += 1;
          const installmentLabel = installments.length > 1
            ? ` (Installment ${idx + 1}/${installments.length})`
            : '';

          rawLedgerEntries.push({
            date: instDate,
            month: paymentPeriod.paymentMonth,
            salaryForMonth: p.payrollMonth,
            paymentMonth: paymentPeriod.paymentMonth,
            type: 'SALARY_DISBURSAL',
            voucherNo: inst.voucherNo || p.voucherNo || `PAY-${p.payrollMonth}-${idx + 1}`,
            detail: `${paymentPeriod.classification === 'ADVANCE_SALARY' ? 'Advance salary payment' : 'Salary payment'}${installmentLabel} for ${formatSalaryMonth(p.payrollMonth)}${instDate ? '' : ' — payment date correction required'}`,
            accruedAmount: 0,
            paidAmount: instAmount,
            status: 'PAID',
            requiresPaymentDateCorrection: paymentPeriod.requiresPaymentDateCorrection,
            paymentDate: instDate,
            paymentAccount: inst.paidFromAccountName || p.paidFromAccountName || 'Finance Account',
            paidFromAccount: inst.paidFromAccountName || p.paidFromAccountName || 'Finance Account',
            payrollId: p._id,
            paymentMethod: inst.paymentMethod || p.paymentMethod || 'BANK_TRANSFER',
            paidBy: inst.paidBy || '',
          });

          totalPaid += instAmount;
        });
      } else if ((p.paymentStatus === 'PAID' || p.totalInstallmentsPaid > 0) && p.totalInstallmentsPaid > 0) {
        // Fallback: legacy fully-paid record with no installments array populated
        const linkedTransactionDate = p.transactionId
          ? paymentDateByTransactionId.get(p.transactionId.toString())
          : null;
        const payoutDate = p.paymentDate || p.paidDate || linkedTransactionDate || null;
        const paymentPeriod = getSalaryPaymentPeriod(p.payrollMonth, payoutDate);
        if (paymentPeriod.requiresPaymentDateCorrection) paymentDatesRequiringCorrection += 1;
        rawLedgerEntries.push({
          date: payoutDate,
          month: paymentPeriod.paymentMonth,
          salaryForMonth: p.payrollMonth,
          paymentMonth: paymentPeriod.paymentMonth,
          type: 'SALARY_DISBURSAL',
          voucherNo: p.voucherNo || 'PAID',
          detail: `${paymentPeriod.classification === 'ADVANCE_SALARY' ? 'Advance salary' : 'Salary'} for ${formatSalaryMonth(p.payrollMonth)}${payoutDate ? '' : ' — payment date correction required'}`,
          accruedAmount: 0,
          paidAmount: round2(p.totalInstallmentsPaid),
          status: 'PAID',
          requiresPaymentDateCorrection: paymentPeriod.requiresPaymentDateCorrection,
          paymentDate: payoutDate,
          paymentAccount: p.paidFromAccountName || 'Finance Account',
          paidFromAccount: p.paidFromAccountName || 'Finance Account',
          payrollId: p._id,
          paymentMethod: p.paymentMethod || 'BANK_TRANSFER',
        });

        totalPaid += round2(p.totalInstallmentsPaid);
      }
    }

    // 3. Include direct salary vouchers from Transaction ledger and live unverified PendingEntry rows
    //    not already captured in Payroll.salaryInstallments (e.g. direct Vouchers like PT-511-12-26).
    const canQueryModel = (model) => mongoose.connection.readyState === 1 || Boolean(model?.find?.mock);
    const [allEmployees, postedSalaryTxs, pendingSalaryEntries] = await Promise.all([
      canQueryModel(Employee)
        ? Employee.find({}).select('_id name employeeCode designation department').lean()
        : Promise.resolve([employee]),
      canQueryModel(Transaction)
        ? Transaction.find({
            transactionType: 'EXPENSE',
            $nor: [{ status: /^REVERSED$/i }, { status: /^VOID$/i }],
          })
            .populate({
              path: 'categoryId',
              select: 'name type isRentalHead parentCategoryId isMainHead',
              populate: { path: 'parentCategoryId', select: 'name' },
            })
            .populate('drAccountId', 'name type')
            .populate('crAccountId', 'name type')
            .populate('createdBy', 'name')
            .lean()
        : Promise.resolve([]),
      canQueryModel(PendingEntry)
        ? PendingEntry.find({
            status: { $in: ['PENDING_VERIFICATION', 'EDITED'] },
          })
            .populate({
              path: 'categoryId',
              select: 'name type isRentalHead parentCategoryId isMainHead',
              populate: { path: 'parentCategoryId', select: 'name' },
            })
            .populate('drAccountId', 'name type')
            .populate('crAccountId', 'name type')
            .populate('receivingAccountId', 'name type')
            .populate('submittedBy', 'name')
            .lean()
        : Promise.resolve([]),
    ]);

    const externalEntries = buildExternalEmployeeSalaryLedgerEntries({
      employee,
      allEmployees: Array.isArray(allEmployees) && allEmployees.length > 0 ? allEmployees : [employee],
      payrollDocs: uniquePayrollDocs,
      postedTransactions: Array.isArray(postedSalaryTxs) ? postedSalaryTxs : [],
      pendingSalaryEntries: Array.isArray(pendingSalaryEntries) ? pendingSalaryEntries : [],
    });

    let pendingEntryCount = 0;
    let pendingAmount = 0;
    for (const ext of externalEntries) {
      rawLedgerEntries.push(ext);
      if (ext.isPendingVerification) {
        pendingEntryCount += 1;
        pendingAmount = round2(pendingAmount + (ext.paidAmount || 0));
      } else {
        totalPaid += round2(ext.paidAmount || 0);
      }
    }

    // Sort chronologically; on same date, accrual comes before disbursal
    rawLedgerEntries.sort((a, b) => {
      if (!a.date && b.date) return 1;
      if (a.date && !b.date) return -1;
      if (!a.date && !b.date) return 0;
      const dateDiff = new Date(a.date) - new Date(b.date);
      if (dateDiff !== 0) return dateDiff;
      if (a.type === 'SALARY_ACCRUAL' && b.type === 'SALARY_DISBURSAL') return -1;
      if (a.type === 'SALARY_DISBURSAL' && b.type === 'SALARY_ACCRUAL') return 1;
      return 0;
    });

    // Running pending liability balance (posted/verified entries only; unverified rows stay informational)
    let runningPendingBalance = 0;
    const ledger = rawLedgerEntries.map((entry) => {
      if (!entry.isPendingVerification) {
        runningPendingBalance = round2(runningPendingBalance + entry.accruedAmount - entry.paidAmount);
      }
      return {
        ...entry,
        runningPendingBalance: Math.max(0, runningPendingBalance),
      };
    });

    const pendingBalance = Math.max(0, round2(totalAccrued - totalPaid));

    return apiSuccess(
      res,
      {
        employee: {
          _id: employee._id,
          name: employee.name,
          employeeCode: employee.employeeCode,
          designation: employee.designation,
          department: employee.department,
          basicSalary: employee.basicSalary,
          loanBalance: employee.loanBalance || 0,
        },
        summary: {
          totalAccrued: round2(totalAccrued),
          totalPaid: round2(totalPaid),
          pendingBalance,
          pendingEntryCount,
          pendingAmount,
          paymentDatesRequiringCorrection,
        },
        ledger,
      },
      `Employee account ledger fetched for ${employee.name}.`
    );
  } catch (error) {
    console.error('[Get Employee Ledger Error]:', error);
    return apiError(res, error.message || 'Failed to fetch employee ledger.', 500);
  }
};
