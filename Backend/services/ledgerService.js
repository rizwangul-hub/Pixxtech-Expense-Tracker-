import mongoose from 'mongoose';
import Account from '../models/Account.js';
import Transaction from '../models/Transaction.js';
import { getUtcMonthDateRange, getUtcMonthKey, normalizeBusinessPaymentDate } from './salaryReportingService.js';
import Category from '../models/Category.js';
import Property from '../models/Property.js';
import Voucher from '../models/Voucher.js';
import MonthlyReport from '../models/MonthlyReport.js';
import PendingEntry from '../models/PendingEntry.js';
import {
  validateExpenseClassification,
  validateExpenseCategory,
  isSalaryHeadName,
  isNonExpenseChartCategory,
  isNonExpenseTransaction,
  isOwnerPersonalCategory,
  isOwnerPersonalTransaction,
  isHrSalaryTransaction,
  salaryChildHeadName,
} from './expenseClassificationService.js';

/**
 * Helper to round numbers to 2 decimal places (standard financial precision)
 */
export const round2 = (num) => Math.round((Number(num) + Number.EPSILON) * 100) / 100;

const asId = (value) => {
  if (!value) return null;
  if (typeof value === 'object') return value._id?.toString() || null;
  return String(value);
};

const asPropertyDoc = (value) =>
  value && typeof value === 'object' && (value.plazaName || value.propertyName || Array.isArray(value.units))
    ? value
    : null;

/**
 * Resolve the report-level main head (property, unit, office, foundation, salary)
 * and the nested expense head for a single expense transaction.
 */
export const resolveExpenseReportHead = (tx = {}) => {
  const category = tx.categoryId && typeof tx.categoryId === 'object' ? tx.categoryId : {};
  const parent = category.parentCategoryId && typeof category.parentCategoryId === 'object'
    ? category.parentCategoryId
    : {};
  const property = asPropertyDoc(tx.propertyId) || asPropertyDoc(category.propertyId);
  const propertyId = asId(tx.propertyId) || asId(category.propertyId);
  const unitId = asId(tx.unitId) || asId(category.unitId);
  const propertyName = property?.plazaName || property?.propertyName || tx.propertyName || '';
  const unit = unitId && property?.units?.find((candidate) => asId(candidate._id) === unitId);
  const unitName = unit?.unitName || unit?.unitNumber || tx.unitName || '';
  const categoryName = category.name || tx.categoryName || 'Unknown Head';
  const parentName = parent.name || '';
  const classification = tx.expenseClassification
    || category.expenseClassification
    || (unitId ? 'UNIT_EXPENSE' : propertyId ? 'PROPERTY_OWN_EXPENSE' : 'GENERAL_EXPENSE');
  const isHrSalary = isHrSalaryTransaction(tx);
  const isUnitExpense = !isHrSalary && (
    classification === 'UNIT_EXPENSE' || Boolean(unitId && classification !== 'PROPERTY_OWN_EXPENSE')
  );
  const isPropertyExpense = !isHrSalary && (
    classification === 'PROPERTY_OWN_EXPENSE' ||
    isUnitExpense ||
    Boolean(propertyId)
  );

  let mainHeadName;
  let mainHeadId;
  if (isHrSalary) {
    mainHeadName = 'Salary';
    mainHeadId = 'salary';
  } else if (isUnitExpense && (propertyId || propertyName)) {
    mainHeadName = [propertyName || 'Property', unitName].filter(Boolean).join(' - ');
    mainHeadId = `unit:${propertyId || 'property'}:${unitId || 'unit'}`;
  } else if (isPropertyExpense && (propertyId || propertyName)) {
    mainHeadName = propertyName || 'Property';
    mainHeadId = `property:${propertyId || mainHeadName.toLowerCase()}`;
  } else if (parentName) {
    mainHeadName = parentName;
    mainHeadId = `category:${asId(parent._id) || parentName.trim().toLowerCase()}`;
  } else if (category.isMainHead || isSalaryHeadName(categoryName)) {
    mainHeadName = isSalaryHeadName(categoryName) ? 'Salary' : categoryName;
    mainHeadId = isSalaryHeadName(categoryName)
      ? 'salary'
      : `category:${asId(category._id) || categoryName.trim().toLowerCase()}`;
  } else {
    mainHeadName = categoryName;
    mainHeadId = `category:${asId(category._id) || categoryName.trim().toLowerCase()}`;
  }

  const childHeadName = isHrSalary
    ? salaryChildHeadName(categoryName, tx.detail)
    : (categoryName || parentName || 'Expense');
  const locationName = [propertyName, isUnitExpense ? unitName : ''].filter(Boolean).join(' - ');

  return {
    mainHeadId,
    mainHeadName,
    childHeadName,
    classification,
    propertyName: propertyName || null,
    unitName: unitName || null,
    locationName,
  };
};

export const buildHeadWiseReportItems = (head) => {
  const items = [];
  for (const expense of head.expenses || []) {
    if (expense.headName && expense.headName !== head.mainHeadName && expense.headName !== head.headName) {
      items.push({
        detail: expense.headName,
        amount: expense.totalSpent,
        vn: '',
        expenseClassification: expense.transactions?.[0]?.expenseClassification,
      });
      continue;
    }
    for (const transaction of expense.transactions || []) {
      items.push({
        detail: transaction.detail,
        amount: transaction.amount,
        vn: transaction.voucherNo,
        expenseClassification: transaction.expenseClassification,
      });
    }
  }
  return items;
};

export const resolveTransactionAccountDisplay = (tx) => {
  const isRent = tx.reportCategory === 'Rent' || tx.sourceModule === 'RENT_RECEIVED';
  const isTransfer = tx.transactionType === 'TRANSFER';
  const isOtherIncome =
    tx.reportCategory === 'Other Income' ||
    tx.sourceModule === 'OTHER_INCOME' ||
    (tx.transactionType === 'INCOME' && !isRent);
  const categoryName = tx.categoryId?.name || tx.categoryName || '';
  const reportHead = resolveExpenseReportHead(tx);
  const mainExpenseHeadName = reportHead.mainHeadName || categoryName;
  const locationName = reportHead.locationName;
  const isPropertyExpense =
    tx.transactionType === 'EXPENSE' &&
    (reportHead.classification === 'PROPERTY_OWN_EXPENSE' ||
      reportHead.classification === 'UNIT_EXPENSE' ||
      Boolean(tx.propertyId) ||
      Boolean(tx.unitId) ||
      Boolean(tx.categoryId?.propertyId) ||
      Boolean(tx.categoryId?.unitId));
  const drRaw = tx.drAccountId?.name || '';
  const crRaw = tx.crAccountId?.name || '';

  if (isRent) {
    return {
      dr: drRaw || 'Receiving Account (Bank/Cash)',
      cr: locationName || categoryName || 'Rental Income',
      head: categoryName || 'Rental Income',
      location: locationName,
    };
  }
  if (isOtherIncome) {
    return {
      dr: drRaw || 'Receiving Account (Bank/Cash)',
      cr: categoryName || 'Other Income',
      head: categoryName || 'Other Income',
      location: locationName,
    };
  }
  if (isTransfer) {
    return {
      dr: !drRaw || /Clearing|External Parties/i.test(drRaw) ? 'Destination Account' : drRaw,
      cr: !crRaw || /Clearing|External Parties/i.test(crRaw) ? 'Source Account' : crRaw,
      head: categoryName || 'Internal Transfer',
      location: locationName,
    };
  }

  return {
    dr: isPropertyExpense && locationName
      ? locationName
      : !drRaw || /Clearing|External Parties/i.test(drRaw)
      ? mainExpenseHeadName || 'Expense Head'
      : drRaw,
    cr: !crRaw || /Clearing|External Parties/i.test(crRaw)
      ? 'Payment Account (Bank/Cash)'
      : crRaw,
    head: mainExpenseHeadName || 'Expense Head',
    location: locationName,
  };
};

/**
 * Create a double-entry voucher transaction and update account balances atomically.
 *
 * @param {Object} data - Transaction payload
 * @param {Date|string} data.date - Voucher date
 * @param {string} data.voucherNo - Voucher Number
 * @param {string} data.detail - Description
 * @param {string|mongoose.Types.ObjectId} data.categoryId - Account Head
 * @param {string|mongoose.Types.ObjectId} data.drAccountId - Receiving / Debited Account
 * @param {string|mongoose.Types.ObjectId} data.crAccountId - Disbursing / Credited Account
 * @param {number} data.amount - Amount in PKR
 * @param {string|mongoose.Types.ObjectId} [data.propertyId] - Optional linked property
 * @param {string|mongoose.Types.ObjectId} [data.unitId] - Optional linked unit
 * @param {string} [data.rentMonth] - Optional rent billing month (YYYY-MM)
 * @param {string} [data.checkedBy] - Checked by personnel
 * @param {string} [data.status] - 'PENDING' | 'VERIFIED'
 * @param {string|mongoose.Types.ObjectId} [data.createdBy] - Creator user ID
 * @param {mongoose.ClientSession} [externalSession] - Optional existing MongoDB session
 * @returns {Promise<Transaction>} - The created transaction document
 */
export const createTransaction = async (data, externalSession = null) => {
  const { drAccountId, crAccountId, amount } = data;

  if (!drAccountId || !crAccountId) {
    throw new Error('Both Debit (drAccountId) and Credit (crAccountId) accounts are required.');
  }

  if (drAccountId.toString() === crAccountId.toString()) {
    throw new Error('Debit and Credit accounts cannot be identical in a double-entry transaction.');
  }

  const numericAmount = round2(amount);
  if (numericAmount <= 0) {
    throw new Error('Transaction amount must be strictly greater than 0.');
  }

  // Part 27: Published Report Lock Check (Pakistan business month, same as reports)
  const txDate = data.date ? normalizeBusinessPaymentDate(data.date) : new Date();
  data.date = txDate;
  const txMonth = getUtcMonthKey(txDate);
  const isLocked = await MonthlyReport.findOne({ month: txMonth, status: 'PUBLISHED' }).lean();
  if (isLocked) {
    throw new Error(`Financial period ${txMonth} is officially PUBLISHED and locked. New entries or modifications are prohibited.`);
  }

  const executeAtomicOperation = async (session) => {
    const classification = (data.transactionType === 'EXPENSE'
      || (!data.transactionType && data.sourceModule === 'EXPENSE'))
      ? await validateExpenseClassification({
          expenseClassification: data.expenseClassification,
          propertyId: data.propertyId,
          unitId: data.unitId,
          session,
        })
      : {
          expenseClassification: null,
          propertyId: data.propertyId || null,
          unitId: data.unitId || null,
        };
    if (data.transactionType === 'EXPENSE') {
        await validateExpenseCategory({
          categoryId: data.categoryId,
          expenseClassification: classification.expenseClassification,
          propertyId: classification.propertyId,
          unitId: classification.unitId,
        });
    }
    // 1. Validate existence and active status of both accounts
    const [drAccount, crAccount] = await Promise.all([
      Account.findById(drAccountId).session(session || null),
      Account.findById(crAccountId).session(session || null),
    ]);

    if (!drAccount) throw new Error(`Debit Account not found with ID: ${drAccountId}`);
    if (!crAccount) throw new Error(`Credit Account not found with ID: ${crAccountId}`);
    if (!drAccount.isActive) throw new Error(`Debit Account "${drAccount.name}" is marked inactive.`);
    if (!crAccount.isActive) throw new Error(`Credit Account "${crAccount.name}" is marked inactive.`);

    // 2. Validate category exists
    const categoryDoc = await Category.findById(data.categoryId).session(session || null);
    if (!categoryDoc) throw new Error(`Category not found with ID: ${data.categoryId}`);

    // Check if category or its parent is Owner Personal or excluded from reports
    let parentDoc = null;
    if (categoryDoc?.parentCategoryId) {
      parentDoc = await Category.findById(categoryDoc.parentCategoryId).session(session || null);
    }
    const isOwnerPersonalExpense =
      data.transactionType === 'EXPENSE' &&
      (isOwnerPersonalCategory(categoryDoc) || (parentDoc && isOwnerPersonalCategory(parentDoc)));

    // Determine report category
    let repCategory = data.reportCategory;
    if (!repCategory) {
      if (isOwnerPersonalExpense) repCategory = 'Owner Personal';
      else if (data.transactionType === 'EXPENSE') repCategory = 'Payments';
      else if (data.transactionType === 'INCOME') {
        repCategory = categoryDoc?.isRentalHead || data.rentMonth ? 'Rent' : 'Other Income';
      } else if (data.transactionType === 'TRANSFER') repCategory = 'Transfer';
      else if (data.transactionType === 'OPENING_BALANCE') repCategory = 'Opening Balance';
      else repCategory = 'Payments';
    }

    // Determine source module
    let srcModule = data.sourceModule;
    if (!srcModule) {
      if (isOwnerPersonalExpense || repCategory === 'Owner Personal') srcModule = 'OWNER_PERSONAL';
      else if (data.transactionType === 'INCOME') {
        srcModule = repCategory === 'Rent' ? 'RENT_RECEIVED' : 'OTHER_INCOME';
      } else if (data.transactionType === 'TRANSFER') srcModule = 'TRANSFER';
      else if (data.transactionType === 'OPENING_BALANCE') srcModule = 'OPENING_BALANCE';
      else if (data.transactionType === 'EXPENSE') srcModule = 'EXPENSE';
      else srcModule = 'MANUAL_VOUCHER';
    }

    // 2b. Synchronize with Central Voucher Header
    let voucherId = data.voucherId || null;
    const cleanVn = (data.voucherNo || '').trim().toUpperCase();
    if (!voucherId && cleanVn) {
      let existingVoucher = await Voucher.findOne({ voucherNumber: cleanVn }).session(session || null);
      if (!existingVoucher) {
        let vType = 'EXPENSE';
        if (data.transactionType === 'INCOME') {
          vType = (srcModule === 'OTHER_INCOME' || repCategory === 'Other Income') ? 'OTHER_INCOME' : 'RENT_RECEIPT';
        } else if (data.transactionType === 'TRANSFER') vType = 'TRANSFER';
        else if (data.transactionType === 'OPENING_BALANCE') vType = 'OPENING_BALANCE';
        else if (data.transactionType === 'ADJUSTMENT') vType = 'ADJUSTMENT';

        const [createdVoucher] = await Voucher.create(
          [
            {
              voucherNumber: cleanVn,
              voucherDate: data.date ? new Date(data.date) : new Date(),
              voucherType: vType,
              reference: data.reference || '',
              description: data.detail ? data.detail.trim() : `Voucher ${cleanVn}`,
              status: data.status === 'VERIFIED' ? 'POSTED' : (data.status || 'POSTED'),
              totalAmount: numericAmount,
              totalDebit: numericAmount,
              totalCredit: numericAmount,
              isBalanced: true,
              linesCount: 1,
              sourceModule: srcModule,
              sourceId: data.sourceId || null,
              checkedBy: data.checkedBy || null,
              createdBy: data.createdBy || null,
            },
          ],
          session ? { session } : {}
        );
        voucherId = createdVoucher._id;
      } else {
        existingVoucher.totalAmount = round2(existingVoucher.totalAmount + numericAmount);
        existingVoucher.totalDebit = round2(existingVoucher.totalDebit + numericAmount);
        existingVoucher.totalCredit = round2(existingVoucher.totalCredit + numericAmount);
        existingVoucher.linesCount = (existingVoucher.linesCount || 1) + 1;
        await existingVoucher.save({ session: session || null });
        voucherId = existingVoucher._id;
      }
    }

    // 3. Create the Transaction record
    const [newTransaction] = await Transaction.create(
      [
        {
          ...data,
          ...classification,
          voucherId,
          reportCategory: repCategory,
          sourceModule: srcModule,
          amount: numericAmount,
          status: data.status || 'POSTED',
        },
      ],
      session ? { session } : {}
    );

    // 4. Double-entry accounting balance updates:
    // For Asset accounts (Bank / Cash):
    // Debit (Dr) increases asset balance (+amount)
    // Credit (Cr) decreases asset balance (-amount)
    await Promise.all([
      Account.findByIdAndUpdate(
        drAccountId,
        { $inc: { currentBalance: numericAmount } },
        { new: true, session: session || null }
      ),
      Account.findByIdAndUpdate(
        crAccountId,
        { $inc: { currentBalance: -numericAmount } },
        { new: true, session: session || null }
      ),
    ]);

    return newTransaction;
  };

  if (externalSession) {
    return await executeAtomicOperation(externalSession);
  }

  // Attempt using a managed MongoDB session if replica set is active
  let session = null;
  try {
    session = await mongoose.startSession();
    session.startTransaction();
    const result = await executeAtomicOperation(session);
    await session.commitTransaction();
    return result;
  } catch (error) {
    if (session) {
      try {
        await session.abortTransaction();
      } catch {
        // Suppress abort errors if session was not started
      }
    }
    // Safe fallback: execute atomic operations directly without session
    try {
      return await executeAtomicOperation(null);
    } catch (fallbackError) {
      throw fallbackError;
    }
  } finally {
    if (session) {
      try {
        session.endSession();
      } catch {
        // Suppress cleanup error
      }
    }
  }
};

/**
 * Generates an itemized chronological running ledger for a specific Account.
 *
 * @param {string|mongoose.Types.ObjectId} accountId - Target Account ID
 * @param {Date|string} [startDate] - Start date filter (inclusive)
 * @param {Date|string} [endDate] - End date filter (inclusive)
 * @returns {Promise<Object>} - Account running ledger statement with opening & closing balances
 */
export const getAccountRunningLedger = async (accountId, startDate = null, endDate = null, options = {}) => {
  const account = await Account.findById(accountId).lean();
  if (!account) {
    throw new Error(`Account not found with ID: ${accountId}`);
  }

  const start = startDate ? new Date(startDate) : null;
  const end = endDate ? new Date(endDate) : null;
  // Existing callers pass a calendar date and rely on the host-local end-of-day
  // normalization. Read-only reports that already provide an exact instant
  // (for example a Pakistan-time month boundary) can opt out so the next
  // calendar day is not accidentally included on a UTC server.
  if (end && !options.preserveEndInstant) end.setHours(23, 59, 59, 999);

  // 1. Calculate historical previous balance prior to startDate
  let previousBalance = round2(account.openingBalance);

  if (start) {
    const priorQuery = Transaction.find({
      date: { $lt: start },
      $or: [{ drAccountId: accountId }, { crAccountId: accountId }],
      $nor: [{ status: /^REVERSED$/i }, { status: /^VOID$/i }],
    });
    if (options.maxRows) priorQuery.limit(options.maxRows + 1);
    if (options.maxTimeMS) priorQuery.maxTimeMS(options.maxTimeMS);
    const priorTransactions = await priorQuery.lean();
    if (options.maxRows && priorTransactions.length > options.maxRows) throw new Error('Ledger history exceeds the bounded assistant report limit. Use the existing account export workflow.');

    for (const tx of priorTransactions) {
      const isDr = tx.drAccountId.toString() === accountId.toString();
      const isCr = tx.crAccountId.toString() === accountId.toString();

      if (isDr) previousBalance += tx.amount;
      if (isCr) previousBalance -= tx.amount;
    }
    previousBalance = round2(previousBalance);
  }

  // 2. Query transactions within the date window
  const query = {
    $or: [{ drAccountId: accountId }, { crAccountId: accountId }],
    $nor: [{ status: /^REVERSED$/i }, { status: /^VOID$/i }],
  };

  if (start && end) {
    query.date = { $gte: start, $lte: end };
  } else if (start) {
    query.date = { $gte: start };
  } else if (end) {
    query.date = { $lte: end };
  }

  const transactionQuery = Transaction.find(query)
    .populate({
      path: 'categoryId',
      select: 'name type isRentalHead parentCategoryId isMainHead',
      populate: { path: 'parentCategoryId', select: 'name' },
    })
    .populate('propertyId', 'plazaName propertyName units')
    .populate('drAccountId', 'name type')
    .populate('crAccountId', 'name type')
    .sort({ date: 1, createdAt: 1, _id: 1 });
  if (options.maxRows) transactionQuery.limit(options.maxRows + 1);
  if (options.maxTimeMS) transactionQuery.maxTimeMS(options.maxTimeMS);
  const transactions = await transactionQuery.lean();
  if (options.maxRows && transactions.length > options.maxRows) throw new Error('Ledger period exceeds the bounded assistant report limit. Narrow its dates or use the existing account export workflow.');

  // 3. Compute dynamic running balance row by row
  let currentRunning = previousBalance;
  let totalDebits = 0;
  let totalCredits = 0;

  const postedEntries = transactions.map((tx) => {
    const isDr = tx.drAccountId?._id?.toString() === accountId.toString();
    const isCr = tx.crAccountId?._id?.toString() === accountId.toString();

    let drAmount = 0;
    let crAmount = 0;

    if (isDr) {
      drAmount = round2(tx.amount);
      totalDebits += drAmount;
      currentRunning += drAmount;
    }

    if (isCr) {
      crAmount = round2(tx.amount);
      totalCredits += crAmount;
      currentRunning -= crAmount;
    }

    currentRunning = round2(currentRunning);

    const display = resolveTransactionAccountDisplay(tx);
    let counterpartyAccount;
    if (tx.transactionType === 'INCOME') {
      counterpartyAccount = display.cr;
    } else if (tx.transactionType === 'EXPENSE') {
      counterpartyAccount = display.location
        ? `${display.location} (${display.head})`
        : display.head;
    } else {
      counterpartyAccount = isDr ? display.cr : display.dr;
    }

    return {
      _id: tx._id,
      date: tx.date,
      createdAt: tx.createdAt,
      voucherNo: tx.voucherNo,
      detail: tx.detail,
      category: tx.categoryId?.name || 'Uncategorized',
      property: tx.propertyId?.plazaName || null,
      counterpartyAccount,
      drAmount,
      crAmount,
      runningBalance: currentRunning,
      status: tx.status,
      checkedBy: tx.checkedBy,
      isPendingVerification: false,
    };
  });

  let entries = postedEntries;
  let pendingEntryCount = 0;

  if (options.includePending) {
    const pendingList = await getLivePendingEntries({
      accountId,
      startDate: start,
      endDate: end,
      maxRows: options.maxRows,
      maxTimeMS: options.maxTimeMS,
    });
    pendingEntryCount = pendingList.length;

    if (pendingList.length > 0) {
      const pendingRows = pendingList.map((tx) => {
        const isDr = tx.drAccountId?._id?.toString() === accountId.toString();
        const isCr = tx.crAccountId?._id?.toString() === accountId.toString();
        const drAmount = isDr ? round2(tx.amount) : 0;
        const crAmount = isCr ? round2(tx.amount) : 0;
        const display = resolveTransactionAccountDisplay(tx);

        let counterpartyAccount;
        if (tx.transactionType === 'INCOME') {
          counterpartyAccount = display.cr;
        } else if (tx.transactionType === 'EXPENSE') {
          counterpartyAccount = display.location
            ? `${display.location} (${display.head})`
            : display.head;
        } else {
          counterpartyAccount = isDr ? display.cr : display.dr;
        }

        return {
          _id: tx._id,
          date: tx.date,
          createdAt: tx.createdAt,
          voucherNo: tx.voucherNo,
          detail: tx.detail,
          category: tx.categoryId?.name || display.head || 'Uncategorized',
          property: tx.propertyId?.plazaName || null,
          counterpartyAccount,
          drAmount,
          crAmount,
          runningBalance: currentRunning,
          status: 'UNVERIFIED',
          pendingStatus: tx.pendingStatus,
          checkedBy: null,
          isPendingVerification: true,
        };
      });

      const merged = [...postedEntries, ...pendingRows].sort((a, b) => {
        const dDiff = new Date(a.date || 0) - new Date(b.date || 0);
        if (dDiff !== 0) return dDiff;
        const cDiff = new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
        if (cDiff !== 0) return cDiff;
        return String(a._id).localeCompare(String(b._id));
      });

      // Keep official runningBalance progression strictly on posted entries so unverified items never alter real balances
      let officialBalance = previousBalance;
      for (const item of merged) {
        if (item.isPendingVerification) {
          item.runningBalance = round2(officialBalance);
        } else {
          officialBalance = round2(officialBalance + (item.drAmount || 0) - (item.crAmount || 0));
          item.runningBalance = officialBalance;
        }
      }
      entries = merged;
    }
  }

  return {
    account: {
      _id: account._id,
      name: account.name,
      type: account.type,
      accountNumber: account.accountNumber,
      openingBalance: round2(account.openingBalance),
      currentBalance: round2(account.currentBalance),
    },
    filter: {
      startDate: start ? start.toISOString().split('T')[0] : null,
      endDate: end ? end.toISOString().split('T')[0] : null,
    },
    previousBalance: round2(previousBalance),
    totalDebits: round2(totalDebits),
    totalCredits: round2(totalCredits),
    closingBalance: round2(currentRunning),
    pendingEntryCount,
    entries,
  };
};

/**
 * Calculates the exact Cash & Bank monthly summary table matrix.
 * Satisfies: Closing Balance = Opening Balance + Total Input - Total Output
 *
 * @param {number} year - Full year (e.g. 2026)
 * @param {number} month - 1-indexed month (1 = Jan, 8 = August)
 * @returns {Promise<Object>} - Matrix rows for each account and a grand total row
 */
/**
 * Helper to identify whether a transaction belongs to 40-AB / 48-AB property activities
 * Includes: G1 to G6 shops, Saad Manzoor, token money, security, partners (Rana Zeeshan, Adnan Saleem),
 * meter connection charges, repairs/sanitary/shutter expenses for 40-AB.
 */
export const is40ABTransaction = (tx) => {
  if (!tx) return false;
  const cat = tx.categoryId;
  const catName = (typeof cat === 'object' && cat !== null ? cat.name : '') || '';
  const detail = tx.detail || '';
  const notes = tx.notes || '';
  const propName = (tx.propertyId && typeof tx.propertyId === 'object' ? tx.propertyId.plazaName : '') || '';
  const text = `${catName} ${detail} ${notes} ${propName}`.toLowerCase();

  // 1. Explicit 40-AB or 48-AB or 40AB or 48AB
  if (/(?:40|48)\s*[-_]?\s*ab\b/i.test(text)) return true;

  // 2. Shops G1 to G6
  if (/\bg[1-6]\b/i.test(text) || /\bg-[1-6]\b/i.test(text) || /\bshop\b/i.test(catName.toLowerCase())) return true;

  // 3. Saad Manzoor / Saad Manzor
  if (text.includes('saad manzoor') || text.includes('saad manzor')) return true;

  // 4. 40AB Partners: Rana Muhammad Zeeshan, Adnan Saleem
  if (text.includes('rana muhammad zeeshan') || text.includes('adnan saleem')) return true;

  // 5. Specific categories for 40AB
  const cLow = catName.toLowerCase();
  if (cLow.includes('g1') || cLow.includes('g2') || cLow.includes('g3') || cLow.includes('g4') || cLow.includes('g5') || cLow.includes('g6')) return true;

  return false;
};

export const getMonthlyOpeningClosingMatrix = async (year, month) => {
  if (typeof year === 'string' && year.includes('-')) {
    const [y, m] = year.split('-').map(Number);
    year = y;
    month = m;
  }
  const { startDate: startOfMonth, endDate: endOfMonth } = getUtcMonthDateRange(year, month);

  // Get all active bank and cash accounts (excluding internal clearing accounts)
  const accounts = await Account.find({ isActive: true, isClearing: { $ne: true } })
    .sort({ type: 1, name: 1 })
    .lean();

  // Fetch all categories for lookup
  const categories = await Category.find({}).lean();
  const categoryMap = new Map(categories.map((c) => [c._id.toString(), c]));

  // Fetch all transactions prior to this month to compute Opening Balances
  const priorTransactions = await Transaction.find({
    date: { $lt: startOfMonth },
    $nor: [{ status: /^REVERSED$/i }, { status: /^VOID$/i }],
  }).lean();

  // Pre-aggregate prior movements by account
  const priorMovements = new Map();
  for (const acc of accounts) {
    priorMovements.set(acc._id.toString(), { debits: 0, credits: 0 });
  }

  for (const tx of priorTransactions) {
    const drId = tx.drAccountId?.toString();
    const crId = tx.crAccountId?.toString();

    if (priorMovements.has(drId)) {
      priorMovements.get(drId).debits += tx.amount;
    }
    if (priorMovements.has(crId)) {
      priorMovements.get(crId).credits += tx.amount;
    }
  }

  // Fetch all transactions within the target month
  const monthTransactions = await Transaction.find({
    date: { $gte: startOfMonth, $lte: endOfMonth },
    $nor: [{ status: /^REVERSED$/i }, { status: /^VOID$/i }],
  })
    .populate({
      path: 'categoryId',
      select: 'name type isRentalHead parentCategoryId isMainHead',
      populate: { path: 'parentCategoryId', select: 'name' },
    })
    .populate('propertyId', 'plazaName')
    .lean();

  // Build matrix rows for each account
  const rows = [];
  const grandTotal = {
    openingBalance: 0,
    rentalIncome: 0,
    input40AB: 0,
    otherInput: 0,
    totalInput: 0,
    rentalExpenses: 0,
    expense40AB: 0,
    otherExpenses: 0,
    totalOutput: 0,
    closingBalance: 0,
  };

  for (const account of accounts) {
    const accId = account._id.toString();

    // Opening Balance on Day 1 of the month = base opening balance + prior net movements
    const prior = priorMovements.get(accId) || { debits: 0, credits: 0 };
    const openingBalance = round2(account.openingBalance + prior.debits - prior.credits);

    let rentalIncome = 0;
    let input40AB = 0;
    let otherInput = 0;
    let rentalExpenses = 0;
    let expense40AB = 0;
    let otherExpenses = 0;
    let transferOut = 0; // outflows from TRANSFER txs — kept separate so closing balance stays correct

    for (const tx of monthTransactions) {
      const isDr = tx.drAccountId?.toString() === accId;
      const isCr = tx.crAccountId?.toString() === accId;
      const cat = tx.categoryId || categoryMap.get(tx.categoryId?.toString());

      const isRentalCat = cat?.isRentalHead || cat?.name === 'Rental Income';
      const isPropertyTied = !!tx.propertyId;
      const is40AB = is40ABTransaction(tx);

      // Inflow into this account (Debited)
      if (isDr) {
        if (is40AB) {
          input40AB += tx.amount;
        } else if (isRentalCat || isPropertyTied) {
          rentalIncome += tx.amount;
        } else {
          otherInput += tx.amount;
        }
      }

      // Outflow from this account (Credited) — categorise by transaction type
      if (isCr) {
        if (tx.transactionType === 'EXPENSE') {
          if (is40AB) {
            expense40AB += tx.amount;
          } else {
            // Only real EXPENSE transactions split into Rental vs Other Expenses
            const isOwnerPersonal =
              tx.sourceModule === 'OWNER_PERSONAL' ||
              tx.reportCategory === 'Owner Personal' ||
              isOwnerPersonalTransaction(tx);
            if (isOwnerPersonal) {
              otherExpenses += tx.amount;
            } else {
              rentalExpenses += tx.amount;
            }
          }
        } else {
          // TRANSFER or any other outflow — tracked separately (still affects closing balance)
          transferOut += tx.amount;
        }
      }
    }

    rentalIncome = round2(rentalIncome);
    input40AB = round2(input40AB);
    otherInput = round2(otherInput);
    const totalInput = round2(rentalIncome + input40AB + otherInput);

    rentalExpenses = round2(rentalExpenses);
    expense40AB = round2(expense40AB);
    otherExpenses = round2(otherExpenses);
    transferOut = round2(transferOut);
    // totalOutput must include transferOut to keep closing balance correct
    const totalOutput = round2(rentalExpenses + expense40AB + otherExpenses + transferOut);

    const closingBalance = round2(openingBalance + totalInput - totalOutput);

    const row = {
      accountId: account._id,
      accountName: account.name,
      accountType: account.type,
      accountNumber: account.accountNumber,
      openingBalance,
      rentalIncome,
      input40AB,
      otherInput,
      totalInput,
      rentalExpenses,
      expense40AB,
      otherExpenses,
      totalOutput,
      closingBalance,
    };

    rows.push(row);

    // Add to Grand Total
    grandTotal.openingBalance += openingBalance;
    grandTotal.rentalIncome += rentalIncome;
    grandTotal.input40AB += input40AB;
    grandTotal.otherInput += otherInput;
    grandTotal.totalInput += totalInput;
    grandTotal.rentalExpenses += rentalExpenses;
    grandTotal.expense40AB += expense40AB;
    grandTotal.otherExpenses += otherExpenses;
    grandTotal.totalOutput += totalOutput;
    grandTotal.closingBalance += closingBalance;
  }

  // Round grand totals
  for (const key of Object.keys(grandTotal)) {
    grandTotal[key] = round2(grandTotal[key]);
  }

  // Filter accounts that had active entries/transactions during this month
  const activeRows = rows.filter((r) => r.totalInput > 0 || r.totalOutput > 0);
  const activeGrandTotal = activeRows.reduce(
    (acc, r) => {
      acc.openingBalance += r.openingBalance;
      acc.rentalIncome += r.rentalIncome;
      acc.input40AB += r.input40AB;
      acc.otherInput += r.otherInput;
      acc.totalInput += r.totalInput;
      acc.rentalExpenses += r.rentalExpenses;
      acc.expense40AB += r.expense40AB;
      acc.otherExpenses += r.otherExpenses;
      acc.totalOutput += r.totalOutput;
      acc.closingBalance += r.closingBalance;
      return acc;
    },
    {
      openingBalance: 0,
      rentalIncome: 0,
      input40AB: 0,
      otherInput: 0,
      totalInput: 0,
      rentalExpenses: 0,
      expense40AB: 0,
      otherExpenses: 0,
      totalOutput: 0,
      closingBalance: 0,
    }
  );

  for (const key of Object.keys(activeGrandTotal)) {
    activeGrandTotal[key] = round2(activeGrandTotal[key]);
  }

  return {
    year,
    month,
    periodName: `${year}-${String(month).padStart(2, '0')}`,
    startDate: startOfMonth.toISOString().split('T')[0],
    endDate: endOfMonth.toISOString().split('T')[0],
    rows,
    grandTotal,
    activeRows,
    activeGrandTotal,
  };
};

/**
 * Groups expense transactions under their financial parent: property/unit,
 * salary, or the root expense category.
 */
export const groupExpenseTransactionsByReportHead = (transactions) => {
  const mainHeadsMap = new Map();

  for (const tx of transactions || []) {
    if (isNonExpenseTransaction(tx)) continue;
    const amount = round2(tx.amount);
    const category = tx.categoryId || {};
    const {
      mainHeadId,
      mainHeadName,
      childHeadName,
      classification,
      propertyName,
      unitName,
    } = resolveExpenseReportHead(tx);

    if (!mainHeadsMap.has(mainHeadId)) {
      mainHeadsMap.set(mainHeadId, {
        mainHeadId,
        mainHeadName,
        totalSpent: 0,
        transactionCount: 0,
        expenses: [],
      });
    }
    const mainHead = mainHeadsMap.get(mainHeadId);
    mainHead.totalSpent = round2(mainHead.totalSpent + amount);
    mainHead.transactionCount += 1;

    let childHead = mainHead.expenses.find((expense) => expense.headName === childHeadName);
    if (!childHead) {
      childHead = {
        categoryId: category._id || category,
        headName: childHeadName,
        totalSpent: 0,
        transactionCount: 0,
        transactions: [],
      };
      mainHead.expenses.push(childHead);
    }
    childHead.totalSpent = round2(childHead.totalSpent + amount);
    childHead.transactionCount += 1;
    childHead.transactions.push({
      _id: tx._id,
      date: tx.date,
      voucherNo: tx.voucherNo,
      detail: tx.detail,
      amount,
      paidFromAccount: tx.crAccountId?.name || null,
      debitedAccount: tx.drAccountId?.name || null,
      property: propertyName || null,
      unit: unitName || null,
      categoryName: childHeadName,
      expenseClassification: classification,
      unitId: tx.unitId || null,
      status: tx.status,
      checkedBy: tx.checkedBy,
    });
  }

  return Array.from(mainHeadsMap.values())
    .map((head) => ({
      ...head,
      expenses: head.expenses.sort((a, b) =>
        b.totalSpent - a.totalSpent || a.headName.localeCompare(b.headName)
      ),
    }))
    .sort((a, b) => b.totalSpent - a.totalSpent || a.mainHeadName.localeCompare(b.mainHeadName));
};

/**
 * Summarizes monthly expenses by category and by their report-level main head.
 *
 * @param {number} year - Full year (e.g. 2026)
 * @param {number} month - 1-indexed month (1 = Jan, 8 = August)
 * @returns {Promise<Object>} - Legacy category totals and hierarchical main-head details
 */
export const getHeadWiseExpenseReport = async (year, month, filters = {}) => {
  if (typeof year === 'string' && year.includes('-')) {
    const [y, m] = year.split('-').map(Number);
    year = y;
    month = m;
  }
  const { startDate: startOfMonth, endDate: endOfMonth } = getUtcMonthDateRange(year, month);

  const categoryRecords = await Category.find({ type: 'EXPENSE' }).lean();
  const categoryById = new Map(categoryRecords.map((category) => [category._id.toString(), category]));
  const expenseCategories = categoryRecords.filter((category) => {
    const parent = category.parentCategoryId
      ? categoryById.get(category.parentCategoryId.toString())
      : null;
    return !isNonExpenseChartCategory(category) && !isNonExpenseChartCategory(parent);
  });
  const expenseCatIds = expenseCategories.map((c) => c._id);
  let filteredCategoryIds = expenseCategories;

  if (filters.propertyId && filters.propertyId !== 'ALL') {
    filteredCategoryIds = filteredCategoryIds.filter(
      (category) => String(category.propertyId || '') === String(filters.propertyId)
    );
  }
  if (filters.expenseClassification && filters.expenseClassification !== 'ALL') {
    filteredCategoryIds = filteredCategoryIds.filter((category) => {
      const categoryClassification = category.expenseClassification
        || (category.unitId ? 'UNIT_EXPENSE' : category.propertyId ? 'PROPERTY_OWN_EXPENSE' : 'GENERAL_EXPENSE');
      return categoryClassification === filters.expenseClassification;
    });
  }

  const transactionQuery = {
    date: { $gte: filters.startDate || startOfMonth, $lte: filters.endDate || endOfMonth },
    categoryId: { $in: expenseCatIds },
    transactionType: 'EXPENSE',
    reportCategory: { $nin: ['Rent', 'Other Income', 'Transfer', 'Opening Balance', 'Owner Personal'] },
    sourceModule: { $nin: ['RENT_RECEIVED', 'TRANSFER', 'OTHER_INCOME', 'OPENING_BALANCE', 'OWNER_PERSONAL'] },
    $nor: [{ status: /^REVERSED$/i }, { status: /^VOID$/i }],
  };
  if (filters.categoryId) {
    // Optional assistant filter: keep the existing expense exclusions and include a main head's children.
    const belongsToHead = category => {
      const seen = new Set();
      let current = category;
      while (current && !seen.has(String(current._id))) {
        if (String(current._id) === String(filters.categoryId)) return true;
        seen.add(String(current._id));
        current = categoryById.get(String(current.parentCategoryId || ''));
      }
      return false;
    };
    transactionQuery.categoryId = { $in: expenseCategories.filter(belongsToHead).map(c => c._id) };
  }
  if (filters.propertyId && filters.propertyId !== 'ALL') {
    transactionQuery.$or = [
      { propertyId: filters.propertyId },
      { categoryId: { $in: filteredCategoryIds.map((category) => category._id) } },
    ];
  }
  if (filters.expenseClassification && filters.expenseClassification !== 'ALL') {
    transactionQuery.$and = [
      ...(transactionQuery.$and || []),
      {
        $or: [
          { expenseClassification: filters.expenseClassification },
          { categoryId: { $in: filteredCategoryIds.map((category) => category._id) } },
        ],
      },
    ];
  }

  const transactions = await Transaction.find(transactionQuery)
    .populate({
      path: 'categoryId',
      select: 'name type isRentalHead parentCategoryId isMainHead expenseClassification propertyId unitId',
      populate: [
        { path: 'parentCategoryId', select: 'name isMainHead' },
        { path: 'propertyId', select: 'plazaName propertyName units' },
      ],
    })
    .populate('crAccountId', 'name type')
    .populate('drAccountId', 'name type')
    .populate('propertyId', 'plazaName propertyName units')
    .sort({ date: 1, voucherNo: 1 })
    .lean();

  const expenseTransactions = transactions.filter((tx) => !isNonExpenseTransaction(tx));

  // Group transactions by category
  const groupsMap = new Map();
  for (const cat of expenseCategories) {
    groupsMap.set(cat._id.toString(), {
      categoryId: cat._id,
      headName: cat.name,
      isRentalHead: cat.isRentalHead,
      totalSpent: 0,
      transactionCount: 0,
      transactions: [],
    });
  }

  let totalExpensesOverall = 0;
  let generalExpenses = 0;
  let propertyOwnExpenses = 0;
  let unitExpenses = 0;

  for (const tx of expenseTransactions) {
    const catId = tx.categoryId?._id?.toString() || tx.categoryId?.toString();
    if (!groupsMap.has(catId)) {
      groupsMap.set(catId, {
        categoryId: catId,
        headName: tx.categoryId?.name || 'Unknown Head',
        isRentalHead: tx.categoryId?.isRentalHead || false,
        totalSpent: 0,
        transactionCount: 0,
        transactions: [],
      });
    }

    const group = groupsMap.get(catId);
    const amt = round2(tx.amount);
    group.totalSpent = round2(group.totalSpent + amt);
    group.transactionCount += 1;
    totalExpensesOverall = round2(totalExpensesOverall + amt);
    const classification = resolveExpenseReportHead(tx).classification;
    if (classification === 'GENERAL_EXPENSE') generalExpenses = round2(generalExpenses + amt);
    if (classification === 'PROPERTY_OWN_EXPENSE') propertyOwnExpenses = round2(propertyOwnExpenses + amt);
    if (classification === 'UNIT_EXPENSE') unitExpenses = round2(unitExpenses + amt);

    group.transactions.push({
      _id: tx._id,
      date: tx.date,
      voucherNo: tx.voucherNo,
      detail: tx.detail,
      amount: amt,
      paidFromAccount: tx.crAccountId?.name || null,
      debitedAccount: tx.drAccountId?.name || null,
      property: tx.propertyId?.plazaName || null,
      expenseClassification: classification,
      unitId: tx.unitId || null,
      status: tx.status,
      checkedBy: tx.checkedBy,
    });
    group.parentCategoryId = tx.categoryId?.parentCategoryId?._id || null;
    group.parentHeadName = tx.categoryId?.parentCategoryId?.name || (tx.categoryId?.isMainHead ? tx.categoryId.name : null);
  }

  // Filter and sort heads: heads with spend first, then alphabetical
  const heads = Array.from(groupsMap.values()).sort((a, b) => {
    if (b.totalSpent !== a.totalSpent) {
      return b.totalSpent - a.totalSpent;
    }
    return a.headName.localeCompare(b.headName);
  });

  return {
    year,
    month,
    periodName: `${year}-${String(month).padStart(2, '0')}`,
    totalExpensesOverall: round2(totalExpensesOverall),
    classificationTotals: {
      generalExpenses: round2(generalExpenses),
      propertyOwnExpenses: round2(propertyOwnExpenses),
      unitExpenses: round2(unitExpenses),
    },
    heads,
    mainHeads: groupExpenseTransactionsByReportHead(expenseTransactions),
  };
};

/**
 * Automatically generate formatted Voucher Number in the format:
 * PT-{000 entry number}-{month(MM)}-{year(YY)}
 * e.g., PT-001-09-26, PT-002-09-26, PT-003-09-26...
 * Entry number increments automatically after every entry.
 */
export const suggestNextVoucherNumber = async (dateInput = null) => {
  const validDate = dateInput ? normalizeBusinessPaymentDate(dateInput) : new Date();
  const monthKey = getUtcMonthKey(validDate) || getUtcMonthKey(new Date());
  const [yearFull, monthStr] = monthKey.split('-');
  const yearStr = yearFull.slice(-2);

  const [vouchers, txs, pendings] = await Promise.all([
    Voucher.find({ status: { $ne: 'REVERSED' } }, { voucherNumber: 1 }).lean().catch(() => []),
    Transaction.find({ status: { $ne: 'REVERSED' } }, { voucherNo: 1 }).lean().catch(() => []),
    PendingEntry.find({ status: { $ne: 'REJECTED' } }, { voucherNo: 1 }).lean().catch(() => []),
  ]);

  let maxNum = 0;

  const processVn = (vn) => {
    if (!vn || typeof vn !== 'string') return;
    const trimmed = vn.trim();

    // Match PT-001-09-26 or PT-001
    const ptMatch = trimmed.match(/^PT-(\d+)/i);
    if (ptMatch && ptMatch[1]) {
      const num = parseInt(ptMatch[1], 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
      return;
    }

    // Match numeric portion of legacy voucher numbers (excluding large timestamps)
    const genericNum = parseInt(trimmed.replace(/\D/g, ''), 10);
    if (!isNaN(genericNum) && genericNum > maxNum && genericNum < 99999) {
      maxNum = genericNum;
    }
  };

  for (const v of vouchers) processVn(v.voucherNumber);
  for (const t of txs) processVn(t.voucherNo);
  for (const p of pendings) processVn(p.voucherNo);

  const nextSeq = maxNum + 1;
  const paddedSeq = String(nextSeq).padStart(3, '0');

  return `PT-${paddedSeq}-${monthStr}-${yearStr}`;
};

/**
 * Creates a formal Voucher header and multiple transaction lines atomically,
 * verifying double-entry balancing and updating account balances.
 */
export const createVoucherWithLines = async (payload, externalSession = null) => {
  const {
    voucherNumber,
    voucherDate,
    voucherType = 'EXPENSE',
    reference = '',
    description,
    checkedBy = null,
    sourceModule = 'MANUAL_VOUCHER',
    sourceId = null,
    createdBy = null,
    lines = [],
  } = payload;

  if (!lines || !Array.isArray(lines) || lines.length === 0) {
    throw new Error('Voucher must contain at least one transaction line.');
  }

  // 1. Double-entry validation: Calculate total debits and credits
  let totalDebit = 0;
  let totalCredit = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.detail || !line.detail.trim()) {
      throw new Error(`Line ${i + 1}: Transaction detail / description is required.`);
    }
    if (!line.categoryId) {
      throw new Error(`Line ${i + 1}: Account Head (categoryId) is required.`);
    }
    if (!line.drAccountId || !line.crAccountId) {
      throw new Error(`Line ${i + 1}: Both Debit (drAccountId) and Credit (crAccountId) accounts are required.`);
    }
    if (line.drAccountId.toString() === line.crAccountId.toString()) {
      throw new Error(`Line ${i + 1}: Debit and Credit accounts cannot be identical.`);
    }
    const amt = round2(line.amount);
    if (isNaN(amt) || amt <= 0) {
      throw new Error(`Line ${i + 1}: Amount must be strictly greater than zero.`);
    }
    totalDebit += amt;
    totalCredit += amt;
  }

  totalDebit = round2(totalDebit);
  totalCredit = round2(totalCredit);

  if (Math.abs(totalDebit - totalCredit) > 0.001) {
    throw new Error(`Voucher is unbalanced! Total Debit (Rs. ${totalDebit}) must equal Total Credit (Rs. ${totalCredit}).`);
  }

  // 2. Resolve Voucher Number
  let cleanVn = (voucherNumber || '').trim().toUpperCase();
  if (!cleanVn) {
    cleanVn = await suggestNextVoucherNumber();
  }

  // Check uniqueness for new vouchers
  const existing = await Voucher.findOne({ voucherNumber: cleanVn });
  if (existing) {
    throw new Error(`Voucher number '${cleanVn}' already exists.`);
  }

  const vDate = voucherDate ? new Date(voucherDate) : new Date();
  const vDesc = description ? description.trim() : (lines[0]?.detail || `Voucher ${cleanVn}`);

  const executeAtomicVoucher = async (session) => {
    // 3. Create Voucher Header
    const [voucher] = await Voucher.create(
      [
        {
          voucherNumber: cleanVn,
          voucherDate: vDate,
          voucherType,
          reference: reference.trim(),
          description: vDesc,
          status: 'POSTED',
          totalAmount: totalDebit,
          totalDebit,
          totalCredit,
          isBalanced: true,
          linesCount: lines.length,
          sourceModule,
          sourceId,
          checkedBy: checkedBy || null,
          createdBy: createdBy || null,
        },
      ],
      session ? { session } : {}
    );

    // 4. Create Transaction Lines and update Account balances
    const createdTransactions = [];
    for (const line of lines) {
      const lineAmt = round2(line.amount);

      // Resolve category & reportCategory
      const categoryDoc = await Category.findById(line.categoryId).session(session || null);
      if (!categoryDoc) throw new Error(`Category not found with ID: ${line.categoryId}`);

      let parentDoc = null;
      if (categoryDoc?.parentCategoryId) {
        parentDoc = await Category.findById(categoryDoc.parentCategoryId).session(session || null);
      }
      const isOwnerPersonalExpense =
        (categoryDoc.type === 'EXPENSE' || voucherType === 'EXPENSE') &&
        (isOwnerPersonalCategory(categoryDoc) || (parentDoc && isOwnerPersonalCategory(parentDoc)));

      let repCat = line.reportCategory;
      if (!repCat) {
        if (isOwnerPersonalExpense) repCat = 'Owner Personal';
        else if (voucherType === 'EXPENSE') repCat = 'Payments';
        else if (voucherType === 'RENT_RECEIPT') repCat = 'Rent';
        else if (voucherType === 'TRANSFER') repCat = 'Transfer';
        else if (voucherType === 'OPENING_BALANCE') repCat = 'Opening Balance';
        else if (categoryDoc.type === 'EXPENSE') repCat = 'Payments';
        else if (categoryDoc.type === 'INCOME') repCat = categoryDoc.isRentalHead ? 'Rent' : 'Other Income';
        else repCat = 'Payments';
      }

      let txType = line.transactionType;
      if (!txType) {
        if (voucherType === 'RENT_RECEIPT') txType = 'INCOME';
        else if (voucherType === 'TRANSFER') txType = 'TRANSFER';
        else if (voucherType === 'OPENING_BALANCE') txType = 'OPENING_BALANCE';
        else txType = 'EXPENSE';
      }

      const lineSourceModule = isOwnerPersonalExpense || repCat === 'Owner Personal'
        ? 'OWNER_PERSONAL'
        : (line.sourceModule || sourceModule);

      // Create transaction line
      const [tx] = await Transaction.create(
        [
          {
            date: vDate,
            voucherNo: cleanVn,
            voucherId: voucher._id,
            detail: line.detail.trim(),
            transactionType: txType,
            categoryId: line.categoryId,
            reportCategory: repCat,
            sourceModule: lineSourceModule,
            sourceId,
            drAccountId: line.drAccountId,
            crAccountId: line.crAccountId,
            amount: lineAmt,
            propertyId: line.propertyId || null,
            unitId: line.unitId || null,
            tenantId: line.tenantId || null,
            agreementId: line.agreementId || null,
            reference: line.reference || reference.trim(),
            rentMonth: line.rentMonth || null,
            status: 'POSTED',
            checkedBy: checkedBy || null,
            createdBy: createdBy || null,
          },
        ],
        session ? { session } : {}
      );

      // Account balances: Dr increases, Cr decreases
      await Promise.all([
        Account.findByIdAndUpdate(
          line.drAccountId,
          { $inc: { currentBalance: lineAmt } },
          { new: true, session: session || null }
        ),
        Account.findByIdAndUpdate(
          line.crAccountId,
          { $inc: { currentBalance: -lineAmt } },
          { new: true, session: session || null }
        ),
      ]);

      createdTransactions.push(tx);
    }

    return { voucher, transactions: createdTransactions };
  };

  if (externalSession) {
    return await executeAtomicVoucher(externalSession);
  }

  let session = null;
  try {
    session = await mongoose.startSession();
    session.startTransaction();
    const result = await executeAtomicVoucher(session);
    await session.commitTransaction();
    return result;
  } catch (error) {
    if (session) {
      try {
        await session.abortTransaction();
      } catch {}
    }
    // Sessionless fallback
    return await executeAtomicVoucher(null);
  } finally {
    if (session) {
      try {
        session.endSession();
      } catch {}
    }
  }
};

/**
 * Automatically link existing legacy transactions to Voucher header records
 */
export const syncLegacyTransactionsToVouchers = async () => {
  const orphanedTxs = await Transaction.find({}).lean();
  if (orphanedTxs.length === 0) return { syncedCount: 0, createdVouchers: 0 };

  const categories = await Category.find({}).lean();
  const catMap = new Map(categories.map((c) => [c._id.toString(), c]));

  const groups = new Map();
  for (const tx of orphanedTxs) {
    const vn = (tx.voucherNo || 'V-UNKNOWN').trim().toUpperCase();
    if (!groups.has(vn)) groups.set(vn, []);
    groups.get(vn).push(tx);
  }

  let createdVouchers = 0;
  for (const [vn, txList] of groups.entries()) {
    let existingVoucher = await Voucher.findOne({ voucherNumber: vn });
    const totalAmt = round2(txList.reduce((s, t) => s + (t.amount || 0), 0));
    const firstTx = txList[0];
    const cat = catMap.get(firstTx.categoryId?.toString());

    let vType = 'EXPENSE';
    if (firstTx.transactionType === 'INCOME' || cat?.type === 'INCOME') vType = 'RENT_RECEIPT';
    else if (firstTx.transactionType === 'TRANSFER' || cat?.type === 'TRANSFER') vType = 'TRANSFER';
    else if (firstTx.transactionType === 'OPENING_BALANCE') vType = 'OPENING_BALANCE';

    if (!existingVoucher) {
      existingVoucher = await Voucher.create({
        voucherNumber: vn,
        voucherDate: firstTx.date || new Date(),
        voucherType: vType,
        reference: firstTx.reference || '',
        description: firstTx.detail || `Voucher ${vn}`,
        status: firstTx.status === 'VERIFIED' ? 'POSTED' : (firstTx.status || 'POSTED'),
        totalAmount: totalAmt,
        totalDebit: totalAmt,
        totalCredit: totalAmt,
        isBalanced: true,
        linesCount: txList.length,
        sourceModule: vType === 'RENT_RECEIPT' ? 'RENT_RECEIVED' : (vType === 'TRANSFER' ? 'TRANSFER' : 'MANUAL_VOUCHER'),
        checkedBy: firstTx.checkedBy || null,
        createdBy: firstTx.createdBy || null,
      });
      createdVouchers++;
    }

    // Update each individual transaction with its correct type and category
    for (const t of txList) {
      const lineCat = catMap.get(t.categoryId?.toString());
      let txType = t.transactionType;
      if (!txType) {
        if (lineCat?.type === 'INCOME') txType = 'INCOME';
        else if (lineCat?.type === 'TRANSFER') txType = 'TRANSFER';
        else txType = 'EXPENSE';
      }

      let repCat = 'Payments';
      if (txType === 'INCOME') {
        repCat = (lineCat?.isRentalHead || t.rentMonth || lineCat?.name === 'Rental Income') ? 'Rent' : 'Other Income';
      } else if (txType === 'TRANSFER') {
        repCat = 'Transfer';
      } else if (txType === 'OPENING_BALANCE') {
        repCat = 'Opening Balance';
      } else {
        repCat = 'Payments';
      }

      await Transaction.findByIdAndUpdate(t._id, {
        $set: {
          voucherId: existingVoucher._id,
          transactionType: txType,
          reportCategory: repCat,
          status: t.status === 'VERIFIED' ? 'POSTED' : (t.status || 'POSTED'),
        },
      });
    }
  }

  return { syncedCount: orphanedTxs.length, createdVouchers };
};

const pendingEntryTypeToTransactionType = {
  RENT: 'INCOME',
  EXPENSE: 'EXPENSE',
  TRANSFER: 'TRANSFER',
  SALARY: 'EXPENSE',
  OTHER_INCOME: 'INCOME',
};

const pendingEntryTypeToReportCategory = {
  RENT: 'Rent',
  EXPENSE: 'Payments',
  TRANSFER: 'Transfer',
  SALARY: 'Payments',
  OTHER_INCOME: 'Other Income',
};

export const toPendingTransactionForDisplay = (entry) => ({
  _id: entry._id,
  date: entry.date,
  createdAt: entry.createdAt || entry.submittedAt || entry.date,
  voucherNo: entry.voucherNo || (entry._id ? `PENDING-${String(entry._id).slice(-6)}` : ''),
  detail: entry.detail || entry.entryData?.detail || entry.entryData?.narration || entry.entryType,
  amount: entry.amount,
  transactionType: pendingEntryTypeToTransactionType[entry.entryType] || 'EXPENSE',
  reportCategory: pendingEntryTypeToReportCategory[entry.entryType] || 'Payments',
  sourceModule: entry.entryType === 'RENT'
    ? 'RENT_RECEIVED'
    : entry.entryType === 'OTHER_INCOME'
      ? 'OTHER_INCOME'
      : entry.entryType,
  drAccountId: entry.entryType === 'RENT' || entry.entryType === 'OTHER_INCOME'
    ? (entry.receivingAccountId || entry.drAccountId)
    : entry.drAccountId,
  crAccountId: entry.crAccountId,
  categoryId: entry.categoryId,
  propertyId: entry.propertyId,
  unitId: entry.unitId,
  tenantId: entry.tenantId,
  rentMonth: entry.rentMonth || '',
  expenseClassification: entry.expenseClassification,
  reference: entry.referenceNumber || '',
  createdBy: { name: entry.submittedBy?.name || entry.submittedByName || 'System' },
  submittedByName: entry.submittedBy?.name || entry.submittedByName || 'System',
  status: 'PENDING_VERIFICATION',
  pendingStatus: entry.status,
  isPendingVerification: true,
});

/**
 * Query active unverified PendingEntry records (optionally scoped by date window, account, or search regex).
 * Always reads live staging records so edits, deletions, and verifications reflect immediately.
 */
export const getLivePendingEntries = async ({
  accountId = null,
  startDate = null,
  endDate = null,
  searchRegex = null,
  maxRows = null,
  maxTimeMS = null,
} = {}) => {
  const query = { status: { $in: ['PENDING_VERIFICATION', 'EDITED'] } };
  const andClauses = [];

  if (accountId) {
    andClauses.push({
      $or: [
        { drAccountId: accountId },
        { crAccountId: accountId },
        { receivingAccountId: accountId },
      ],
    });
  }

  if (startDate || endDate) {
    query.date = {};
    if (startDate) query.date.$gte = new Date(startDate);
    if (endDate) query.date.$lte = new Date(endDate);
  }

  if (searchRegex) {
    andClauses.push({
      $or: [
        { voucherNo: searchRegex },
        { detail: searchRegex },
        { referenceNumber: searchRegex },
        { submittedByName: searchRegex },
      ],
    });
  }

  if (andClauses.length) query.$and = andClauses;

  const q = PendingEntry.find(query)
    .populate({
      path: 'categoryId',
      select: 'name type isRentalHead parentCategoryId isMainHead propertyId unitId',
      populate: { path: 'parentCategoryId', select: 'name' },
    })
    .populate('propertyId', 'plazaName propertyName propertyCode units')
    .populate('tenantId', 'tenantName fullName name')
    .populate('drAccountId', 'name type')
    .populate('crAccountId', 'name type')
    .populate('receivingAccountId', 'name type')
    .populate('submittedBy', 'name email role')
    .sort({ date: 1, createdAt: 1, _id: 1 });

  if (maxRows) q.limit(maxRows);
  if (maxTimeMS) q.maxTimeMS(maxTimeMS);

  const entries = await q.lean();
  const mapped = entries.map((entry) => toPendingTransactionForDisplay(entry));
  if (!accountId) return mapped;

  // Guard against entries where receivingAccountId duplicates crAccountId (e.g. SALARY) without touching real Dr/Cr match
  const accountIdStr = accountId.toString();
  return mapped.filter(
    (item) =>
      item.drAccountId?._id?.toString() === accountIdStr ||
      item.drAccountId?.toString() === accountIdStr ||
      item.crAccountId?._id?.toString() === accountIdStr ||
      item.crAccountId?.toString() === accountIdStr
  );
};

export const buildPendingTransactionsQuery = (filters, transactionQuery) => {
  const { status, accountId, drAccountId, crAccountId } = filters;
  const pendingQuery = { status: { $in: ['PENDING_VERIFICATION', 'EDITED'] } };
  const clauses = [];

  if (transactionQuery.date) pendingQuery.date = transactionQuery.date;
  if (transactionQuery.voucherNo) pendingQuery.voucherNo = transactionQuery.voucherNo;
  if (transactionQuery.categoryId) pendingQuery.categoryId = transactionQuery.categoryId;
  if (transactionQuery.propertyId) pendingQuery.propertyId = transactionQuery.propertyId;
  if (transactionQuery.expenseClassification) pendingQuery.expenseClassification = transactionQuery.expenseClassification;

  if (accountId) {
    clauses.push({
      $or: [
        { drAccountId: accountId },
        { crAccountId: accountId },
        { receivingAccountId: accountId },
      ],
    });
  } else {
    if (drAccountId) clauses.push({ $or: [{ drAccountId }, { receivingAccountId: drAccountId }] });
    if (crAccountId) clauses.push({ $or: [{ crAccountId }, { receivingAccountId: crAccountId }] });
  }

  let allowedEntryTypes = null;
  if (filters.reportCategory && filters.reportCategory !== 'ALL') {
    const reportTypes = {
      Rent: ['RENT'],
      Payments: ['EXPENSE', 'SALARY'],
      Transfer: ['TRANSFER'],
      'Other Income': ['OTHER_INCOME'],
    };
    allowedEntryTypes = reportTypes[filters.reportCategory] || [];
  }

  if (filters.transactionType && filters.transactionType !== 'ALL') {
    const entryTypes = {
      INCOME: ['RENT', 'OTHER_INCOME'],
      EXPENSE: ['EXPENSE', 'SALARY'],
      TRANSFER: ['TRANSFER'],
    };
    const transactionTypes = entryTypes[filters.transactionType] || [];
    allowedEntryTypes = allowedEntryTypes
      ? allowedEntryTypes.filter((entryType) => transactionTypes.includes(entryType))
      : transactionTypes;
  }
  if (allowedEntryTypes) pendingQuery.entryType = { $in: allowedEntryTypes };

  if (status && status !== 'ALL') {
    if (['PENDING_VERIFICATION', 'EDITED'].includes(status)) {
      pendingQuery.status = status;
    } else if (['PENDING', 'UNVERIFIED'].includes(status)) {
      pendingQuery.status = { $in: ['PENDING_VERIFICATION', 'EDITED'] };
    } else {
      pendingQuery.status = '__NO_PENDING_MATCH__';
    }
  }

  if (filters.search?.trim()) {
    const searchRegex = { $regex: filters.search.trim(), $options: 'i' };
    clauses.push({
      $or: [
        { voucherNo: searchRegex },
        { detail: searchRegex },
        { referenceNumber: searchRegex },
        { submittedByName: searchRegex },
      ],
    });
  }

  if (clauses.length) pendingQuery.$and = clauses;
  return pendingQuery;
};

/**
 * Filtered, paginated central transaction ledger query with exact posted-only summary totals.
 */
export const getTransactionsFiltered = async (filters = {}) => {
  const {
    search,
    startDate,
    endDate,
    month,
    voucherNo,
    categoryId,
    reportCategory,
    drAccountId,
    crAccountId,
    accountId,
    propertyId,
    expenseClassification,
    transactionType,
    status,
    page = 1,
    limit = 50,
  } = filters;

  const query = {};

  // 1. Date / Month filtering (based on transaction date, NOT createdAt)
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split('-').map(Number);
    const { startDate, endDate } = getUtcMonthDateRange(y, m);
    query.date = { $gte: startDate, $lte: endDate };
  } else if (startDate || endDate) {
    query.date = {};
    if (startDate) {
      query.date.$gte = new Date(startDate);
    }
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      query.date.$lte = end;
    }
  }

  // 2. Voucher number exact or prefix
  if (voucherNo && voucherNo.trim()) {
    query.voucherNo = { $regex: voucherNo.trim(), $options: 'i' };
  }

  // 3. Category / Account Head
  if (categoryId) {
    query.categoryId = categoryId;
  }

  // 4. Report Category
  if (reportCategory && reportCategory !== 'ALL') {
    query.reportCategory = reportCategory;
  }

  // 5. Account filtering
  if (accountId) {
    query.$or = [{ drAccountId: accountId }, { crAccountId: accountId }];
  } else {
    if (drAccountId) query.drAccountId = drAccountId;
    if (crAccountId) query.crAccountId = crAccountId;
  }

  // 6. Property filtering
  if (propertyId) {
    query.propertyId = propertyId;
  }

  if (expenseClassification && expenseClassification !== 'ALL') {
    query.expenseClassification = expenseClassification;
  }

  // 7. Transaction Type filtering
  if (transactionType && transactionType !== 'ALL') {
    query.transactionType = transactionType;
  }

  // 8. Status filtering (Exclude REVERSED and VOID by default)
  if (status && status !== 'ALL') {
    query.status = status;
  } else if (!status) {
    query.status = { $nin: ['REVERSED', 'VOID'] };
  }

  // 9. Search string across detail, voucherNo, reference, checkedBy
  if (search && search.trim()) {
    const s = search.trim();
    const searchConditions = [
      { voucherNo: { $regex: s, $options: 'i' } },
      { detail: { $regex: s, $options: 'i' } },
      { reference: { $regex: s, $options: 'i' } },
      { checkedBy: { $regex: s, $options: 'i' } },
    ];
    if (query.$or) {
      query.$and = [{ $or: query.$or }, { $or: searchConditions }];
      delete query.$or;
    } else {
      query.$or = searchConditions;
    }
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
  const skip = (pageNum - 1) * limitNum;
  const pendingQuery = buildPendingTransactionsQuery(filters, query);
  const pendingLimit = skip + limitNum;

  // Execute pagination and query in parallel
  const [postedCount, pendingCount, postedTransactions, pendingEntries, allFilteredTxs] = await Promise.all([
    Transaction.countDocuments(query),
    PendingEntry.countDocuments(pendingQuery),
    Transaction.find(query)
      .populate({
        path: 'categoryId',
        select: 'name type isRentalHead parentCategoryId isMainHead',
        populate: { path: 'parentCategoryId', select: 'name' },
      })
      .populate('drAccountId', 'name type currentBalance bankName cashHolder')
      .populate('crAccountId', 'name type currentBalance bankName cashHolder')
      .populate('propertyId', 'plazaName location units')
      .populate('voucherId', 'voucherNumber voucherDate voucherType totalAmount status')
      .populate('createdBy', 'name email role')
      .sort({ date: -1, voucherNo: -1, createdAt: -1 })
      .limit(pendingLimit)
      .lean(),
    PendingEntry.find(pendingQuery)
      .populate({
        path: 'categoryId',
        select: 'name type isRentalHead parentCategoryId isMainHead',
        populate: { path: 'parentCategoryId', select: 'name' },
      })
      .populate('drAccountId', 'name type currentBalance bankName cashHolder')
      .populate('crAccountId', 'name type currentBalance bankName cashHolder')
      .populate('receivingAccountId', 'name type currentBalance bankName cashHolder')
      .populate('propertyId', 'plazaName location units')
      .populate('tenantId', 'tenantName fullName name')
      .populate('submittedBy', 'name email role')
      .sort({ date: -1, voucherNo: -1, createdAt: -1 })
      .limit(pendingLimit)
      .lean(),
    // Summary aggregation without pagination
    Transaction.find(query, {
      amount: 1,
      voucherNo: 1,
      voucherId: 1,
      transactionType: 1,
      reportCategory: 1,
      propertyId: 1,
      unitId: 1,
      expenseClassification: 1,
      status: 1,
    }).lean(),
  ]);

  const pendingTransactions = pendingEntries.map((entry) => ({
    ...toPendingTransactionForDisplay(entry),
    createdBy: entry.submittedBy || { name: entry.submittedByName || 'System' },
  }));
  const transactions = [...postedTransactions, ...pendingTransactions]
    .sort((a, b) => {
    const dateDifference = new Date(b.date || 0) - new Date(a.date || 0);
    if (dateDifference) return dateDifference;
    return String(b.voucherNo || '').localeCompare(String(a.voucherNo || ''));
    })
    .slice(skip, skip + limitNum);
  const totalRecords = postedCount + pendingCount;

  // Exact Summary Computations
  let filteredLineTotal = 0;
  let totalRentalIncome = 0;
  let totalOtherIncome = 0;
  let totalRentalExpenses = 0;
  let totalOtherExpenses = 0;
  let totalGeneralExpenses = 0;
  let totalPropertyOwnExpenses = 0;
  let totalUnitExpenses = 0;
  let totalTransfers = 0;

  const distinctVouchers = new Set();
  const voucherAmountsMap = new Map();

  for (const t of allFilteredTxs) {
    const amt = round2(t.amount || 0);
    filteredLineTotal = round2(filteredLineTotal + amt);

    const vnKey = (t.voucherNo || (t.voucherId ? t.voucherId.toString() : t._id.toString())).trim().toUpperCase();
    distinctVouchers.add(vnKey);
    // Track voucher amount (sum of lines for that voucher)
    voucherAmountsMap.set(vnKey, round2((voucherAmountsMap.get(vnKey) || 0) + amt));

    if (t.transactionType === 'INCOME') {
      if (t.reportCategory === 'Rent') {
        totalRentalIncome = round2(totalRentalIncome + amt);
      } else {
        totalOtherIncome = round2(totalOtherIncome + amt);
      }
    } else if (t.transactionType === 'EXPENSE') {
      const isOwnerPersonal =
        t.sourceModule === 'OWNER_PERSONAL' ||
        t.reportCategory === 'Owner Personal' ||
        isOwnerPersonalTransaction(t);
      if (isOwnerPersonal) {
        // Boss/Owner Personal expenses → Other Expenses only
        totalOtherExpenses = round2(totalOtherExpenses + amt);
        totalGeneralExpenses = round2(totalGeneralExpenses + amt);
      } else {
        // Property, unit, salary, and all other regular expenses → Rental Expenses
        const classification = t.expenseClassification
          || (t.unitId ? 'UNIT_EXPENSE' : t.propertyId ? 'PROPERTY_OWN_EXPENSE' : 'GENERAL_EXPENSE');
        if (classification === 'PROPERTY_OWN_EXPENSE') {
          totalPropertyOwnExpenses = round2(totalPropertyOwnExpenses + amt);
          totalRentalExpenses = round2(totalRentalExpenses + amt);
        } else if (classification === 'UNIT_EXPENSE') {
          totalUnitExpenses = round2(totalUnitExpenses + amt);
          totalRentalExpenses = round2(totalRentalExpenses + amt);
        } else {
          totalGeneralExpenses = round2(totalGeneralExpenses + amt);
          totalRentalExpenses = round2(totalRentalExpenses + amt);
        }
      }
    } else if (t.transactionType === 'TRANSFER') {
      totalTransfers = round2(totalTransfers + amt);
    }
  }

  // Voucher Total: Sum of distinct voucher total amounts
  let filteredVoucherTotal = 0;
  for (const amt of voucherAmountsMap.values()) {
    filteredVoucherTotal = round2(filteredVoucherTotal + amt);
  }

  return {
    pagination: {
      total: totalRecords,
      page: pageNum,
      limit: limitNum,
      pages: Math.ceil(totalRecords / limitNum),
    },
    pendingEntryCount: pendingCount,
    summary: {
      filteredLineTotal,
      filteredVoucherTotal,
      uniqueVouchersCount: distinctVouchers.size,
      totalRentalIncome,
      totalOtherIncome,
      totalRentalExpenses,
      totalOtherExpenses,
      totalGeneralExpenses,
      totalPropertyOwnExpenses,
      totalUnitExpenses,
      totalTransfers,
      totalFinancialActivity: round2(filteredLineTotal),
    },
    transactions,
  };
};

/**
 * Synchronize Account.currentBalance with active non-reversed transactions.
 * Calculates openingBalance + sum(DR) - sum(CR) from all active transactions.
 * @param {Array<string|ObjectId>|Set<string|ObjectId>} accountIds
 */
export const syncAccountBalances = async (accountIds) => {
  if (!accountIds) return [];
  const idArray = Array.from(accountIds instanceof Set ? accountIds : accountIds)
    .filter(Boolean)
    .map((id) => id.toString());
  if (idArray.length === 0) return [];

  const updated = [];
  for (const accId of idArray) {
    const account = await Account.findById(accId);
    if (!account) continue;

    const activeTxs = await Transaction.find({
      $or: [{ drAccountId: accId }, { crAccountId: accId }],
      $nor: [{ status: /^REVERSED$/i }, { status: /^VOID$/i }],
    })
      .select('drAccountId crAccountId amount')
      .lean();

    let netMovement = 0;
    for (const tx of activeTxs) {
      const amount = Number(tx.amount) || 0;
      if (tx.drAccountId?.toString() === accId) netMovement += amount;
      if (tx.crAccountId?.toString() === accId) netMovement -= amount;
    }

    const calculatedBalance = round2((account.openingBalance || 0) + netMovement);
    account.currentBalance = calculatedBalance;
    await account.save();
    updated.push(account);
  }
  return updated;
};

export default {
  createTransaction,
  createVoucherWithLines,
  suggestNextVoucherNumber,
  syncLegacyTransactionsToVouchers,
  getTransactionsFiltered,
  getAccountRunningLedger,
  getMonthlyOpeningClosingMatrix,
  getHeadWiseExpenseReport,
  syncAccountBalances,
  round2,
};
