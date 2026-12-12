import mongoose from 'mongoose';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import PendingEntry from '../models/PendingEntry.js';
import OtherIncome from '../models/OtherIncome.js';
import OtherIncomeHead from '../models/OtherIncomeHead.js';
import Voucher from '../models/Voucher.js';
import Transaction from '../models/Transaction.js';
import RentReceived from '../models/RentReceived.js';
import RentDue from '../models/RentDue.js';
import RentalAgreement from '../models/RentalAgreement.js';
import Property from '../models/Property.js';
import Tenant from '../models/Tenant.js';
import Category from '../models/Category.js';
import Account from '../models/Account.js';
import Payroll from '../models/Payroll.js';
import Employee from '../models/Employee.js';
import StaffLoan from '../models/StaffLoan.js';
import MonthlyReport from '../models/MonthlyReport.js';
import User from '../models/User.js';
import {
  createTransaction,
  round2,
  suggestNextVoucherNumber,
  syncAccountBalances,
} from '../services/ledgerService.js';
import {
  generateOtherIncomeReceiptNumber,
  getOrCreateOtherIncomeClearingAccount,
} from './otherIncomeController.js';
import { syncRentDueWithCollections } from './rentDueController.js';
import {
  getOrCreateEmployeeSalaryCategory,
  getOrCreateSalaryExpenseAccount,
  getOrCreateSalariesCategory,
} from './payrollController.js';
import { apiSuccess, apiError } from '../utils/apiResponse.js';
import { validateExpenseClassification, isOwnerPersonalCategory } from '../services/expenseClassificationService.js';
import {
  generateReceiptEvidencePDF,
  generateBulkReceiptEvidencePDF,
  generateBulkReceiptEvidenceZIP,
  buildEvidenceDataForEntry,
  sortTransactionsByVoucher,
} from '../services/pdfReportService.js';
import {
  getSalaryPaymentDetail,
  getSalaryPaymentPeriod,
  normalizeBusinessPaymentDate,
  resolveSalaryPaymentDateOnVerification,
  getUtcMonthDateRange,
} from '../services/salaryReportingService.js';
import { recordAuditLog } from '../services/auditService.js';

/**
 * Generate sequential Receipt Number for Rent
 */
const generateReceiptNumber = async (rentMonth) => {
  const cleanMonth = (rentMonth || new Date().toISOString().slice(0, 7)).replace('-', '');
  const prefix = `REC-${cleanMonth}-`;
  const count = await RentReceived.countDocuments({
    receiptNumber: { $regex: `^${prefix}` },
  });
  return `${prefix}${String(count + 1).padStart(4, '0')}`;
};

/**
 * Get or create Transfer category
 */
const getOrCreateTransferCategory = async () => {
  let category = await Category.findOne({ type: 'TRANSFER' });
  if (!category) {
    category = await Category.findOne({ name: /transfer/i });
  }
  if (!category) {
    category = await Category.create({
      name: 'Internal Funds Transfer',
      type: 'TRANSFER',
      isRentalHead: false,
    });
  }
  return category;
};

/**
 * Get or create Rental Income category
 */
const getOrCreateRentalIncomeCategory = async () => {
  let category = await Category.findOne({
    $or: [{ name: /Rental Income/i }, { name: /Rent/i }],
    isRentalHead: true,
  });
  if (!category) {
    category = await Category.findOne({ isRentalHead: true });
  }
  if (!category) {
    category = await Category.create({
      name: 'Rental Income',
      type: 'INCOME',
      isRentalHead: true,
      reportGroup: 'Rent',
      isActive: true,
    });
  }
  return category;
};

/**
 * Get or create Clearing Account
 */
const getOrCreateClearingAccount = async (receivingAccountId) => {
  let clearingAccount = await Account.findOne({
    $or: [
      { name: /Clearing/i },
      { name: /External Parties/i },
      { name: /Tenant Receivable/i },
    ],
    _id: { $ne: receivingAccountId },
  });
  if (!clearingAccount) {
    clearingAccount = await Account.create({
      name: 'External Parties / Rental Clearing',
      accountName: 'External Parties / Rental Clearing',
      type: 'CASH',
      accountType: 'CASH',
      cashHolder: 'Operations Clearing',
      currentBalance: 0,
      openingBalance: 0,
      isActive: true,
      notes: 'System clearing account for counterparty double-entry rent credits',
    });
  }
  return clearingAccount;
};

/**
 * @desc    Get all pending entries with multi-filter & pagination
 * @route   GET /api/verification/pending
 * @access  Private (VERIFICATION_MANAGER, ADMIN, ADMIN_PUBLISHER)
 */
export const getPendingEntries = async (req, res) => {
  try {
    const {
      status,
      entryType,
      submittedBy,
      propertyId,
      tenantId,
      search,
      startDate,
      endDate,
      month,
      page = 1,
      limit = 50,
    } = req.query;

    const andConditions = [];

    if (status && status !== 'ALL') {
      andConditions.push({
        status:
          status === 'PENDING_VERIFICATION'
            ? { $in: ['PENDING_VERIFICATION', 'EDITED'] }
            : status,
      });
    } else if (!status) {
      // Default to unverified / pending entries if no status filter parameter is specified
      andConditions.push({ status: { $in: ['PENDING_VERIFICATION', 'EDITED'] } });
    }

    if (entryType && entryType !== 'ALL') {
      andConditions.push({ entryType });
    }

    if (submittedBy && mongoose.Types.ObjectId.isValid(submittedBy)) andConditions.push({ submittedBy });
    if (propertyId && mongoose.Types.ObjectId.isValid(propertyId)) andConditions.push({ propertyId });
    if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) andConditions.push({ tenantId });

    if (month && /^\d{4}-\d{2}$/.test(month.trim())) {
      const cleanMonth = month.trim();
      const [year, m] = cleanMonth.split('-').map(Number);
      const { startDate: mStart, endDate: mEnd } = getUtcMonthDateRange(year, m);
      andConditions.push({
        $or: [
          { date: { $gte: mStart, $lte: mEnd } },
          { date: null, submittedAt: { $gte: mStart, $lte: mEnd } },
          { date: { $exists: false }, submittedAt: { $gte: mStart, $lte: mEnd } },
          { date: null, submittedAt: null, rentMonth: cleanMonth },
          { date: { $exists: false }, submittedAt: { $exists: false }, rentMonth: cleanMonth },
        ],
      });
    } else if (startDate || endDate) {
      const dCond = {};
      if (startDate) dCond.$gte = new Date(startDate);
      if (endDate) dCond.$lte = new Date(new Date(endDate).setHours(23, 59, 59, 999));
      andConditions.push({
        $or: [{ date: dCond }, { submittedAt: dCond }],
      });
    }

    if (search && search.trim()) {
      const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      andConditions.push({
        $or: [
          { voucherNo: regex },
          { detail: regex },
          { submittedByName: regex },
          { referenceNumber: regex },
        ],
      });
    }

    const query = andConditions.length > 0 ? { $and: andConditions } : {};

    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 50;
    const skip = (pageNum - 1) * limitNum;

    const [entries, total] = await Promise.all([
      PendingEntry.find(query)
        .populate('submittedBy', 'name email role')
        .populate('verifiedBy', 'name email role')
        .populate('rejectedBy', 'name email role')
        .populate('propertyId', 'plazaName location units._id units.unitName units.unitNumber')
        .populate('tenantId', 'fullName phone')
        .populate({
          path: 'agreementId',
          select: 'agreementNumber monthlyRent tenantId',
          populate: { path: 'tenantId', select: 'fullName tenantName name phone' },
        })
        .populate({
          path: 'categoryId',
          select: 'name type isRentalHead parentCategoryId isMainHead',
          populate: { path: 'parentCategoryId', select: 'name' },
        })
        .populate('drAccountId', 'name type currentBalance bankName cashHolder')
        .populate('crAccountId', 'name type currentBalance bankName cashHolder')
        .populate('receivingAccountId', 'name type currentBalance bankName cashHolder')
        .sort({ submittedAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      PendingEntry.countDocuments(query),
    ]);

    const rentEntriesWithoutTenant = entries.filter((entry) => {
      if (entry.entryType !== 'RENT' || entry.tenantId?.fullName || entry.agreementId?.tenantId?.fullName) {
        return false;
      }
      return Boolean(entry.propertyId?._id && entry.unitId);
    });
    if (rentEntriesWithoutTenant.length > 0) {
      const agreementConditions = rentEntriesWithoutTenant.map((entry) => {
        const rentDate = new Date(entry.date || entry.submittedAt || Date.now());
        return {
          propertyId: entry.propertyId._id,
          unitId: entry.unitId,
          startDate: { $lte: rentDate },
          endDate: { $gte: rentDate },
        };
      });
      const unitAgreements = await RentalAgreement.find({ $or: agreementConditions })
        .select('agreementNumber monthlyRent tenantId propertyId unitId startDate endDate')
        .populate('tenantId', 'fullName tenantName name phone')
        .sort({ startDate: -1 })
        .lean();

      rentEntriesWithoutTenant.forEach((entry) => {
        const rentDate = new Date(entry.date || entry.submittedAt || Date.now());
        const agreement = unitAgreements.find((candidate) =>
          candidate.propertyId.toString() === entry.propertyId._id.toString() &&
          candidate.unitId.toString() === entry.unitId.toString() &&
          new Date(candidate.startDate) <= rentDate &&
          new Date(candidate.endDate) >= rentDate
        );
        if (agreement) entry.agreementId = agreement;
      });
    }

    const salaryEntries = entries.filter((entry) => entry.entryType === 'SALARY');
    if (salaryEntries.length > 0) {
      const salaryIds = salaryEntries
        .map((entry) => entry.entryData?.payrollId)
        .filter((id) => id && mongoose.Types.ObjectId.isValid(id));
      const payrollDocs = salaryIds.length > 0
        ? await Payroll.find({ _id: { $in: salaryIds } })
            .select('employeeName employeeId designation department basicSalary allowance allowanceReason grossSalary loanDeduction lopDeduction otherDeduction totalDeduction netPayable totalInstallmentsPaid salaryInstallments paymentStatus')
            .lean()
        : [];
      const payrollMap = new Map(payrollDocs.map((doc) => [doc._id.toString(), doc]));

      // Also look up by employeeId + payrollMonth for any salary entry without payrollId or missing in map
      const missingEntries = salaryEntries.filter((e) => !payrollMap.has(String(e.entryData?.payrollId)));
      if (missingEntries.length > 0) {
        const orConditions = missingEntries
          .map((e) => {
            const empId = e.tenantId || e.entryData?.employeeId || e.entryData?.payrollSnapshot?.employeeId;
            const month = e.rentMonth || e.entryData?.month;
            if (empId && month && mongoose.Types.ObjectId.isValid(empId)) {
              return { employeeId: empId, payrollMonth: month };
            }
            return null;
          })
          .filter(Boolean);
        if (orConditions.length > 0) {
          const extraDocs = await Payroll.find({ $or: orConditions })
            .select('employeeName employeeId designation department basicSalary allowance allowanceReason grossSalary loanDeduction lopDeduction otherDeduction totalDeduction netPayable totalInstallmentsPaid salaryInstallments paymentStatus')
            .lean();
          extraDocs.forEach((doc) => {
            payrollMap.set(doc._id.toString(), doc);
            payrollMap.set(`${doc.employeeId.toString()}_${doc.payrollMonth}`, doc);
          });
        }
      }

      const empIds = salaryEntries
        .map((e) => e.tenantId || e.entryData?.employeeId || e.entryData?.payrollSnapshot?.employeeId)
        .filter((id) => id && mongoose.Types.ObjectId.isValid(id));
      const empDocs = empIds.length > 0
        ? await Employee.find({ _id: { $in: empIds } }).select('name loanBalance designation department').lean()
        : [];
      const empMap = new Map(empDocs.map((e) => [e._id.toString(), e]));

      entries.forEach((entry) => {
        if (entry.entryType !== 'SALARY') return;
        const snapshot = entry.entryData?.payrollSnapshot;
        const pIdStr = String(entry.entryData?.payrollId || '');
        const empId = entry.tenantId || entry.entryData?.employeeId || snapshot?.employeeId;
        const month = entry.rentMonth || entry.entryData?.month;
        const payroll = payrollMap.get(pIdStr) || payrollMap.get(`${String(empId)}_${month}`);
        const emp = empMap.get(String(empId));
        const currentLoanBalance = emp ? (emp.loanBalance || 0) : 0;

        const employeeName = snapshot?.employeeName || payroll?.employeeName || entry.submittedByName || '';
        const designation = snapshot?.designation || payroll?.designation || '';
        const department = snapshot?.department || payroll?.department || '';
        const basicSalary = Number(snapshot?.basicSalary ?? payroll?.basicSalary ?? 0);
        const allowance = Number(snapshot?.allowance ?? payroll?.allowance ?? 0);
        const allowanceReason = snapshot?.allowanceReason || payroll?.allowanceReason || '';
        const grossSalary = Number(snapshot?.grossSalary ?? payroll?.grossSalary ?? 0);
        const loanDed = Number(snapshot?.loanDeduction ?? entry.entryData?.loanDeduction ?? payroll?.loanDeduction ?? 0);
        const lopDed = Number(snapshot?.lopDeduction ?? payroll?.lopDeduction ?? 0);
        const otherDed = Number(snapshot?.otherDeduction ?? payroll?.otherDeduction ?? 0);
        const totalDed = Number(snapshot?.totalDeduction ?? (loanDed + lopDed + otherDed));
        const netPayable = Number(snapshot?.netPayable ?? payroll?.netPayable ?? Math.max(0, grossSalary - totalDed));

        // LIVE alreadyPaid from actual Payroll document in MongoDB
        const alreadyPaid = round2(payroll ? (payroll.totalInstallmentsPaid || 0) : (snapshot?.totalInstallmentsPaid || 0));
        const thisPayout = round2(entry.amount || 0);
        const totalPaidAfterThis = round2(alreadyPaid + thisPayout);
        const remainingAfterThis = Math.max(0, round2(netPayable - totalPaidAfterThis));
        const isFullySettled = (remainingAfterThis <= 0.01);

        entry.salaryDetails = {
          employeeName,
          employeeId: empId,
          designation,
          department,
          basicSalary,
          allowance,
          allowanceReason,
          grossSalary,
          loanDeduction: loanDed,
          lopDeduction: lopDed,
          otherDeduction: otherDed,
          totalDeduction: totalDed,
          netPayable,
          alreadyPaid,
          thisPayout,
          totalPaidAfterThis,
          remainingAfterThis,
          remainingPayable: remainingAfterThis, // for compatibility
          isFullySettled,
          paymentStatus: payroll?.paymentStatus || snapshot?.paymentStatus || 'PENDING_PAYMENT',
          installments: payroll?.salaryInstallments || snapshot?.salaryInstallments || [],
          currentLoanBalance,
        };
      });
    }

    entries.forEach((entry) => {
      if (entry.submittedByName === 'Sarfraz') entry.submittedByName = 'Sarfraz Khan';
    });

    return apiSuccess(
      res,
      {
        entries,
        pagination: {
          total,
          page: pageNum,
          pages: Math.ceil(total / limitNum),
          limit: limitNum,
        },
      },
      `Retrieved ${entries.length} pending entries.`
    );
  } catch (error) {
    console.error('[Get Pending Entries Error]:', error);
    return apiError(res, error.message || 'Failed to fetch pending entries.', 500);
  }
};

/**
 * @desc    Get verification summary counts and KPIs
 * @route   GET /api/verification/summary
 * @access  Private (VERIFICATION_MANAGER, ADMIN, ADMIN_PUBLISHER)
 */
export const getVerificationSummary = async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [
      pendingRentCount,
      pendingExpenseCount,
      pendingTransferCount,
      pendingOtherIncomeCount,
      totalPendingCount,
      submittedTodayCount,
      submittedBySarfrazCount,
      recentlyVerifiedCount,
      recentlyRejectedCount,
    ] = await Promise.all([
      PendingEntry.countDocuments({ status: { $in: ['PENDING_VERIFICATION', 'EDITED'] }, entryType: 'RENT' }),
      PendingEntry.countDocuments({ status: { $in: ['PENDING_VERIFICATION', 'EDITED'] }, entryType: 'EXPENSE' }),
      PendingEntry.countDocuments({ status: { $in: ['PENDING_VERIFICATION', 'EDITED'] }, entryType: 'TRANSFER' }),
      PendingEntry.countDocuments({ status: { $in: ['PENDING_VERIFICATION', 'EDITED'] }, entryType: 'OTHER_INCOME' }),
      PendingEntry.countDocuments({ status: { $in: ['PENDING_VERIFICATION', 'EDITED'] } }),
      PendingEntry.countDocuments({ submittedAt: { $gte: today } }),
      PendingEntry.countDocuments({
        $or: [
          { submittedByName: { $regex: /Sarfraz|entry/i } },
        ],
      }),
      PendingEntry.countDocuments({ status: 'VERIFIED', verifiedAt: { $gte: sevenDaysAgo } }),
      PendingEntry.countDocuments({ status: 'REJECTED', rejectedAt: { $gte: sevenDaysAgo } }),
    ]);

    return apiSuccess(
      res,
      {
        pendingRentCount,
        pendingExpenseCount,
        pendingTransferCount,
        pendingOtherIncomeCount,
        totalPendingCount,
        submittedTodayCount,
        submittedBySarfrazCount,
        recentlyVerifiedCount,
        recentlyRejectedCount,
      },
      'Verification summary KPIs calculated.'
    );
  } catch (error) {
    console.error('[Get Verification Summary Error]:', error);
    return apiError(res, error.message || 'Failed to calculate verification summary.', 500);
  }
};

/**
 * @desc    Get entries submitted by logged-in Data Entry user
 * @route   GET /api/verification/my-submissions
 * @access  Private (Authenticated)
 */
export const getMySubmissions = async (req, res) => {
  try {
    const query = {
      $or: [
        { submittedBy: req.user._id },
        { status: { $in: ['PENDING_VERIFICATION', 'EDITED'] } },
      ],
    };

    const entries = await PendingEntry.find(query)
      .populate('submittedBy', 'name email role')
      .populate('propertyId', 'plazaName propertyName units._id units.unitName units.unitNumber')
      .populate('tenantId', 'fullName')
      .populate({
        path: 'categoryId',
        select: 'name parentCategoryId isMainHead',
        populate: { path: 'parentCategoryId', select: 'name' },
      })
      .populate('drAccountId', 'name')
      .populate('crAccountId', 'name')
      .populate('receivingAccountId', 'name')
      .sort({ submittedAt: -1 })
      .limit(req.query.limit ? parseInt(req.query.limit, 10) : 500)
      .lean();

    entries.forEach((entry) => {
      if (entry.submittedByName === 'Sarfraz') entry.submittedByName = 'Sarfraz Khan';
    });

    return apiSuccess(res, entries, `Found ${entries.length} submissions.`);
  } catch (error) {
    console.error('[Get My Submissions Error]:', error);
    return apiError(res, error.message || 'Failed to retrieve your submissions.', 500);
  }
};

/**
 * @desc    Get single pending entry by ID
 * @route   GET /api/verification/:id
 * @access  Private (Authenticated)
 */
export const getPendingEntryById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return apiError(res, 'Invalid pending entry ID.', 400);
    }

    const entry = await PendingEntry.findById(id)
      .populate('submittedBy', 'name email role')
      .populate('verifiedBy', 'name email role')
      .populate('rejectedBy', 'name email role')
      .populate('propertyId', 'plazaName propertyName location units._id units.unitName units.unitNumber')
      .populate('tenantId', 'fullName phone')
      .populate({
        path: 'agreementId',
        select: 'agreementNumber monthlyRent tenantId',
        populate: { path: 'tenantId', select: 'fullName tenantName name phone' },
      })
      .populate({
        path: 'categoryId',
        select: 'name type isRentalHead parentCategoryId isMainHead',
        populate: { path: 'parentCategoryId', select: 'name' },
      })
      .populate('drAccountId', 'name type currentBalance bankName cashHolder')
      .populate('crAccountId', 'name type currentBalance bankName cashHolder')
      .populate('receivingAccountId', 'name type currentBalance bankName cashHolder')
      .lean();

    if (!entry) {
      return apiError(res, 'Pending entry not found.', 404);
    }

    return apiSuccess(res, entry, 'Pending entry details retrieved.');
  } catch (error) {
    console.error('[Get Pending Entry Detail Error]:', error);
    return apiError(res, error.message || 'Failed to retrieve pending entry details.', 500);
  }
};

/**
 * @desc    Edit a pending entry before verification
 * @route   PUT /api/verification/:id
 * @access  Private (VERIFICATION_MANAGER, ADMIN, ADMIN_PUBLISHER)
 */
export const updatePendingEntry = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return apiError(res, 'Invalid entry ID.', 400);
    }

    let entry = await PendingEntry.findById(id);
    if (!entry) {
      entry = await PendingEntry.findOne({
        $or: [
          { postedTransactionId: id },
          { _id: id },
        ],
      });
    }
    if (!entry) {
      const tx = await Transaction.findById(id);
      if (tx) {
        if (tx.sourceId) entry = await PendingEntry.findById(tx.sourceId);
        if (!entry && tx.voucherNo) entry = await PendingEntry.findOne({ voucherNo: tx.voucherNo });
      }
    }
    if (!entry) {
      const tx = await Transaction.findById(id);
      if (tx) {
        const { updateTransactionMaster } = await import('./adminController.js');
        return updateTransactionMaster(req, res);
      }
      return apiError(res, 'Pending entry not found.', 404);
    }

    const canEditVerified = ['ADMIN', 'ADMIN_PUBLISHER', 'VERIFIER', 'VERIFICATION_MANAGER'].includes(req.user?.role);
    if (entry.status === 'VERIFIED') {
      if (!canEditVerified) {
        return apiError(
          res,
          'Cannot edit an entry that has already been verified and posted. Only administrators and verifiers can edit verified entries directly.',
          403
        );
      }
      // Period lock check: Prevent editing if the period is locked by a published monthly report
      const checkDate = entry.date || new Date();
      const d = new Date(checkDate);
      const periodMonth = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const isLocked = await MonthlyReport.findOne({ month: periodMonth, status: 'PUBLISHED' }).lean();
      if (isLocked) {
        return apiError(
          res,
          `Financial period ${periodMonth} is officially PUBLISHED and locked. Verified entries in this period cannot be modified.`,
          403
        );
      }
    }

    const wasVerified = entry.status === 'VERIFIED';
    const oldVoucherNo = entry.voucherNo;
    const oldDate = entry.date;
    const oldRentMonth = entry.rentMonth;
    const oldDrId = entry.drAccountId?.toString();
    const oldCrId = entry.crAccountId?.toString();
    const oldRecAccId = entry.receivingAccountId?.toString();

    const previousSnapshot = {
      amount: entry.amount,
      date: entry.date,
      rentMonth: entry.rentMonth,
      detail: entry.detail,
      expenseClassification: entry.expenseClassification,
      attachments: entry.attachments || [],
      propertyId: entry.propertyId,
      unitId: entry.unitId,
      tenantId: entry.tenantId,
      categoryId: entry.categoryId,
      drAccountId: entry.drAccountId,
      crAccountId: entry.crAccountId,
      receivingAccountId: entry.receivingAccountId,
      entryData: entry.entryData,
    };

    const updates = req.body;
    if (updates.amount !== undefined) entry.amount = round2(Number(updates.amount));
    if (updates.date || updates.paymentDate) {
      const normalized = normalizeBusinessPaymentDate(updates.date || updates.paymentDate);
      entry.date = normalized;
      if (entry.entryData) {
        entry.entryData.paymentDate = normalized;
        entry.markModified('entryData');
      }
    }
    if (updates.rentMonth) entry.rentMonth = updates.rentMonth;
    if (updates.detail !== undefined) entry.detail = updates.detail.trim();
    if (updates.voucherNo !== undefined) entry.voucherNo = updates.voucherNo.trim();
    if (entry.entryType === 'RENT' && updates.propertyId !== undefined) {
      if (!mongoose.Types.ObjectId.isValid(updates.propertyId)) {
        return apiError(res, 'A valid property is required for rent entries.', 400);
      }
      entry.propertyId = updates.propertyId;
    } else if (entry.entryType !== 'RENT' && updates.propertyId !== undefined) {
      entry.propertyId = updates.propertyId || null;
    }
    if (entry.entryType === 'RENT' && updates.unitId !== undefined) {
      if (!mongoose.Types.ObjectId.isValid(updates.unitId)) {
        return apiError(res, 'A valid unit is required for rent entries.', 400);
      }
      entry.unitId = updates.unitId;
    } else if (entry.entryType !== 'RENT' && updates.unitId !== undefined) {
      entry.unitId = updates.unitId || null;
    }
    if (updates.attachments !== undefined) {
      entry.attachments = updates.attachments || [];
      if (entry.entryData) {
        entry.entryData.attachments = entry.attachments;
        entry.markModified('entryData');
      }
    }
    if (updates.expenseClassification !== undefined) {
      entry.expenseClassification = updates.expenseClassification || null;
    }
    if (updates.tenantId) entry.tenantId = updates.tenantId;
    if (updates.categoryId) entry.categoryId = updates.categoryId;
    if (updates.drAccountId) entry.drAccountId = updates.drAccountId;
    if (updates.crAccountId) entry.crAccountId = updates.crAccountId;
    if (updates.receivingAccountId) entry.receivingAccountId = updates.receivingAccountId;
    if (entry.entryType === 'OTHER_INCOME') {
      if (updates.referenceNumber !== undefined) entry.referenceNumber = updates.referenceNumber.trim();
      entry.entryData = {
        ...entry.entryData,
        ...(updates.receivedFrom !== undefined ? { receivedFrom: updates.receivedFrom.trim() } : {}),
        ...(updates.description !== undefined ? { description: updates.description.trim() } : {}),
        ...(updates.referenceNumber !== undefined ? { referenceNumber: updates.referenceNumber.trim() } : {}),
      };
      entry.markModified('entryData');
    }

    const paidFromAcc = updates.paidFromAccountId || updates.crAccountId;
    if (paidFromAcc) {
      entry.crAccountId = paidFromAcc;
      if (entry.entryType === 'SALARY') {
        entry.receivingAccountId = paidFromAcc;
        if (!entry.entryData) entry.entryData = {};
        entry.entryData.paidFromAccountId = paidFromAcc;
        entry.markModified('entryData');
      }
    }

    if (entry.entryType === 'EXPENSE') {
      const classification = await validateExpenseClassification({
        expenseClassification: entry.expenseClassification,
        expenseScope: updates.expenseScope,
        propertyExpenseType: updates.propertyExpenseType,
        propertyId: entry.propertyId,
        unitId: entry.unitId,
      });
      entry.expenseClassification = classification.expenseClassification;
      entry.propertyId = classification.propertyId;
      entry.unitId = classification.unitId;
    } else if (entry.entryType === 'OTHER_INCOME') {
      let incomeHead = null;
      if (updates.incomeHeadId) {
        incomeHead = await OtherIncomeHead.findById(updates.incomeHeadId).lean();
        if (!incomeHead) {
          return apiError(res, 'Selected Other Income head was not found.', 400);
        }
        let category = await Category.findOne({ name: incomeHead.name, type: 'INCOME' });
        if (!category) {
          category = await Category.create({
            name: incomeHead.name,
            type: 'INCOME',
            isRentalHead: false,
          });
        }
        entry.categoryId = category._id;
      } else if (updates.categoryId) {
        const category = await Category.findById(entry.categoryId).select('name type').lean();
        if (!category || category.type !== 'INCOME') {
          return apiError(res, 'Select a valid Other Income head.', 400);
        }
        incomeHead = await OtherIncomeHead.findOne({ name: category.name }).lean();
        if (!incomeHead) {
          return apiError(res, 'The selected category is not a configured Other Income head.', 400);
        }
      }

      if (incomeHead) {
        entry.entryData = {
          ...entry.entryData,
          incomeHeadId: incomeHead._id,
          headName: incomeHead.name,
        };
        entry.markModified('entryData');
      }

      if (entry.unitId && entry.propertyId) {
        const property = await Property.findById(entry.propertyId).select('units._id').lean();
        const unitExists = property?.units?.some((unit) => String(unit._id) === String(entry.unitId));
        if (!unitExists) {
          return apiError(res, 'The selected unit does not belong to the selected property.', 400);
        }
      }
    } else if (entry.entryType === 'RENT' && (updates.propertyId !== undefined || updates.unitId !== undefined)) {
      if (!entry.propertyId || !entry.unitId) {
        return apiError(res, 'A property and unit are required for rent entries.', 400);
      }

      const property = await Property.findById(entry.propertyId).select('units._id').lean();
      const unitExists = property?.units?.some((unit) => String(unit._id) === String(entry.unitId));
      if (!unitExists) {
        return apiError(res, 'The selected unit does not belong to the selected property.', 400);
      }

      const locationChanged =
        String(previousSnapshot.propertyId || '') !== String(entry.propertyId) ||
        String(previousSnapshot.unitId || '') !== String(entry.unitId);

      const rentDate = entry.date || new Date();
      const matchingAgreement = await RentalAgreement.findOne({
        propertyId: entry.propertyId,
        unitId: entry.unitId,
        startDate: { $lte: rentDate },
        endDate: { $gte: rentDate },
      })
        .select('_id tenantId')
        .sort({ startDate: -1 })
        .lean();

      if (locationChanged || matchingAgreement) {
        entry.agreementId = matchingAgreement?._id || null;
        entry.tenantId = matchingAgreement?.tenantId || null;
        if (entry.entryData?.tenant) entry.entryData.tenant = null;
      }
      if (!entry.entryData) entry.entryData = {};
      entry.entryData.propertyId = entry.propertyId;
      entry.entryData.unitId = entry.unitId;
      entry.markModified('entryData');
    } else if (entry.entryType === 'SALARY') {
      const grossSalary = updates.grossSalary !== undefined ? round2(Number(updates.grossSalary)) : undefined;
      const allowance = updates.allowance !== undefined ? round2(Number(updates.allowance)) : undefined;
      const allowanceReason = updates.allowanceReason !== undefined ? String(updates.allowanceReason).trim() : undefined;
      const loanDeduction = updates.loanDeduction !== undefined ? round2(Number(updates.loanDeduction)) : undefined;
      const lopDeduction = updates.lopDeduction !== undefined ? round2(Number(updates.lopDeduction)) : undefined;
      const otherDeduction = updates.otherDeduction !== undefined ? round2(Number(updates.otherDeduction)) : undefined;
      if (allowance !== undefined && (!Number.isFinite(allowance) || allowance < 0)) {
        return apiError(res, 'Allowance must be a non-negative number.', 400);
      }

      const payrollId = entry.entryData?.payrollId;
      const employeeId = entry.tenantId || entry.entryData?.employeeId;
      const month = entry.rentMonth || entry.entryData?.month;
      let pDoc = null;
      if (payrollId && mongoose.Types.ObjectId.isValid(payrollId)) {
        pDoc = await Payroll.findById(payrollId);
      }
      if (!pDoc && employeeId && month) {
        pDoc = await Payroll.findOne({ employeeId, payrollMonth: month });
      }

      const snapshot = entry.entryData?.payrollSnapshot || {};
      const currentAllowance = Number(snapshot.allowance ?? pDoc?.allowance ?? 0);
      const savedGross = Number(snapshot.grossSalary ?? pDoc?.grossSalary ?? entry.amount ?? 0);
      const updatedGrossSalary = grossSalary !== undefined
        ? grossSalary
        : allowance !== undefined
          ? round2(Math.max(0, savedGross + allowance - currentAllowance))
          : undefined;
      const currentGross = updatedGrossSalary !== undefined ? updatedGrossSalary : savedGross;
      const currentLoan = loanDeduction !== undefined ? loanDeduction : Number(entry.entryData?.loanDeduction ?? entry.entryData?.payrollSnapshot?.loanDeduction ?? 0);
      const currentLop = lopDeduction !== undefined ? lopDeduction : Number(entry.entryData?.payrollSnapshot?.lopDeduction ?? 0);
      const currentOther = otherDeduction !== undefined ? otherDeduction : Number(entry.entryData?.payrollSnapshot?.otherDeduction ?? 0);

      const totalDed = round2(currentLoan + currentLop + currentOther);
      const calculatedNetPayable = round2(Math.max(0, currentGross - totalDed));
      const netPayable = updates.netPayable !== undefined ? round2(Number(updates.netPayable)) : calculatedNetPayable;

      if (!entry.entryData) entry.entryData = {};
      if (!entry.entryData.payrollSnapshot) entry.entryData.payrollSnapshot = {};

      if (updatedGrossSalary !== undefined) entry.entryData.payrollSnapshot.grossSalary = updatedGrossSalary;
      if (allowance !== undefined) entry.entryData.payrollSnapshot.allowance = allowance;
      if (allowanceReason !== undefined) entry.entryData.payrollSnapshot.allowanceReason = allowanceReason;
      if (loanDeduction !== undefined) {
        entry.entryData.loanDeduction = loanDeduction;
        entry.entryData.payrollSnapshot.loanDeduction = loanDeduction;
      }
      if (lopDeduction !== undefined) entry.entryData.payrollSnapshot.lopDeduction = lopDeduction;
      if (otherDeduction !== undefined) entry.entryData.payrollSnapshot.otherDeduction = otherDeduction;
      entry.entryData.payrollSnapshot.totalDeduction = totalDed;
      entry.entryData.payrollSnapshot.netPayable = netPayable;
      entry.markModified('entryData');

      if (updates.amount !== undefined) {
        entry.amount = round2(Number(updates.amount));
      }

      if (pDoc) {
        if (paidFromAcc && mongoose.Types.ObjectId.isValid(paidFromAcc)) {
          const accObj = await Account.findById(paidFromAcc).select('name');
          if (accObj) {
            pDoc.paidFromAccountId = accObj._id;
            pDoc.paidFromAccountName = accObj.name;
          }
        }
        if (updatedGrossSalary !== undefined) pDoc.grossSalary = updatedGrossSalary;
        if (allowance !== undefined) pDoc.allowance = allowance;
        if (allowanceReason !== undefined) pDoc.allowanceReason = allowanceReason;
        if (loanDeduction !== undefined) pDoc.loanDeduction = loanDeduction;
        if (lopDeduction !== undefined) pDoc.lopDeduction = lopDeduction;
        if (otherDeduction !== undefined) pDoc.otherDeduction = otherDeduction;
        pDoc.totalDeduction = totalDed;
        pDoc.netPayable = netPayable;
        await pDoc.save();
      }
    }

    if (wasVerified) {
      entry.status = 'VERIFIED';
      entry.isEdited = true;
      entry.editedBy = req.user._id;
      entry.editedByName = req.user.name;
      entry.editedAt = new Date();
      entry.auditLog.push({
        action: 'EDITED_AFTER_VERIFICATION',
        performedBy: req.user.name,
        performedById: req.user._id,
        timestamp: new Date(),
        notes: updates.editNotes || 'Verified entry modified directly by Admin',
        changes: { previous: previousSnapshot, updated: updates },
      });
    } else {
      entry.status = 'EDITED';
      entry.isEdited = true;
      entry.editedBy = req.user._id;
      entry.editedByName = req.user.name;
      entry.editedAt = new Date();
      entry.auditLog.push({
        action: 'EDITED',
        performedBy: req.user.name,
        performedById: req.user._id,
        timestamp: new Date(),
        notes: updates.editNotes || 'Information modified prior to approval',
        changes: { previous: previousSnapshot, updated: updates },
      });
    }

    await entry.save();

    if (wasVerified) {
      // Find associated Transaction in Central Ledger
      let tx = null;
      if (entry.postedTransactionId) {
        tx = await Transaction.findById(entry.postedTransactionId);
      }
      if (!tx && entry.voucherNo) {
        tx = await Transaction.findOne({ voucherNo: entry.voucherNo });
      }
      if (!tx && oldVoucherNo) {
        tx = await Transaction.findOne({ voucherNo: oldVoucherNo });
      }
      if (!tx) {
        tx = await Transaction.findOne({ sourceId: entry._id });
      }

      const affectedAccountIds = new Set([
        oldDrId,
        oldCrId,
        oldRecAccId,
        entry.drAccountId?.toString(),
        entry.crAccountId?.toString(),
        entry.receivingAccountId?.toString(),
      ]);

      if (tx) {
        if (tx.drAccountId) affectedAccountIds.add(tx.drAccountId.toString());
        if (tx.crAccountId) affectedAccountIds.add(tx.crAccountId.toString());

        tx.date = normalizeBusinessPaymentDate(entry.date);
        tx.voucherNo = entry.voucherNo;
        tx.detail = entry.detail;
        tx.amount = entry.amount;
        if (entry.drAccountId) tx.drAccountId = entry.drAccountId;
        if (entry.crAccountId) tx.crAccountId = entry.crAccountId;
        if (entry.categoryId) tx.categoryId = entry.categoryId;
        tx.propertyId = entry.propertyId || null;
        tx.unitId = entry.unitId || null;
        if (entry.rentMonth) tx.rentMonth = entry.rentMonth;
        if (entry.expenseClassification) tx.expenseClassification = entry.expenseClassification;
        if (entry.attachments) tx.attachments = entry.attachments;

        if (tx.categoryId) {
          const catDoc = await Category.findById(tx.categoryId).populate('parentCategoryId', 'name excludeFromReports').lean();
          const parentDoc = catDoc?.parentCategoryId && typeof catDoc.parentCategoryId === 'object' ? catDoc.parentCategoryId : null;
          if (isOwnerPersonalCategory(catDoc) || (parentDoc && isOwnerPersonalCategory(parentDoc))) {
            tx.reportCategory = 'Owner Personal';
            tx.sourceModule = 'OWNER_PERSONAL';
          } else if (tx.reportCategory === 'Owner Personal') {
            tx.reportCategory = 'Payments';
            tx.sourceModule = 'EXPENSE';
          }
        }

        if (tx.drAccountId) affectedAccountIds.add(tx.drAccountId.toString());
        if (tx.crAccountId) affectedAccountIds.add(tx.crAccountId.toString());

        await tx.save();
      }

      // 1. Rent Received & Due Synchronization
      const isRent = entry.entryType === 'RENT' || tx?.reportCategory === 'Rent' || tx?.sourceModule === 'RENT_RECEIVED';
      if (isRent) {
        const rentRec = await RentReceived.findOne({
          $or: [
            ...(entry.postedRentReceivedId ? [{ _id: entry.postedRentReceivedId }] : []),
            ...(tx ? [{ transactionId: tx._id }] : []),
            { voucherNo: entry.voucherNo },
            { receiptNumber: entry.voucherNo },
            ...(oldVoucherNo ? [{ voucherNo: oldVoucherNo }, { receiptNumber: oldVoucherNo }] : []),
          ],
        });

        if (rentRec) {
          if (rentRec.receivingAccountId) affectedAccountIds.add(rentRec.receivingAccountId.toString());
          rentRec.receiptDate = normalizeBusinessPaymentDate(entry.date);
          rentRec.amount = entry.amount;
          rentRec.receiptNumber = entry.voucherNo;
          rentRec.voucherNo = entry.voucherNo;
          rentRec.rentMonth = entry.rentMonth;
          rentRec.propertyId = entry.propertyId || null;
          rentRec.unitId = entry.unitId || null;
          if (entry.tenantId) rentRec.tenantId = entry.tenantId;
          if (entry.agreementId) rentRec.agreementId = entry.agreementId;
          const recAcc = entry.receivingAccountId || entry.drAccountId;
          if (recAcc) rentRec.receivingAccountId = recAcc;
          rentRec.description = entry.detail;
          if (entry.attachments) rentRec.attachments = entry.attachments;
          if (rentRec.receivingAccountId) affectedAccountIds.add(rentRec.receivingAccountId.toString());
          await rentRec.save();
        }

        const currentMonth = entry.rentMonth || oldRentMonth;
        if (currentMonth) {
          await syncRentDueWithCollections({
            rentMonth: currentMonth,
            agreementId: entry.agreementId || rentRec?.agreementId || undefined,
            unitId: entry.unitId || rentRec?.unitId || undefined,
          });
          if (oldRentMonth && oldRentMonth !== currentMonth) {
            await syncRentDueWithCollections({
              rentMonth: oldRentMonth,
              agreementId: entry.agreementId || rentRec?.agreementId || undefined,
              unitId: entry.unitId || rentRec?.unitId || undefined,
            });
          }
        }
      }

      // 2. Salary Payout Synchronization
      const isSalary = entry.entryType === 'SALARY' || tx?.sourceModule === 'SALARY';
      if (isSalary) {
        const payrollId = entry.entryData?.payrollId || tx?.sourceId;
        const employeeId = entry.tenantId || entry.entryData?.employeeId;
        const month = entry.rentMonth || entry.entryData?.month;

        let pDoc = null;
        if (payrollId && mongoose.Types.ObjectId.isValid(payrollId)) {
          pDoc = await Payroll.findById(payrollId);
        }
        if (!pDoc && employeeId && month) {
          pDoc = await Payroll.findOne({ employeeId, payrollMonth: month });
        }

        if (pDoc) {
          if (Array.isArray(pDoc.salaryInstallments)) {
            const inst = pDoc.salaryInstallments.find((i) =>
              (tx?._id && i.transactionId?.toString() === tx._id.toString()) ||
              (entry.voucherNo && i.voucherNo === entry.voucherNo) ||
              (oldVoucherNo && i.voucherNo === oldVoucherNo)
            );
            if (inst) {
              inst.amount = entry.amount;
              inst.paymentDate = normalizeBusinessPaymentDate(entry.date);
              inst.voucherNo = entry.voucherNo;
              if (entry.crAccountId) {
                inst.paidFromAccountId = entry.crAccountId;
                const acc = await Account.findById(entry.crAccountId).select('name').lean();
                if (acc) inst.paidFromAccountName = acc.name;
              }
              inst.notes = entry.detail;
            }
            const newTotalPaid = round2(
              pDoc.salaryInstallments.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
            );
            pDoc.totalInstallmentsPaid = newTotalPaid;
            pDoc.status = newTotalPaid >= pDoc.netPayable ? 'PAID' : 'FINALIZED';
            pDoc.paymentStatus = newTotalPaid >= pDoc.netPayable ? 'PAID' : newTotalPaid > 0 ? 'PARTIAL_PAYMENT' : 'PENDING_PAYMENT';
            if (entry.crAccountId) {
              pDoc.paidFromAccountId = entry.crAccountId;
              const acc = await Account.findById(entry.crAccountId).select('name').lean();
              if (acc) pDoc.paidFromAccountName = acc.name;
            }
            pDoc.voucherNo = entry.voucherNo;
            pDoc.paymentDate = normalizeBusinessPaymentDate(entry.date);
            pDoc.paidDate = normalizeBusinessPaymentDate(entry.date);
            await pDoc.save();
          }
        }
      }

      // 3. Other Income Synchronization
      const isOtherIncome = entry.entryType === 'OTHER_INCOME' || tx?.sourceModule === 'OTHER_INCOME' || tx?.reportCategory === 'Other Income';
      if (isOtherIncome) {
        const otherIncomeRecordId = entry.entryData?.otherIncomeRecordId;
        const category = await Category.findById(entry.categoryId).select('name').lean();
        const oiRec = await OtherIncome.findOne({
          $or: [
            ...(otherIncomeRecordId ? [{ _id: otherIncomeRecordId }] : []),
            ...(tx ? [{ transactionId: tx._id }] : []),
            { voucherNo: entry.voucherNo },
            ...(oldVoucherNo ? [{ voucherNo: oldVoucherNo }] : []),
          ],
        });

        if (oiRec) {
          if (oiRec.receivingAccountId) affectedAccountIds.add(oiRec.receivingAccountId.toString());
          oiRec.receiptDate = normalizeBusinessPaymentDate(entry.date);
          oiRec.amount = entry.amount;
          oiRec.voucherNo = entry.voucherNo;
          oiRec.headName = category?.name || oiRec.headName || 'Other Income';
          if (entry.entryData?.incomeHeadId) oiRec.incomeHeadId = entry.entryData.incomeHeadId;
          const recAcc = entry.receivingAccountId || entry.drAccountId;
          if (recAcc) oiRec.receivingAccountId = recAcc;
          oiRec.propertyId = entry.propertyId || null;
          oiRec.unitId = entry.unitId || null;
          oiRec.receivedFrom = entry.entryData?.receivedFrom || oiRec.receivedFrom || '';
          oiRec.referenceNumber = entry.referenceNumber || oiRec.referenceNumber || '';
          oiRec.transactionDetail = entry.detail;
          oiRec.description = entry.entryData?.description || oiRec.description || '';
          if (entry.attachments) oiRec.attachments = entry.attachments;
          oiRec.updatedBy = req.user?._id;
          if (oiRec.receivingAccountId) affectedAccountIds.add(oiRec.receivingAccountId.toString());
          await oiRec.save();
        }
      }

      // 4. Atomic balance recalculation for all affected accounts
      const finalAffectedAccs = Array.from(affectedAccountIds).filter(Boolean);
      if (finalAffectedAccs.length > 0) {
        await syncAccountBalances(finalAffectedAccs);
      }
    } else {
      if (entry.entryType === 'OTHER_INCOME' && entry.entryData?.otherIncomeRecordId) {
        const category = await Category.findById(entry.categoryId).select('name').lean();
        await OtherIncome.findByIdAndUpdate(entry.entryData.otherIncomeRecordId, {
          receiptDate: entry.date,
          headName: category?.name || 'Other Income',
          incomeHeadId: entry.entryData.incomeHeadId,
          amount: entry.amount,
          receivingAccountId: entry.receivingAccountId || entry.drAccountId,
          propertyId: entry.propertyId || null,
          unitId: entry.unitId || null,
          receivedFrom: entry.entryData?.receivedFrom || '',
          referenceNumber: entry.referenceNumber || '',
          transactionDetail: entry.detail,
          description: entry.entryData?.description || '',
          attachments: entry.attachments || [],
          updatedBy: req.user?._id,
        });
      }
    }

    const populated = await PendingEntry.findById(entry._id)
      .populate('propertyId', 'plazaName propertyName units._id units.unitName units.unitNumber')
      .populate('tenantId', 'fullName tenantName name')
      .populate({
        path: 'agreementId',
        select: 'agreementNumber monthlyRent tenantId',
        populate: { path: 'tenantId', select: 'fullName tenantName name phone' },
      })
      .populate({
        path: 'categoryId',
        select: 'name parentCategoryId isMainHead',
        populate: { path: 'parentCategoryId', select: 'name' },
      })
      .populate('drAccountId', 'name')
      .populate('crAccountId', 'name')
      .populate('receivingAccountId', 'name')
      .lean();

    await recordAuditLog({
      req,
      userId: req.user._id,
      userName: req.user.name,
      userEmail: req.user.email,
      userRole: req.user.role,
      action: 'UPDATE',
      module: entry.entryType || 'EXPENSE',
      recordType: 'PendingEntry',
      recordId: entry._id,
      status: 'SUCCESS',
      description: `${req.user.name} updated voucher #${entry.voucherNo} for Rs. ${entry.amount.toLocaleString()}.`,
      changes: { previous: previousSnapshot, updated: updates },
    });

    return apiSuccess(res, populated, 'Pending entry updated successfully.');
  } catch (error) {
    console.error('[Update Pending Entry Error]:', error);
    return apiError(res, error.message || 'Failed to update pending entry.', 400);
  }
};

/**
 * @desc    Verify and officially post a pending entry to the Central Ledger
 * @route   POST /api/verification/:id/verify
 * @access  Private (VERIFICATION_MANAGER, ADMIN, ADMIN_PUBLISHER)
 */
export const VERIFICATION_LOCK_STALE_MS = 5 * 60 * 1000;

/**
 * A verification lock older than five minutes (or with no start time) belongs to a
 * request that can no longer be running.
 */
export const isVerificationLockStale = (startedAt, now = new Date()) => {
  if (!startedAt) return true;
  const startedMs = new Date(startedAt).getTime();
  if (Number.isNaN(startedMs)) return true;
  return now.getTime() - startedMs > VERIFICATION_LOCK_STALE_MS;
};

export const verifyEntry = async (req, res) => {
  let postedTransaction = null;
  let postedRentReceived = null;
  let postedOtherIncome = null;
  let entry = null;
  let claimedEntryId = null;

  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return apiError(res, 'Invalid entry ID.', 400);
    }

    const existingEntry = await PendingEntry.findById(id)
      .select('status entryType voucherNo verificationInProgress verificationStartedAt')
      .lean();
    if (!existingEntry) {
      return apiError(res, 'Pending entry not found.', 404);
    }

    if (
      existingEntry.entryType === 'OTHER_INCOME' &&
      !['ADMIN', 'ADMIN_PUBLISHER'].includes(req.user?.role)
    ) {
      return apiError(res, 'Only an administrator can verify other income entries.', 403);
    }

    // Strict idempotency: prevent double posting
    if (existingEntry.status === 'VERIFIED') {
      return apiError(res, 'This entry has already been verified and posted to the central ledger.', 400);
    }

    if (existingEntry.status === 'REJECTED') {
      return apiError(res, 'Cannot verify an entry that has already been rejected.', 400);
    }

    // A verification interrupted by a server restart or crash never reaches the
    // lock release below, which leaves the entry locked forever. Release such a
    // lock once it is old, unless something was already posted for this voucher.
    if (
      existingEntry.verificationInProgress === true &&
      isVerificationLockStale(existingEntry.verificationStartedAt)
    ) {
      const postedSince = existingEntry.voucherNo && await Transaction.findOne({
        voucherNo: existingEntry.voucherNo,
        ...(existingEntry.verificationStartedAt
          ? { createdAt: { $gte: existingEntry.verificationStartedAt } }
          : {}),
      })
        .select('_id')
        .lean();
      if (postedSince) {
        return apiError(
          res,
          `Voucher #${existingEntry.voucherNo} may already be posted from an interrupted verification. Check the ledger before verifying it again.`,
          409
        );
      }
      await PendingEntry.updateOne(
        {
          _id: id,
          verificationInProgress: true,
          verificationStartedAt: existingEntry.verificationStartedAt ?? null,
        },
        { $set: { verificationInProgress: false, verificationStartedAt: null } }
      );
    }

    entry = await PendingEntry.findOneAndUpdate(
      {
        _id: id,
        status: { $in: ['PENDING_VERIFICATION', 'EDITED'] },
        verificationInProgress: { $ne: true },
      },
      {
        $set: {
          verificationInProgress: true,
          verificationStartedAt: new Date(),
        },
      },
      { new: true }
    );
    if (!entry) {
      return apiError(res, 'This entry is already being verified. Refresh the queue before retrying.', 409);
    }
    claimedEntryId = entry._id;

    const verifierName = req.user?.name || 'Khurshid Anwar';
    const verifierId = req.user?._id || null;

    if (entry.entryType === 'EXPENSE') {
      // Older pending vouchers could contain a user/category ID in drAccountId
      // because the expense form did not have a separate debit-account field.
      // Use the system clearing account only when the stored reference is not
      // an actual account; valid account references still go through normal
      // active-account validation in createTransaction.
      const debitAccount = entry.drAccountId
        ? await Account.findById(entry.drAccountId).select('_id')
        : null;
      if (!debitAccount) {
        const clearingAccount = await getOrCreateOtherIncomeClearingAccount();
        entry.drAccountId = clearingAccount._id;
        entry.auditLog.push({
          action: 'ACCOUNT_REFERENCE_NORMALIZED',
          performedBy: req.user.name,
          performedById: req.user._id,
          timestamp: new Date(),
          notes: 'Replaced a missing or invalid debit-account reference with the system clearing account during verification.',
        });
      }

      // Detect owner personal category to tag transaction correctly
      let ownerPersonalTag = {};
      if (entry.categoryId) {
        const catDoc = await Category.findById(entry.categoryId).populate('parentCategoryId', 'name excludeFromReports').lean();
        const parentDoc = catDoc?.parentCategoryId && typeof catDoc.parentCategoryId === 'object' ? catDoc.parentCategoryId : null;
        if (isOwnerPersonalCategory(catDoc) || (parentDoc && isOwnerPersonalCategory(parentDoc))) {
          ownerPersonalTag = { reportCategory: 'Owner Personal', sourceModule: 'OWNER_PERSONAL' };
        }
      }

      // 1. Post expense voucher transaction on the cash/activity date (report month)
      postedTransaction = await createTransaction({
        date: normalizeBusinessPaymentDate(entry.date),
        voucherNo: entry.voucherNo,
        detail: entry.detail || `Expense Voucher #${entry.voucherNo}`,
        categoryId: entry.categoryId,
        drAccountId: entry.drAccountId,
        crAccountId: entry.crAccountId,
        amount: entry.amount,
        transactionType: 'EXPENSE',
        propertyId: entry.propertyId,
        unitId: entry.unitId,
        expenseClassification: entry.expenseClassification,
        attachments: entry.attachments || [],
        rentMonth: entry.rentMonth,
        status: 'VERIFIED',
        checkedBy: req.user.name,
        createdBy: entry.submittedBy,
        ...ownerPersonalTag,
      });

      entry.postedTransactionId = postedTransaction._id;
    } else if (entry.entryType === 'RENT') {
      // 2. Post rent receipt
      const rentCashDate = normalizeBusinessPaymentDate(entry.date);
      const cleanMonth = entry.rentMonth || getSalaryPaymentPeriod(null, rentCashDate).paymentMonth;
      const receiptNumber = entry.voucherNo || (await generateReceiptNumber(cleanMonth));

      const rentalCategory = await getOrCreateRentalIncomeCategory();
      const clearingAccount = await getOrCreateClearingAccount(entry.receivingAccountId);

      // Auto-resolve agreementId and tenantId if missing on entry
      let agreementDoc = entry.agreementId ? await RentalAgreement.findById(entry.agreementId).lean() : null;
      if (!agreementDoc && entry.unitId) {
        agreementDoc = await RentalAgreement.findOne({ unitId: entry.unitId, status: { $in: ['ACTIVE', 'PENDING_RENEWAL'] } }).sort({ createdAt: -1 }).lean()
          || await RentalAgreement.findOne({ unitId: entry.unitId }).sort({ createdAt: -1 }).lean();
      }
      let tenantDoc = entry.tenantId ? await Tenant.findById(entry.tenantId).lean() : null;
      if (!tenantDoc && agreementDoc?.tenantId) {
        tenantDoc = await Tenant.findById(agreementDoc.tenantId).lean();
      }
      const resolvedAgreementId = agreementDoc?._id || entry.agreementId || null;
      const resolvedTenantId = tenantDoc?._id || agreementDoc?.tenantId || entry.tenantId || null;
      entry.agreementId = resolvedAgreementId;
      entry.tenantId = resolvedTenantId;

      const propertyDoc = entry.propertyId ? await Property.findById(entry.propertyId).lean() : null;
      const plazaName = propertyDoc?.plazaName || 'Property';
      const tenantName = tenantDoc?.fullName || 'Tenant';

      const narration = entry.detail || `Rent Received: ${plazaName} - Unit (${tenantName}) for ${cleanMonth}. Receipt ${receiptNumber}`;

      // Create official transaction
      postedTransaction = await createTransaction({
        date: rentCashDate,
        voucherNo: receiptNumber,
        detail: narration,
        categoryId: rentalCategory._id,
        drAccountId: entry.receivingAccountId,
        crAccountId: clearingAccount._id,
        amount: entry.amount,
        propertyId: entry.propertyId,
        unitId: entry.unitId,
        tenantId: resolvedTenantId,
        agreementId: resolvedAgreementId,
        attachments: entry.attachments || [],
        rentMonth: cleanMonth,
        reportCategory: 'Rent',
        sourceModule: 'RENT_RECEIVED',
        sourceId: entry._id,
        transactionType: 'INCOME',
        reference: entry.referenceNumber || '',
        checkedBy: verifierName,
        status: 'VERIFIED',
        createdBy: entry.submittedBy,
      });

      // Update RentDue dues allocation if agreement exists
      let allocatedCurrent = entry.amount;
      let allocatedPrior = 0;
      let allocatedAdvance = 0;

      if (resolvedAgreementId) {
        const currentRentDue = await RentDue.findOne({
          agreementId: resolvedAgreementId,
          rentMonth: cleanMonth,
        });

        if (currentRentDue) {
          const newTotalPaid = round2((currentRentDue.paidAmount || 0) + entry.amount);
          currentRentDue.paidAmount = newTotalPaid;
          currentRentDue.status = newTotalPaid >= currentRentDue.expectedRentAmount ? 'PAID' : 'PARTIAL';
          await currentRentDue.save();
        }
      }

      // Create official RentReceived document
      postedRentReceived = await RentReceived.create({
        receiptNumber,
        receiptDate: rentCashDate,
        tenantId: resolvedTenantId,
        propertyId: entry.propertyId,
        unitId: entry.unitId,
        agreementId: resolvedAgreementId,
        rentMonth: cleanMonth,
        amount: entry.amount,
        allocatedCurrentMonth: allocatedCurrent,
        allocatedPreviousReceivable: allocatedPrior,
        allocatedAdvance,
        receivingAccountId: entry.receivingAccountId,
        paymentMethod: entry.paymentMethod || 'CASH',
        referenceNumber: entry.referenceNumber || '',
        description: narration,
        status: 'VERIFIED',
        transactionId: postedTransaction._id,
        attachments: entry.attachments || [],
        checkedBy: verifierName,
        checkedAt: new Date(),
        createdBy: entry.submittedBy,
      });

      entry.postedTransactionId = postedTransaction._id;
      entry.postedRentReceivedId = postedRentReceived._id;

      // Synchronize RentDue status and paid amount
      await syncRentDueWithCollections({ rentMonth: cleanMonth, agreementId: resolvedAgreementId, unitId: entry.unitId });
    } else if (entry.entryType === 'TRANSFER') {
      const transferCategory = await getOrCreateTransferCategory();
      const drAcc = entry.drAccountId || entry.receivingAccountId;
      const crAcc = entry.crAccountId;

      postedTransaction = await createTransaction({
        date: normalizeBusinessPaymentDate(entry.date),
        voucherNo: entry.voucherNo,
        detail: entry.detail || `Internal Transfer #${entry.voucherNo}`,
        categoryId: transferCategory._id,
        drAccountId: drAcc,
        crAccountId: crAcc,
        amount: entry.amount,
        transactionType: 'TRANSFER',
        attachments: entry.attachments || [],
        status: 'VERIFIED',
        checkedBy: req.user.name,
        createdBy: entry.submittedBy,
      });

      entry.postedTransactionId = postedTransaction._id;
    } else if (entry.entryType === 'SALARY') {
      const salariesCategory = await getOrCreateSalariesCategory();
      const salaryCategory = await getOrCreateEmployeeSalaryCategory(
        entry.salaryDetails?.employeeName || entry.entryData?.payrollSnapshot?.employeeName,
        salariesCategory
      );
      const salaryExpenseAccount = await getOrCreateSalaryExpenseAccount();
      const paidFromAccountId = entry.crAccountId;
      const netAmount = round2(entry.amount);
      const salaryMonth = entry.rentMonth || entry.entryData?.month;
      const paymentDate = resolveSalaryPaymentDateOnVerification(entry);

      // currentBalance is a cached field and can be stale after reversals or
      // other ledger corrections. Use the posted, non-reversed ledger as the
      // source of truth before enforcing the salary payout balance check.
      await syncAccountBalances([paidFromAccountId]);
      const account = await Account.findById(paidFromAccountId);
      if (!account) {
        return apiError(res, 'Selected Finance Bank/Cash Account not found.', 404);
      }
      if (account.currentBalance < netAmount) {
        return apiError(
          res,
          `Insufficient balance in "${account.name}". Current Balance: Rs. ${account.currentBalance}, Required: Rs. ${netAmount}.`,
          400
        );
      }

      const salaryName = entry.salaryDetails?.employeeName
        || entry.entryData?.payrollSnapshot?.employeeName
        || entry.detail
        || 'Employee';
      const paymentPeriod = getSalaryPaymentPeriod(salaryMonth, paymentDate);
      const paymentDetail = getSalaryPaymentDetail({
        employeeName: salaryName,
        salaryMonth,
        paymentDate,
        notes: entry.entryData?.paymentNotes || '',
      });

      const payrollForValidation = entry.entryData?.payrollId
        ? await Payroll.findById(entry.entryData.payrollId)
        : null;
      if (payrollForValidation) {
        const alreadyPaid = round2(payrollForValidation.totalInstallmentsPaid || 0);
        const remainingPayable = round2(Math.max(0, payrollForValidation.netPayable - alreadyPaid));
        if (netAmount > remainingPayable) {
          return apiError(
            res,
            `This salary installment exceeds the remaining payable amount of Rs. ${remainingPayable.toFixed(2)}.`,
            400
          );
        }
      }

      // 1. Create Transaction in Central Ledger
      postedTransaction = await createTransaction({
        date: paymentDate,
        voucherNo: entry.voucherNo,
        detail: paymentDetail,
        categoryId: salaryCategory._id,
        drAccountId: salaryExpenseAccount._id,
        crAccountId: paidFromAccountId,
        amount: netAmount,
        transactionType: 'EXPENSE',
        expenseClassification: 'GENERAL_EXPENSE',
        reportCategory: 'Payments',
        sourceModule: 'EXPENSE',
        sourceId: entry.entryData?.payrollId || null,
        attachments: entry.attachments || [],
        status: 'VERIFIED',
        checkedBy: req.user.name,
        createdBy: entry.submittedBy,
      });

      // 2. Update Payroll document payment status & loan repayment
      const payrollId = entry.entryData?.payrollId;
      const employeeId = entry.tenantId || entry.entryData?.employeeId;
      const month = entry.rentMonth || entry.entryData?.month;

      let pDoc = payrollForValidation;
      if (!pDoc && payrollId) {
        pDoc = await Payroll.findById(payrollId);
      } else if (employeeId && month) {
        pDoc = await Payroll.findOne({ employeeId, payrollMonth: month });
      }

      if (pDoc) {
        // Sync payroll metrics from snapshot if submitted via data entry
        const snapshot = entry.entryData?.payrollSnapshot;
        if (snapshot) {
          if (snapshot.grossSalary) pDoc.grossSalary = Number(snapshot.grossSalary);
          if (snapshot.allowance !== undefined) pDoc.allowance = Number(snapshot.allowance);
          if (snapshot.allowanceReason !== undefined) pDoc.allowanceReason = snapshot.allowanceReason;
          if (snapshot.loanDeduction !== undefined) pDoc.loanDeduction = Number(snapshot.loanDeduction);
          if (snapshot.lopDeduction !== undefined) pDoc.lopDeduction = Number(snapshot.lopDeduction);
          if (snapshot.otherDeduction !== undefined) pDoc.otherDeduction = Number(snapshot.otherDeduction);
          if (snapshot.totalDeduction !== undefined) pDoc.totalDeduction = Number(snapshot.totalDeduction);
          if (snapshot.netPayable) pDoc.netPayable = Number(snapshot.netPayable);
        } else if (entry.entryData?.loanDeduction !== undefined) {
          pDoc.loanDeduction = Number(entry.entryData.loanDeduction);
        }

        const totalPaid = round2(pDoc.totalInstallmentsPaid || 0);
        const updatedTotalPaid = round2(totalPaid + netAmount);
        pDoc.totalInstallmentsPaid = updatedTotalPaid;
        pDoc.status = updatedTotalPaid >= pDoc.netPayable ? 'PAID' : 'FINALIZED';
        pDoc.paymentStatus = updatedTotalPaid >= pDoc.netPayable ? 'PAID' : 'PARTIAL_PAYMENT';
        pDoc.paidFromAccountId = account._id;
        pDoc.paidFromAccountName = account.name;
        pDoc.paymentDate = paymentDate;
        pDoc.paidDate = paymentDate;
        pDoc.transactionId = postedTransaction._id;
        pDoc.voucherNo = entry.voucherNo;
        pDoc.paymentMethod = entry.paymentMethod || 'BANK_TRANSFER';
        pDoc.salaryInstallments = pDoc.salaryInstallments || [];
        pDoc.salaryInstallments.push({
          amount: netAmount,
          paymentDate,
          disbursementMonth: paymentPeriod.paymentMonth,
          paidFromAccountId: account._id,
          paidFromAccountName: account.name,
          paymentMethod: entry.entryData?.paymentMethod || 'BANK_TRANSFER',
          voucherNo: entry.voucherNo,
          transactionId: postedTransaction._id,
          notes: entry.detail,
          paidBy: req.user?.name || 'Verifier',
        });
        await pDoc.save();

        // 3. Process Loan Deductions — decreases employee loan balance
        const loanDed = Number(pDoc.loanDeduction ?? entry.entryData?.loanDeduction ?? 0);
        if (loanDed > 0) {
          const emp = await Employee.findById(pDoc.employeeId);
          if (emp) {
            const existingLoanRec = await StaffLoan.findOne({
              employeeId: emp._id,
              payrollMonth: month,
              type: 'REPAYMENT',
            });

            if (!existingLoanRec) {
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
                description: `Salary Loan Deduction for ${month} (Verified by ${req.user.name})`,
                createdBy: req.user._id,
              });
            } else if (existingLoanRec.amount !== loanDed) {
              const diff = loanDed - (existingLoanRec.amount || 0);
              const prevBal = emp.loanBalance || 0;
              const newBal = Math.max(0, prevBal - diff);
              emp.loanBalance = newBal;
              await emp.save();

              existingLoanRec.amount = loanDed;
              existingLoanRec.newBalance = newBal;
              existingLoanRec.description = `Salary Loan Deduction for ${month} (Verified by ${req.user.name})`;
              await existingLoanRec.save();
            }
          }
        }
      }

      entry.postedTransactionId = postedTransaction._id;
      entry.date = paymentDate;
      entry.detail = paymentDetail;
      entry.entryData = {
        ...entry.entryData,
        month: salaryMonth,
        paymentDate,
        disbursementMonth: paymentPeriod.paymentMonth,
      };
      entry.markModified('entryData');
    } else if (entry.entryType === 'OTHER_INCOME') {
      const oiDate = normalizeBusinessPaymentDate(entry.date);
      const clearingAccount = await getOrCreateOtherIncomeClearingAccount();
      const receivingAcc = entry.receivingAccountId || entry.drAccountId;

      let category = entry.categoryId ? await Category.findById(entry.categoryId) : null;
      if (!category) {
        category = await Category.findOne({ type: 'INCOME', isRentalHead: false });
        if (!category) {
          category = await Category.create({
            name: 'Other Income',
            type: 'INCOME',
            isRentalHead: false,
          });
        }
      }

      const isOwnerPersonal = /boss|owner personal|kamran ijaz sb personal/i.test(category.name);
      const incomeHead = entry.entryData?.incomeHeadId
        ? await OtherIncomeHead.findById(entry.entryData.incomeHeadId)
        : await OtherIncomeHead.findOne({ name: category.name });
      if (!incomeHead) {
        throw new Error('The Other Income head for this entry could not be found.');
      }
      const receiptNumber =
        entry.entryData?.receiptNumber ||
        await generateOtherIncomeReceiptNumber(oiDate);
      postedOtherIncome = entry.entryData?.otherIncomeRecordId
        ? await OtherIncome.findById(entry.entryData.otherIncomeRecordId)
        : await OtherIncome.findOne({ voucherNo: entry.voucherNo, status: 'DRAFT' });
      if (!postedOtherIncome) {
        postedOtherIncome = await OtherIncome.create({
          receiptNumber,
          receiptDate: oiDate,
          incomeHeadId: incomeHead._id,
          headName: incomeHead.name,
          category: 'Other Income',
          amount: entry.amount,
          receivingAccountId: receivingAcc,
          propertyId: entry.propertyId || null,
          unitId: entry.unitId || null,
          receivedFrom: entry.entryData?.receivedFrom || '',
          referenceNumber: entry.referenceNumber || entry.entryData?.referenceNumber || '',
          transactionDetail: entry.detail || entry.entryData?.transactionDetail || '',
          description: entry.entryData?.description || '',
          status: 'DRAFT',
          voucherNo: entry.voucherNo,
          attachments: entry.attachments || [],
          createdBy: entry.submittedBy,
          updatedBy: verifierId,
        });
      }
      entry.entryData = {
        ...entry.entryData,
        incomeHeadId: incomeHead._id,
        receiptNumber: postedOtherIncome.receiptNumber,
        otherIncomeRecordId: postedOtherIncome._id,
      };
      entry.markModified('entryData');
      await entry.save();

      postedTransaction = await createTransaction({
        date: oiDate,
        voucherNo: entry.voucherNo,
        detail: entry.detail || `Other Income Receipt #${entry.voucherNo}`,
        categoryId: category._id,
        drAccountId: receivingAcc,
        crAccountId: clearingAccount._id,
        amount: entry.amount,
        propertyId: entry.propertyId || null,
        unitId: entry.unitId || null,
        transactionType: 'INCOME',
        reportCategory: isOwnerPersonal ? 'Owner Personal' : 'Other Income',
        sourceModule: isOwnerPersonal ? 'OWNER_PERSONAL' : 'OTHER_INCOME',
        attachments: entry.attachments || [],
        reference: entry.referenceNumber || '',
        checkedBy: verifierName,
        status: 'VERIFIED',
        createdBy: entry.submittedBy,
        sourceId: postedOtherIncome._id,
      });

      entry.postedTransactionId = postedTransaction._id;
      entry.date = oiDate;
      postedOtherIncome.receiptDate = oiDate;
      postedOtherIncome.headName = incomeHead.name;
      postedOtherIncome.incomeHeadId = incomeHead._id;
      postedOtherIncome.amount = entry.amount;
      postedOtherIncome.receivingAccountId = receivingAcc;
      postedOtherIncome.propertyId = entry.propertyId || null;
      postedOtherIncome.unitId = entry.unitId || null;
      postedOtherIncome.receivedFrom = entry.entryData?.receivedFrom || '';
      postedOtherIncome.referenceNumber = entry.referenceNumber || entry.entryData?.referenceNumber || '';
      postedOtherIncome.transactionDetail = entry.detail || entry.entryData?.transactionDetail || '';
      postedOtherIncome.description = entry.entryData?.description || '';
      postedOtherIncome.attachments = entry.attachments || [];
      postedOtherIncome.status = 'POSTED';
      postedOtherIncome.transactionId = postedTransaction._id;
      postedOtherIncome.voucherId = postedTransaction.voucherId;
      postedOtherIncome.checkedBy = verifierName;
      postedOtherIncome.updatedBy = verifierId;
      await postedOtherIncome.save();
      if (postedTransaction.voucherId) {
        await Voucher.findByIdAndUpdate(postedTransaction.voucherId, {
          sourceId: postedOtherIncome._id,
          sourceModule: isOwnerPersonal ? 'OWNER_PERSONAL' : 'OTHER_INCOME',
          checkedBy: verifierName,
          status: 'POSTED',
        });
      }
    }

    entry.status = 'VERIFIED';
    entry.verificationInProgress = false;
    entry.verificationStartedAt = null;
    entry.verifiedBy = verifierId;
    entry.verifiedByName = verifierName;
    entry.verifiedAt = new Date();
    entry.auditLog.push({
      action: 'VERIFIED_AND_POSTED',
      performedBy: verifierName,
      performedById: verifierId,
      timestamp: new Date(),
      notes: `Verified by ${verifierName} and officially posted to central ledger.`,
    });

    await entry.save();
    claimedEntryId = null;

    await recordAuditLog({
      req,
      userId: req.user._id,
      userName: req.user.name,
      userEmail: req.user.email,
      userRole: req.user.role,
      action: 'VERIFY',
      module: entry.entryType || 'EXPENSE',
      recordType: 'PendingEntry',
      recordId: entry._id,
      status: 'SUCCESS',
      description: `${req.user.name} verified ${entry.entryType} voucher #${entry.voucherNo} for Rs. ${entry.amount.toLocaleString()}.`,
      metadata: { voucherNo: entry.voucherNo, amount: entry.amount, transactionId: postedTransaction?._id },
    });

    return apiSuccess(
      res,
      {
        pendingEntry: entry,
        transaction: postedTransaction,
        rentReceived: postedRentReceived,
      },
      `Entry verified and successfully posted to central financial ledger.`,
      200
    );
  } catch (error) {
    console.error('[Verify Pending Entry Error]:', error);

    // Rollback any partially created transaction/records on verification failure
    try {
      if (postedTransaction) {
        await Transaction.findByIdAndDelete(postedTransaction._id);
        if (postedTransaction.drAccountId && postedTransaction.crAccountId) {
          await Account.findByIdAndUpdate(postedTransaction.drAccountId, { $inc: { currentBalance: -postedTransaction.amount } });
          await Account.findByIdAndUpdate(postedTransaction.crAccountId, { $inc: { currentBalance: postedTransaction.amount } });
        }
      }
      if (postedRentReceived) {
        await RentReceived.findByIdAndDelete(postedRentReceived._id);
      }
      if (postedOtherIncome) {
        postedOtherIncome.status = 'DRAFT';
        postedOtherIncome.transactionId = null;
        postedOtherIncome.voucherId = null;
        postedOtherIncome.checkedBy = null;
        await postedOtherIncome.save();
      }
    } catch (rollbackErr) {
      console.error('[Verify Rollback Error]:', rollbackErr);
    }

    return apiError(res, error.message || 'Failed to verify entry.', 400);
  } finally {
    if (claimedEntryId) {
      try {
        await PendingEntry.updateOne(
          { _id: claimedEntryId, verificationInProgress: true },
          { $set: { verificationInProgress: false, verificationStartedAt: null } }
        );
      } catch (releaseError) {
        console.error('[Verify Pending Entry Lock Release Error]:', releaseError);
      }
    }
  }
};

/**
 * @desc    Reject a pending entry
 * @route   POST /api/verification/:id/reject
 * @access  Private (VERIFICATION_MANAGER, ADMIN, ADMIN_PUBLISHER)
 */
export const rejectEntry = async (req, res) => {
  try {
    const { id } = req.params;
    const { rejectionReason = 'Entry rejected by auditor' } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return apiError(res, 'Invalid entry ID.', 400);
    }

    const entry = await PendingEntry.findById(id);
    if (!entry) {
      return apiError(res, 'Pending entry not found.', 404);
    }

    if (entry.status === 'VERIFIED') {
      return apiError(res, 'Cannot reject an entry that has already been verified and posted.', 400);
    }

    entry.status = 'REJECTED';
    entry.rejectedBy = req.user._id;
    entry.rejectedByName = req.user.name;
    entry.rejectedAt = new Date();
    entry.rejectionReason = rejectionReason.trim();
    entry.auditLog.push({
      action: 'REJECTED',
      performedBy: req.user.name,
      performedById: req.user._id,
      timestamp: new Date(),
      notes: `Rejected by ${req.user.name}. Reason: ${rejectionReason}`,
    });

    await entry.save();
    if (entry.entryType === 'OTHER_INCOME' && entry.entryData?.otherIncomeRecordId) {
      await OtherIncome.findByIdAndUpdate(entry.entryData.otherIncomeRecordId, {
        status: 'VOID',
        updatedBy: req.user._id,
      });
    }

    await recordAuditLog({
      req,
      userId: req.user._id,
      userName: req.user.name,
      userEmail: req.user.email,
      userRole: req.user.role,
      action: 'REJECT',
      module: entry.entryType || 'EXPENSE',
      recordType: 'PendingEntry',
      recordId: entry._id,
      status: 'SUCCESS',
      description: `${req.user.name} rejected ${entry.entryType} voucher #${entry.voucherNo}. Reason: ${rejectionReason.trim()}`,
      metadata: { voucherNo: entry.voucherNo, rejectionReason: rejectionReason.trim() },
    });

    return apiSuccess(
      res,
      entry,
      `Entry marked as REJECTED. No financial transaction created.`
    );
  } catch (error) {
    console.error('[Reject Pending Entry Error]:', error);
    return apiError(res, error.message || 'Failed to reject entry.', 400);
  }
};

/**
 * @desc    Delete a pending entry
 * @route   DELETE /api/verification/:id
 * @access  Private (VERIFICATION_MANAGER, ADMIN, ADMIN_PUBLISHER)
 */
export const deletePendingEntry = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return apiError(res, 'Invalid entry ID.', 400);
    }

    const entry = await PendingEntry.findById(id);
    if (!entry) {
      return apiError(res, 'Pending entry not found.', 404);
    }

    if (entry.status === 'VERIFIED') {
      return apiError(res, 'Cannot delete an entry that has already been posted to the central ledger.', 400);
    }

    if (entry.entryType === 'OTHER_INCOME' && entry.entryData?.otherIncomeRecordId) {
      await OtherIncome.findByIdAndUpdate(entry.entryData.otherIncomeRecordId, {
        status: 'VOID',
        updatedBy: req.user._id,
      });
    }
    await PendingEntry.findByIdAndDelete(id);

    await recordAuditLog({
      req,
      userId: req.user._id,
      userName: req.user.name,
      userEmail: req.user.email,
      userRole: req.user.role,
      action: 'DELETE',
      module: entry.entryType || 'EXPENSE',
      recordType: 'PendingEntry',
      recordId: entry._id,
      status: 'SUCCESS',
      description: `${req.user.name} deleted draft entry #${entry.voucherNo} for Rs. ${entry.amount.toLocaleString()}.`,
    });

    return apiSuccess(res, { id }, 'Pending entry deleted.');
  } catch (error) {
    console.error('[Delete Pending Entry Error]:', error);
    return apiError(res, error.message || 'Failed to delete pending entry.', 500);
  }
};

/**
 * @desc    Submit a temporary/pending entry (Data Entry / Sarfraz)
 * @route   POST /api/verification/submit
 * @access  Private (DATA_ENTRY, VERIFIER, VERIFICATION_MANAGER)
 */
export const createPendingEntry = async (req, res) => {
  try {
    const {
      entryType, // 'RENT' or 'EXPENSE'
      amount,
      date,
      voucherNo,
      rentMonth,
      propertyId,
      unitId,
      tenantId,
      agreementId,
      categoryId,
      drAccountId,
      crAccountId,
      receivingAccountId,
      detail,
      paymentMethod,
      referenceNumber,
    } = req.body;

    if (!entryType || !['RENT', 'EXPENSE'].includes(entryType)) {
      return apiError(res, 'Valid entryType (RENT or EXPENSE) is required.', 400);
    }

    let finalClassification = null;
    let finalPropertyId = propertyId || null;
    let finalUnitId = unitId || null;

    if (entryType === 'EXPENSE') {
      const classificationResult = await validateExpenseClassification({
        expenseClassification: req.body.expenseClassification,
        expenseScope: req.body.expenseScope,
        propertyExpenseType: req.body.propertyExpenseType,
        propertyId,
        unitId,
      });
      finalClassification = classificationResult.expenseClassification;
      finalPropertyId = classificationResult.propertyId;
      finalUnitId = classificationResult.unitId;
    }

    const entryDate = date ? new Date(date) : new Date();
    const finalVoucherNo = voucherNo && voucherNo.trim() ? voucherNo.trim() : await suggestNextVoucherNumber(entryDate);

    const pending = await PendingEntry.create({
      entryType,
      amount: numAmount,
      date: entryDate,
      voucherNo: finalVoucherNo,
      rentMonth: rentMonth || null,
      propertyId: finalPropertyId,
      unitId: finalUnitId,
      expenseClassification: finalClassification,
      tenantId: tenantId || null,
      agreementId: agreementId || null,
      categoryId: categoryId || null,
      drAccountId: drAccountId || null,
      crAccountId: crAccountId || null,
      receivingAccountId: receivingAccountId || null,
      detail: detail ? detail.trim() : '',
      paymentMethod: paymentMethod || 'CASH',
      referenceNumber: referenceNumber ? referenceNumber.trim() : '',
      entryData: req.body,
      status: 'PENDING_VERIFICATION',
      submittedBy: req.user._id,
      submittedByName: req.user.name,
      submittedAt: new Date(),
      auditLog: [
        {
          action: 'SUBMITTED',
          performedBy: req.user.name,
          performedById: req.user._id,
          timestamp: new Date(),
          notes: `Temporary entry submitted by ${req.user.name}. Awaiting review and verification by Khurshid Anwar.`,
        },
      ],
    });

    const populated = await PendingEntry.findById(pending._id)
      .populate('propertyId', 'plazaName')
      .populate('tenantId', 'fullName')
      .populate({
        path: 'categoryId',
        select: 'name parentCategoryId isMainHead',
        populate: { path: 'parentCategoryId', select: 'name' },
      })
      .populate('drAccountId', 'name')
      .populate('crAccountId', 'name')
      .populate('receivingAccountId', 'name')
      .lean();

    return apiSuccess(
      res,
      populated,
      'Temporary entry submitted successfully. Awaiting review and verification by Khurshid Anwar.',
      201
    );
  } catch (error) {
    console.error('[Create Pending Entry Error]:', error);
    return apiError(res, error.message || 'Failed to submit pending entry.', 400);
  }
};

/**
 * Helper to fetch and normalize vouchers for bulk evidence generation
 */
export const getFilteredVouchersForEvidence = async (query = {}) => {
  const {
    status,
    entryType,
    search,
    startDate,
    endDate,
    month,
    source,
    propertyId,
    unitId,
    categoryId,
    reportCategory,
    expenseClassification,
    transactionType,
    voucherNo,
    drAccountId,
    crAccountId,
  } = query;

  const vouchersMap = new Map(); // voucherNo -> evidenceData

  // Determine if this is a pending verification queue query or a ledger/monthly verified query
  const isPendingQueueQuery =
    source === 'queue' ||
    Boolean(status && ['PENDING_VERIFICATION', 'EDITED', 'REJECTED', 'VERIFIED'].includes(status));

  // 1. If specifically querying the pending verification queue, fetch from PendingEntry
  if (isPendingQueueQuery) {
    const andConditions = [];

    if (status && status !== 'ALL') {
      andConditions.push({
        status: status === 'PENDING_VERIFICATION' ? { $in: ['PENDING_VERIFICATION', 'EDITED'] } : status,
      });
    }

    if (entryType && entryType !== 'ALL') {
      andConditions.push({ entryType });
    }
    if (propertyId && mongoose.Types.ObjectId.isValid(propertyId)) {
      andConditions.push({ propertyId });
    }
    if (unitId && mongoose.Types.ObjectId.isValid(unitId)) {
      andConditions.push({ unitId });
    }
    if (categoryId && mongoose.Types.ObjectId.isValid(categoryId)) {
      andConditions.push({ categoryId });
    }

    if (month && /^\d{4}-\d{2}$/.test(month.trim())) {
      const cleanMonth = month.trim();
      const [year, m] = cleanMonth.split('-').map(Number);
      const { startDate: mStart, endDate: mEnd } = getUtcMonthDateRange(year, m);
      andConditions.push({
        $or: [
          { date: { $gte: mStart, $lte: mEnd } },
          { date: null, submittedAt: { $gte: mStart, $lte: mEnd } },
          { date: { $exists: false }, submittedAt: { $gte: mStart, $lte: mEnd } },
          { date: null, submittedAt: null, rentMonth: cleanMonth },
          { date: { $exists: false }, submittedAt: { $exists: false }, rentMonth: cleanMonth },
        ],
      });
    } else if (startDate || endDate) {
      const dCond = {};
      if (startDate) dCond.$gte = new Date(startDate);
      if (endDate) dCond.$lte = new Date(new Date(endDate).setHours(23, 59, 59, 999));
      andConditions.push({
        $or: [{ date: dCond }, { submittedAt: dCond }],
      });
    }

    if (typeof search === 'string' && search.trim()) {
      const escapedSearch = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escapedSearch, 'i');
      const matchingProperties = await Property.find({
        $or: [{ plazaName: regex }, { propertyName: regex }, { location: regex }],
      }).distinct('_id');
      const searchConditions = [
        { voucherNo: regex },
        { detail: regex },
        { submittedByName: regex },
        { referenceNumber: regex },
      ];
      if (matchingProperties.length > 0) {
        searchConditions.push({ propertyId: { $in: matchingProperties } });
      }
      andConditions.push({ $or: searchConditions });
    }

    const pQuery = andConditions.length > 0 ? { $and: andConditions } : {};

    const pendingEntries = await PendingEntry.find(pQuery)
      .populate('propertyId', 'plazaName propertyName propertyCode location address units')
      .populate('tenantId', 'fullName tenantName name phone cnic')
      .populate({
        path: 'agreementId',
        select: 'agreementNumber monthlyRent tenantId',
        populate: { path: 'tenantId', select: 'fullName tenantName name phone cnic' },
      })
      .populate({
        path: 'categoryId',
        select: 'name type isRentalHead parentCategoryId isMainHead',
        populate: { path: 'parentCategoryId', select: 'name' },
      })
      .populate('drAccountId', 'name type bankName accountNumber cashHolder')
      .populate('crAccountId', 'name type bankName accountNumber cashHolder')
      .populate('receivingAccountId', 'name type bankName accountNumber cashHolder')
      .populate('submittedBy', 'name email role')
      .populate('verifiedBy', 'name email role')
      .sort({ date: 1, voucherNo: 1 })
      .lean();

    for (const entry of pendingEntries) {
      const vData = buildEvidenceDataForEntry(entry);
      if (vData && vData.voucherNo) {
        vouchersMap.set(vData.voucherNo, vData);
      }
    }

    const vouchers = Array.from(vouchersMap.values());
    return sortTransactionsByVoucher(vouchers);
  }

  // 2. Verified Transactions Query (for monthly reports, ledger, and verified voucher downloads)
  const tQuery = {};

  // Exclude reversed and voided transactions strictly
  tQuery.$nor = [{ status: /^REVERSED$/i }, { status: /^VOID$/i }];

  // Month date range filter
  if (month && /^\d{4}-\d{2}$/.test(month.trim())) {
    const cleanMonth = month.trim();
    const [year, m] = cleanMonth.split('-').map(Number);
    const { startDate: mStart, endDate: mEnd } = getUtcMonthDateRange(year, m);
    tQuery.date = { $gte: mStart, $lte: mEnd };
  } else if (startDate || endDate) {
    tQuery.date = {};
    if (startDate) tQuery.date.$gte = new Date(startDate);
    if (endDate) tQuery.date.$lte = new Date(new Date(endDate).setHours(23, 59, 59, 999));
  }

  if (voucherNo && voucherNo.trim()) {
    tQuery.voucherNo = new RegExp(voucherNo.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
  if (propertyId && mongoose.Types.ObjectId.isValid(propertyId)) {
    tQuery.propertyId = propertyId;
  }
  if (unitId && mongoose.Types.ObjectId.isValid(unitId)) {
    tQuery.unitId = unitId;
  }
  if (categoryId && mongoose.Types.ObjectId.isValid(categoryId)) {
    tQuery.categoryId = categoryId;
  }
  if (reportCategory && reportCategory !== 'ALL') {
    tQuery.reportCategory = reportCategory;
  }
  if (expenseClassification && expenseClassification !== 'ALL') {
    tQuery.expenseClassification = expenseClassification;
  }
  if (transactionType && transactionType !== 'ALL') {
    tQuery.transactionType = transactionType;
  }
  if (drAccountId && mongoose.Types.ObjectId.isValid(drAccountId)) {
    tQuery.drAccountId = drAccountId;
  }
  if (crAccountId && mongoose.Types.ObjectId.isValid(crAccountId)) {
    tQuery.crAccountId = crAccountId;
  }

  if (typeof search === 'string' && search.trim()) {
    const escapedSearch = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escapedSearch, 'i');
    const matchingProperties = await Property.find({
      $or: [{ plazaName: regex }, { propertyName: regex }, { location: regex }],
    }).distinct('_id');
    const searchConditions = [
      { voucherNo: regex },
      { detail: regex },
      { reference: regex },
      { checkedBy: regex },
    ];
    if (matchingProperties.length > 0) {
      searchConditions.push({ propertyId: { $in: matchingProperties } });
    }
    tQuery.$and = [
      { $nor: [{ status: /^REVERSED$/i }, { status: /^VOID$/i }] },
      { $or: searchConditions },
    ];
    delete tQuery.$nor;
  }

  const transactions = await Transaction.find(tQuery)
    .populate('propertyId', 'plazaName propertyName propertyCode location address units')
    .populate('tenantId', 'fullName tenantName name phone cnic')
    .populate({
      path: 'agreementId',
      select: 'agreementNumber monthlyRent tenantId',
      populate: { path: 'tenantId', select: 'fullName tenantName name phone cnic' },
    })
    .populate({
      path: 'categoryId',
      select: 'name type isRentalHead parentCategoryId isMainHead',
      populate: { path: 'parentCategoryId', select: 'name' },
    })
    .populate('drAccountId', 'name type bankName accountNumber cashHolder')
    .populate('crAccountId', 'name type bankName accountNumber cashHolder')
    .populate('createdBy', 'name email role')
    .sort({ date: 1, voucherNo: 1 })
    .lean();

  for (const tx of transactions) {
    const vData = buildEvidenceDataForEntry(tx);
    if (vData && vData.voucherNo) {
      vouchersMap.set(vData.voucherNo, vData);
    }
  }

  const vouchers = Array.from(vouchersMap.values());
  return sortTransactionsByVoucher(vouchers);
};

const createBufferStream = (buffer) => Readable.from((function* () {
  const chunkSize = 64 * 1024;
  for (let offset = 0; offset < buffer.length; offset += chunkSize) {
    yield buffer.subarray(offset, offset + chunkSize);
  }
})());

/**
 * Download merged multi-page receipt-evidence PDF for all matching entries / transactions.
 * Each voucher with its evidence photo appears on its own dedicated A4 page.
 * @route GET /api/verification/receipt-evidence-pdf
 */
export const downloadAllReceiptEvidencePDF = async (req, res) => {
  try {
    const vouchers = await getFilteredVouchersForEvidence(req.query);

    if (vouchers.length === 0) {
      const monthLabel = req.query.month ? `for month ${req.query.month}` : '';
      const isQueue = req.query.source === 'queue' || req.query.status;
      return apiError(
        res,
        isQueue
          ? `No entries with receipt evidence found ${monthLabel}. Please ensure entries have photo/document attachments, or select a different month.`
          : `No verified transactions found ${monthLabel}. If you have newly submitted entries for this month, please verify them in the Verification Queue first, or select a month with verified transactions.`,
        404
      );
    }

    const periodLabel = req.query.month
      ? (req.query.status && req.query.status !== 'ALL' ? `${req.query.status}_${req.query.month}` : req.query.month)
      : req.query.status
      ? `Queue_${req.query.status}`
      : `Transactions_${new Date().toISOString().slice(0, 10)}`;

    const pdfBuffer = await generateBulkReceiptEvidencePDF(vouchers, periodLabel);
    const filename = `All_Vouchers_Receipt_Evidence_${periodLabel}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.status(200);
    await pipeline(createBufferStream(pdfBuffer), res);
    return;
  } catch (error) {
    console.error('[Download All Receipt Evidence PDF Error]:', error);
    if (res.headersSent) return;
    return apiError(res, error.message || 'Failed to generate merged receipt evidence PDF.', 500);
  }
};

/**
 * Download receipt-evidence PDFs for all matching entries / transactions as a ZIP.
 * Contains both individual voucher PDFs and the complete master merged PDF.
 * @route GET /api/verification/receipt-evidence-zip
 */
export const downloadAllReceiptEvidenceZIP = async (req, res) => {
  try {
    const vouchers = await getFilteredVouchersForEvidence(req.query);

    if (vouchers.length === 0) {
      const monthLabel = req.query.month ? `for month ${req.query.month}` : '';
      const isQueue = req.query.source === 'queue' || req.query.status;
      return apiError(
        res,
        isQueue
          ? `No entries with receipt evidence found ${monthLabel}. Please ensure entries have photo/document attachments, or select a different month.`
          : `No verified transactions found ${monthLabel}. If you have newly submitted entries for this month, please verify them in the Verification Queue first, or select a month with verified transactions.`,
        404
      );
    }

    const periodLabel = req.query.month
      ? (req.query.status && req.query.status !== 'ALL' ? `${req.query.status}_${req.query.month}` : req.query.month)
      : req.query.status
      ? `Queue_${req.query.status}`
      : `Transactions_${new Date().toISOString().slice(0, 10)}`;

    const zipStream = await generateBulkReceiptEvidenceZIP(vouchers, periodLabel);
    const filename = `All_Vouchers_Receipt_Evidence_${periodLabel}.zip`;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200);
    await pipeline(zipStream, res);
    return;
  } catch (error) {
    console.error('[Download All Receipt Evidence ZIP Error]:', error);
    if (res.headersSent) return;
    return apiError(res, error.message || 'Failed to generate receipt evidence ZIP.', 500);
  }
};

/**
 * @desc    Download Official Receipt Evidence Slip PDF
 *          Generates formatted A4 PDF containing top voucher/entry details
 *          (date, voucher no, submitter, property, accounts, amount, narration)
 *          with attached purchase / receipt picture(s) positioned below.
 * @route   GET /api/verification/:id/receipt-pdf
 * @access  Private (Authenticated)
 */
export const downloadReceiptEvidencePDF = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return apiError(res, 'Invalid entry or transaction ID.', 400);
    }

    // 1. Try finding in PendingEntry
    let entry = await PendingEntry.findById(id)
      .populate('propertyId', 'plazaName propertyName propertyCode location address units')
      .populate('tenantId', 'fullName tenantName name phone cnic')
      .populate({
        path: 'agreementId',
        select: 'agreementNumber monthlyRent tenantId',
        populate: { path: 'tenantId', select: 'fullName tenantName name phone cnic' },
      })
      .populate({
        path: 'categoryId',
        select: 'name type isRentalHead parentCategoryId isMainHead',
        populate: { path: 'parentCategoryId', select: 'name' },
      })
      .populate('drAccountId', 'name type bankName accountNumber cashHolder')
      .populate('crAccountId', 'name type bankName accountNumber cashHolder')
      .populate('receivingAccountId', 'name type bankName accountNumber cashHolder')
      .populate('submittedBy', 'name email role')
      .populate('verifiedBy', 'name email role')
      .lean();

    // 2. If not found in PendingEntry, try finding in Transaction
    if (!entry) {
      entry = await Transaction.findById(id)
        .populate('propertyId', 'plazaName propertyName propertyCode location address units')
        .populate('tenantId', 'fullName tenantName name phone cnic')
        .populate({
          path: 'agreementId',
          select: 'agreementNumber monthlyRent tenantId',
          populate: { path: 'tenantId', select: 'fullName tenantName name phone cnic' },
        })
        .populate({
          path: 'categoryId',
          select: 'name type isRentalHead parentCategoryId isMainHead',
          populate: { path: 'parentCategoryId', select: 'name' },
        })
        .populate('drAccountId', 'name type bankName accountNumber cashHolder')
        .populate('crAccountId', 'name type bankName accountNumber cashHolder')
        .populate('createdBy', 'name email role')
        .lean();
    }

    if (!entry) {
      return apiError(res, 'Transaction or Pending Entry record not found.', 404);
    }

    const evidenceData = buildEvidenceDataForEntry(entry);
    if (!evidenceData.attachments || evidenceData.attachments.length === 0) {
      return apiError(res, 'No purchase or receipt image attachments found on this record.', 404);
    }

    const pdfBuffer = await generateReceiptEvidencePDF(evidenceData);
    const cleanFilename = `Receipt_Evidence_VN${evidenceData.voucherNo}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${cleanFilename}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.status(200).send(pdfBuffer);
  } catch (error) {
    console.error('[Download Receipt Evidence PDF Error]:', error);
    return apiError(res, error.message || 'Failed to generate receipt evidence PDF.', 500);
  }
};

/**
 * @desc    Unverify entry: Reverses all posted ledger transactions, rent/payroll records,
 *          restores account balances, and returns the entry back to PENDING_VERIFICATION queue.
 * @route   POST /api/verification/:id/unverify
 * @access  Private (ADMIN, ADMIN_PUBLISHER, VERIFICATION_MANAGER, VERIFIER)
 */
export const unverifyEntry = async (req, res) => {
  try {
    const { id } = req.params;
    const isEntryId = mongoose.Types.ObjectId.isValid(id);
    const voucherNumber = String(id || '').trim().replace(/^#+/, '').toUpperCase();
    if (!isEntryId && !/^[A-Z0-9-]{1,80}$/.test(voucherNumber)) {
      return apiError(res, 'Invalid ID provided.', 400);
    }

    // Accept either a pending/transaction ID or a voucher number for legacy direct posts.
    let entry = isEntryId ? await PendingEntry.findById(id) : null;
    let tx = isEntryId ? null : await Transaction.findOne({ voucherNo: voucherNumber });

    if (!entry && isEntryId) {
      tx = await Transaction.findById(id);
      if (tx) {
        entry = await PendingEntry.findOne({
          $or: [
            { postedTransactionId: tx._id },
            { voucherNo: tx.voucherNo },
            { _id: tx.sourceId },
          ],
        });
      }
    }

    if (!entry && !tx) {
      return apiError(res, 'Verified entry or transaction not found.', 404);
    }

    if (entry && entry.status !== 'VERIFIED') {
      return apiError(
        res,
        `This entry is not in VERIFIED status (current status: ${entry.status}). Only verified entries can be unverified.`,
        400
      );
    }

    // Find the associated transaction if not located yet
    if (!tx && entry) {
      if (entry.postedTransactionId) {
        tx = await Transaction.findById(entry.postedTransactionId);
      }
      if (!tx && entry.voucherNo) {
        tx = await Transaction.findOne({ voucherNo: entry.voucherNo });
      }
      if (!tx) {
        tx = await Transaction.findOne({ sourceId: entry._id });
      }
    }

    let otherIncomeRecord = tx
      ? await OtherIncome.findOne({
          $or: [{ transactionId: tx._id }, { voucherNo: tx.voucherNo }],
        }).populate('createdBy', 'name').lean()
      : null;
    const isOtherIncome =
      entry?.entryType === 'OTHER_INCOME' ||
      Boolean(otherIncomeRecord) ||
      tx?.sourceModule === 'OTHER_INCOME' ||
      tx?.reportCategory === 'Other Income';
    if (isOtherIncome && !['ADMIN', 'ADMIN_PUBLISHER'].includes(req.user?.role)) {
      return apiError(res, 'Only an administrator can return other income to pending verification.', 403);
    }

    // 1. Check if the period is locked by a published monthly report
    const checkDate = entry?.date || tx?.date || new Date();
    const d = new Date(checkDate);
    const periodMonth = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const isLocked = await MonthlyReport.findOne({ month: periodMonth, status: 'PUBLISHED' }).lean();
    if (isLocked) {
      return apiError(
        res,
        `Financial period ${periodMonth} is officially PUBLISHED and locked. Entries cannot be unverified.`,
        403
      );
    }

    const affectedAccountIds = new Set();
    if (entry?.drAccountId) affectedAccountIds.add(entry.drAccountId.toString());
    if (entry?.crAccountId) affectedAccountIds.add(entry.crAccountId.toString());
    if (entry?.receivingAccountId) affectedAccountIds.add(entry.receivingAccountId.toString());
    if (tx?.drAccountId) affectedAccountIds.add(tx.drAccountId.toString());
    if (tx?.crAccountId) affectedAccountIds.add(tx.crAccountId.toString());

    // 2. Reverse/Delete the posted Transaction
    if (tx) {
      await Transaction.findByIdAndDelete(tx._id);
      if (isOtherIncome && tx.voucherId) {
        const remainingVoucherTransactions = await Transaction.exists({ voucherId: tx.voucherId });
        if (!remainingVoucherTransactions) {
          await Voucher.findByIdAndDelete(tx.voucherId);
        }
      }
    }

    // 3. Handle Rent Reversal (RentReceived & RentDue)
    const isRent = entry?.entryType === 'RENT' || tx?.reportCategory === 'Rent' || tx?.sourceModule === 'RENT_RECEIVED';
    if (isRent) {
      let rentRec = null;
      if (entry?.postedRentReceivedId) {
        rentRec = await RentReceived.findById(entry.postedRentReceivedId);
      }
      if (!rentRec && tx?._id) {
        rentRec = await RentReceived.findOne({ transactionId: tx._id });
      }
      if (!rentRec && (entry?.voucherNo || tx?.voucherNo)) {
        rentRec = await RentReceived.findOne({ receiptNumber: entry?.voucherNo || tx?.voucherNo });
      }

      if (rentRec) {
        if (rentRec.receivingAccountId) affectedAccountIds.add(rentRec.receivingAccountId.toString());
        await RentReceived.findByIdAndDelete(rentRec._id);
      }

      // Revert RentDue dues allocation if agreement exists
      const cleanMonth = entry?.rentMonth || tx?.rentMonth;
      const agreementId = entry?.agreementId || rentRec?.agreementId || tx?.agreementId;

      if (cleanMonth) {
        await syncRentDueWithCollections({
          rentMonth: cleanMonth,
          agreementId: agreementId || undefined,
          unitId: entry?.unitId || rentRec?.unitId || tx?.unitId || undefined,
        });
      }
    }

    // 4. Handle Salary Reversal (Payroll & StaffLoan)
    const isSalary = entry?.entryType === 'SALARY' || tx?.sourceModule === 'SALARY';
    if (isSalary) {
      const payrollId = entry?.entryData?.payrollId || tx?.sourceId;
      const employeeId = entry?.tenantId || entry?.entryData?.employeeId;
      const salaryMonth = entry?.rentMonth || entry?.entryData?.month;
      const salaryAmount = entry?.amount || tx?.amount || 0;

      let pDoc = null;
      if (payrollId) {
        pDoc = await Payroll.findById(payrollId);
      } else if (employeeId && salaryMonth) {
        pDoc = await Payroll.findOne({ employeeId, payrollMonth: salaryMonth });
      }

      if (pDoc) {
        if (Array.isArray(pDoc.salaryInstallments)) {
          pDoc.salaryInstallments = pDoc.salaryInstallments.filter((inst) => {
            if (tx?._id && inst.transactionId?.toString() === tx._id.toString()) return false;
            if (entry?.voucherNo && inst.voucherNo === entry.voucherNo) return false;
            if (tx?.voucherNo && inst.voucherNo === tx.voucherNo) return false;
            return true;
          });
        }
        const newTotalPaid = round2(Math.max(0, (pDoc.totalInstallmentsPaid || 0) - salaryAmount));
        pDoc.totalInstallmentsPaid = newTotalPaid;
        pDoc.status = newTotalPaid >= pDoc.netPayable ? 'PAID' : 'FINALIZED';
        pDoc.paymentStatus = newTotalPaid >= pDoc.netPayable ? 'PAID' : newTotalPaid > 0 ? 'PARTIAL_PAYMENT' : 'PENDING_PAYMENT';
        if (newTotalPaid === 0) {
          pDoc.paidFromAccountId = null;
          pDoc.paidFromAccountName = null;
          pDoc.paymentDate = null;
          pDoc.paidDate = null;
          pDoc.transactionId = null;
          pDoc.voucherNo = null;
        }
        await pDoc.save();

        const loanDed = Number(pDoc.loanDeduction ?? entry?.entryData?.loanDeduction ?? 0);
        if (loanDed > 0) {
          const emp = await Employee.findById(pDoc.employeeId);
          if (emp) {
            const loanRec = await StaffLoan.findOne({
              employeeId: emp._id,
              payrollMonth: salaryMonth,
              type: 'REPAYMENT',
            });
            if (loanRec) {
              emp.loanBalance = round2((emp.loanBalance || 0) + loanRec.amount);
              await emp.save();
              await StaffLoan.findByIdAndDelete(loanRec._id);
            }
          }
        }
      }
    }

    // 5. Synchronize all affected account balances
    const accountIdArray = Array.from(affectedAccountIds).filter(Boolean);
    if (accountIdArray.length > 0) {
      await syncAccountBalances(accountIdArray);
    }

    if (isOtherIncome && otherIncomeRecord) {
      otherIncomeRecord.status = 'DRAFT';
      otherIncomeRecord.transactionId = null;
      otherIncomeRecord.voucherId = null;
      otherIncomeRecord.checkedBy = null;
      otherIncomeRecord.updatedBy = req.user?._id || null;
      await OtherIncome.findByIdAndUpdate(otherIncomeRecord._id, {
        status: 'DRAFT',
        transactionId: null,
        voucherId: null,
        checkedBy: null,
        updatedBy: req.user?._id || null,
      });
    }

    // 6. Reset or recreate PendingEntry back to PENDING_VERIFICATION
    const operatorName = req.user?.name || 'Administrator';
    const operatorId = req.user?._id || null;

    if (entry) {
      entry.status = 'PENDING_VERIFICATION';
      entry.verificationInProgress = false;
      entry.verificationStartedAt = null;
      entry.verifiedBy = null;
      entry.verifiedByName = null;
      entry.verifiedAt = null;
      entry.postedTransactionId = null;
      entry.postedRentReceivedId = null;
      entry.auditLog = entry.auditLog || [];
      entry.auditLog.push({
        action: 'UNVERIFIED_AND_REVERTED',
        performedBy: operatorName,
        performedById: operatorId,
        timestamp: new Date(),
        notes: `Unverified by ${operatorName}. Central ledger transaction #${entry.voucherNo || ''} reversed and removed. Entry returned to pending verification queue.`,
      });
      await entry.save();
    } else if (tx) {
      const recoveredOtherIncome = isOtherIncome ? otherIncomeRecord : null;
      entry = await PendingEntry.create({
        voucherNo: tx.voucherNo,
        date: tx.date,
        entryType: isOtherIncome
          ? 'OTHER_INCOME'
          : tx.reportCategory === 'Rent'
            ? 'RENT'
            : tx.transactionType === 'TRANSFER'
              ? 'TRANSFER'
              : 'EXPENSE',
        categoryId: tx.categoryId,
        drAccountId: tx.drAccountId,
        crAccountId: tx.crAccountId,
        receivingAccountId: recoveredOtherIncome?.receivingAccountId || tx.drAccountId,
        amount: tx.amount,
        detail: tx.detail,
        propertyId: tx.propertyId,
        unitId: tx.unitId,
        tenantId: tx.tenantId,
        agreementId: tx.agreementId,
        rentMonth: tx.rentMonth,
        attachments: tx.attachments || [],
        referenceNumber: recoveredOtherIncome?.referenceNumber || tx.reference || '',
        entryData: isOtherIncome
          ? {
              otherIncomeRecordId: recoveredOtherIncome?._id || null,
              incomeHeadId: recoveredOtherIncome?.incomeHeadId || null,
              receiptNumber: recoveredOtherIncome?.receiptNumber || tx.voucherNo,
              receivedFrom: recoveredOtherIncome?.receivedFrom || '',
              description: recoveredOtherIncome?.description || '',
              referenceNumber: recoveredOtherIncome?.referenceNumber || tx.reference || '',
              transactionDetail: tx.detail,
            }
          : { unverifiedTransactionId: tx._id },
        submittedBy: recoveredOtherIncome?.createdBy?._id || tx.createdBy || operatorId,
        submittedByName: recoveredOtherIncome?.createdBy?.name || operatorName,
        submittedAt: new Date(),
        status: 'PENDING_VERIFICATION',
        auditLog: [{
          action: 'RECREATED_AND_UNVERIFIED',
          performedBy: operatorName,
          performedById: operatorId,
          timestamp: new Date(),
          notes: `Created pending draft from unverified transaction #${tx.voucherNo}.`,
        }],
      });
      if (isOtherIncome && recoveredOtherIncome) {
        entry.entryData = {
          ...entry.entryData,
          otherIncomeRecordId: recoveredOtherIncome._id,
        };
        await entry.save();
      }
    }

    await recordAuditLog({
      req,
      userId: req.user._id,
      userName: req.user.name,
      userEmail: req.user.email,
      userRole: req.user.role,
      action: 'UNVERIFY',
      module: entry?.entryType || tx?.reportCategory || 'FINANCIAL',
      recordType: 'PendingEntry',
      recordId: entry?._id || tx?._id,
      status: 'SUCCESS',
      description: `${operatorName} unverified voucher #${entry?.voucherNo || tx?.voucherNo || ''} and returned it to pending queue.`,
      metadata: { voucherNo: entry?.voucherNo || tx?.voucherNo, amount: entry?.amount || tx?.amount },
    });

    return apiSuccess(
      res,
      entry,
      `Voucher #${entry.voucherNo || ''} unverified successfully! All ledger transactions reversed, account balances restored, and entry returned to Pending Verification queue.`
    );
  } catch (error) {
    console.error('Error in unverifyEntry:', error);
    return apiError(res, error.message || 'Failed to unverify entry.', 500);
  }
};

export default {
  getPendingEntries,
  getVerificationSummary,
  getMySubmissions,
  getPendingEntryById,
  updatePendingEntry,
  verifyEntry,
  unverifyEntry,
  rejectEntry,
  deletePendingEntry,
  createPendingEntry,
  downloadReceiptEvidencePDF,
  downloadAllReceiptEvidencePDF,
  downloadAllReceiptEvidenceZIP,
};
