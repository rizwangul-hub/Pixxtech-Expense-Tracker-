import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatSalaryMonth,
  groupSalaryPaymentsByAccount,
  getSalaryPaymentDetail,
  getSalaryPaymentPeriod,
  getUtcMonthDateRange,
  getUtcMonthEndDate,
  getUtcMonthKey,
  normalizeBusinessPaymentDate,
} from '../services/salaryReportingService.js';
import {
  buildExternalEmployeeSalaryLedgerEntries,
  doesSalaryEntryMatchEmployee,
  getPayrollPendingPaymentAdjustment,
  hasPayrollFinancialChanges,
  inferSalaryMonthFromDetail,
} from '../services/staffPayrollService.js';
import Employee from '../models/Employee.js';
import Payroll from '../models/Payroll.js';
import Transaction from '../models/Transaction.js';
import PendingEntry from '../models/PendingEntry.js';
import { getEmployeeLedger } from '../controllers/payrollController.js';

const cases = [
  {
    name: 'August salary paid in August',
    salaryMonth: '2026-08',
    paymentDate: '2026-08-31T12:00:00.000Z',
    expectedFinancialMonth: '2026-08',
  },
  {
    name: 'Sabir Nawaz August salary paid in September',
    employeeName: 'Sabir Nawaz',
    salaryMonth: '2026-08',
    paymentDate: '2026-09-15T12:00:00.000Z',
    expectedFinancialMonth: '2026-09',
  },
  {
    name: 'September salary paid in September',
    salaryMonth: '2026-09',
    paymentDate: '2026-09-30T12:00:00.000Z',
    expectedFinancialMonth: '2026-09',
  },
  {
    name: 'October salary paid in September as advance',
    salaryMonth: '2026-10',
    paymentDate: '2026-09-25T12:00:00.000Z',
    expectedFinancialMonth: '2026-09',
  },
  {
    name: 'August salary paid in October',
    salaryMonth: '2026-08',
    paymentDate: '2026-10-02T12:00:00.000Z',
    expectedFinancialMonth: '2026-10',
  },
];

const isTransactionInMonth = (transaction, month) => {
  const { startDate, endDate } = getUtcMonthDateRange(...month.split('-').map(Number));
  const date = new Date(transaction.date);
  return date >= startDate && date <= endDate;
};

for (const scenario of cases) {
  test(`salary financial reporting uses payment date: ${scenario.name}`, () => {
    const payment = {
      date: scenario.paymentDate,
      amount: 38000,
      salaryForMonth: scenario.salaryMonth,
      employeeName: scenario.employeeName || 'Test Employee',
    };
    const paymentPeriod = getSalaryPaymentPeriod(payment.salaryForMonth, payment.date);

    assert.equal(paymentPeriod.salaryForMonth, scenario.salaryMonth);
    assert.equal(paymentPeriod.paymentMonth, scenario.expectedFinancialMonth);
    assert.equal(isTransactionInMonth(payment, scenario.expectedFinancialMonth), true);
    assert.equal(isTransactionInMonth(payment, scenario.salaryMonth), scenario.salaryMonth === scenario.expectedFinancialMonth);

    const reportMonths = ['2026-08', '2026-09', '2026-10']
      .filter((month) => isTransactionInMonth(payment, month));
    assert.deepEqual(reportMonths, [scenario.expectedFinancialMonth]);
  });
}

test('advance salary is explicitly labeled and retains its salary period', () => {
  const details = getSalaryPaymentDetail({
    employeeName: 'Sabir Nawaz',
    salaryMonth: '2026-10',
    paymentDate: '2026-09-25T12:00:00.000Z',
  });

  assert.match(details, /ADVANCE SALARY/);
  assert.match(details, /Sabir Nawaz/);
  assert.match(details, /October 2026 Salary/);
  assert.match(details, /paid 2026-09/);
  assert.equal(formatSalaryMonth('2026-08'), 'August 2026');
});

test('salary paid during its salary month is treated as an advance in that payment month', () => {
  const paymentDate = '2026-09-05T12:00:00.000Z';
  const period = getSalaryPaymentPeriod('2026-09', paymentDate);
  const detail = getSalaryPaymentDetail({
    employeeName: 'Sabir Nawaz',
    salaryMonth: '2026-09',
    paymentDate,
  });

  assert.equal(period.salaryForMonth, '2026-09');
  assert.equal(period.paymentMonth, '2026-09');
  assert.equal(period.classification, 'ADVANCE_SALARY');
  assert.match(detail, /^ADVANCE SALARY/);
  assert.match(detail, /September 2026 Salary/);
});

test('missing historical payment dates are flagged without inferring a salary-month date', () => {
  const paymentPeriod = getSalaryPaymentPeriod('2026-08', null);

  assert.equal(paymentPeriod.salaryForMonth, '2026-08');
  assert.equal(paymentPeriod.paymentMonth, null);
  assert.equal(paymentPeriod.requiresPaymentDateCorrection, true);
});

test('reversing installments returns one pending amount per original payment account', () => {
  const transactions = [
    { crAccountId: 'bank-a', drAccountId: 'clearing', amount: 12000 },
    { crAccountId: 'bank-a', drAccountId: 'clearing', amount: 8000 },
    { crAccountId: 'cash-b', drAccountId: 'clearing', amount: 5000 },
  ];
  const payments = groupSalaryPaymentsByAccount(transactions);

  assert.equal(payments.size, 2);
  assert.equal(payments.get('bank-a').amount, 20000);
  assert.equal(payments.get('cash-b').amount, 5000);
  assert.equal([...payments.values()].reduce((sum, payment) => sum + payment.amount, 0), 25000);
});

test('date-only payment picker values stay in the selected Pakistan business month', () => {
  const normalized = normalizeBusinessPaymentDate('2026-09-15');
  assert.equal(getUtcMonthKey(normalized), '2026-09');
  const { startDate, endDate } = getUtcMonthDateRange(2026, 9);
  assert.equal(normalized >= startDate && normalized <= endDate, true);
});

test('monthly report end dates use the actual last day of the selected month', () => {
  assert.equal(getUtcMonthEndDate(2026, 9).toISOString(), '2026-09-30T00:00:00.000Z');
  assert.equal(getUtcMonthEndDate(2026, 8).toISOString(), '2026-08-31T00:00:00.000Z');
  assert.equal(getUtcMonthEndDate(2024, 2).toISOString(), '2024-02-29T00:00:00.000Z');
});

test('late-evening Pakistan time on the 1st counts in that month, not the prior UTC month', () => {
  const paymentInstant = new Date('2026-09-01T00:30:00.000+05:00');
  assert.equal(getUtcMonthKey(paymentInstant), '2026-09');
  const { startDate, endDate } = getUtcMonthDateRange(2026, 9);
  assert.equal(paymentInstant >= startDate && paymentInstant <= endDate, true);
});

test('correcting an unpaid LOP deduction updates the full pending salary payment', () => {
  const adjustments = getPayrollPendingPaymentAdjustment({
    pendingEntries: [{ amount: 94355 }],
    previousNetPayable: 94355,
    nextNetPayable: 94500,
  });

  assert.equal(adjustments[0].amount, 94500);
  assert.equal(
    hasPayrollFinancialChanges(
      { basicSalary: 100000, allowance: 0, loanDeduction: 0, lopDeduction: 5645, otherDeduction: 0 },
      { basicSalary: 100000, allowance: 0, loanDeduction: 0, lopDeduction: 5500, otherDeduction: 0 }
    ),
    true
  );
});

test('LOP correction preserves partial pending installments and rejects salary below paid amount', () => {
  assert.deepEqual(
    getPayrollPendingPaymentAdjustment({
      pendingEntries: [{ amount: 10000 }],
      previousNetPayable: 50000,
      nextNetPayable: 50145,
    }).map(({ amount }) => amount),
    [10000]
  );

  assert.throws(
    () => getPayrollPendingPaymentAdjustment({
      pendingEntries: [],
      previousNetPayable: 50000,
      nextNetPayable: 40000,
      verifiedPaidAmount: 45000,
    }),
    /cannot be less than the amount already paid/
  );
});

test('inferSalaryMonthFromDetail extracts month across voucher narration styles', () => {
  assert.equal(inferSalaryMonthFromDetail('Paid salary to Sarfraz Khan for the month of November 2026 via ABL (Uraan Ventures).'), '2026-11');
  assert.equal(inferSalaryMonthFromDetail('Salary paid to Abdul Rafey m/o nov.26'), '2026-11');
  assert.equal(inferSalaryMonthFromDetail('Payment for period 10/26 disbursed via cash'), '2026-10');
  assert.equal(inferSalaryMonthFromDetail('Advance salary 2026-12'), '2026-12');
  assert.equal(inferSalaryMonthFromDetail('Paid office fuel charges'), null);
});

test('buildExternalEmployeeSalaryLedgerEntries matches voucher payouts for Sarfraz & other staff without duplicates or non-salary leakage', () => {
  const sarfraz = { _id: 'emp-sarfraz', name: 'Sarfraz Khan' };
  const nausheen = { _id: 'emp-nausheen', name: 'Miss Nausheen' };
  const rizwan = { _id: 'emp-rizwan', name: 'Rizwan Ullah' };
  const usmanS = { _id: 'emp-usman-s', name: 'Usman Salah Udin' };
  const hafizUsman = { _id: 'emp-hafiz-usman', name: 'Hafiz Usman (Qari sb)' };
  const allEmployees = [sarfraz, nausheen, rizwan, usmanS, hafizUsman];

  const salaryMain = { _id: 'cat-salary', name: 'Salary', isMainHead: true };
  const sarfrazCat = { _id: 'cat-sarfraz', name: 'Sarfraz Khan', parentCategoryId: salaryMain };
  const nausheenCat = { _id: 'cat-nausheen', name: 'Miss Nausheen', parentCategoryId: salaryMain };
  const fuelCat = { _id: 'cat-fuel', name: 'Sarfraz Fuel Expense', parentCategoryId: { _id: 'cat-office', name: 'Bahria Town Office Expenses' } };
  const foundationCat = { _id: 'cat-found-sal', name: 'Abida Ijaz Foundation Salaries', parentCategoryId: { _id: 'cat-found', name: 'Abida Ijaz Foundation' } };

  const sarfrazPayrolls = [
    {
      _id: 'pay-nov-sarfraz',
      employeeId: sarfraz._id,
      payrollMonth: '2026-11',
      netPayable: 55000,
      totalInstallmentsPaid: 20000,
      paymentStatus: 'PARTIAL_PAYMENT',
      salaryInstallments: [
        { amount: 20000, voucherNo: 'PT-422-12-26', transactionId: 'tx-422', paymentDate: new Date('2026-12-03T07:00:00Z') },
      ],
    },
  ];

  const postedTransactions = [
    // Already in salaryInstallments -> must not duplicate
    {
      _id: 'tx-422',
      date: new Date('2026-12-03T07:00:00Z'),
      voucherNo: 'PT-422-12-26',
      detail: 'Salary - Sarfraz Khan - November 2026 Salary (paid 2026-12)',
      amount: 20000,
      categoryId: sarfrazCat,
      crAccountId: { name: 'Bank Al Falah (Kamran Ijaz Sb)' },
      status: 'VERIFIED',
    },
    // Direct voucher payout (not in Payroll.salaryInstallments) -> MUST appear!
    {
      _id: 'tx-511',
      date: new Date('2026-12-14T07:00:00Z'),
      voucherNo: 'PT-511-12-26',
      detail: 'Paid salary to Sarfraz Khan for the month of November 2026 via ABL (Uraan Ventures).',
      amount: 35000,
      categoryId: sarfrazCat,
      crAccountId: { name: 'ABL (Uraan Ventures)' },
      status: 'VERIFIED',
    },
    // Non-salary fuel expense mentioning Sarfraz -> must NEVER appear in salary ledger
    {
      _id: 'tx-442',
      date: new Date('2026-12-03T07:00:00Z'),
      voucherNo: 'PT-442-12-26',
      detail: 'paid to sarfraz fuel expense',
      amount: 450,
      categoryId: fuelCat,
      crAccountId: { name: 'Bank Al Falah (Kamran Ijaz Sb)' },
      status: 'VERIFIED',
    },
    // Foundation salary -> must NEVER appear in Sarfraz or other staff ledger
    {
      _id: 'tx-406',
      date: new Date('2026-12-02T07:00:00Z'),
      voucherNo: 'PT-406-12-26',
      detail: 'Being salary paid to Abida Ijaz Foundation for November 2026',
      amount: 100000,
      categoryId: foundationCat,
      crAccountId: { name: 'Cash in Hand (Malik Naveed)' },
      status: 'VERIFIED',
    },
    // Other employees via main Salary category or typo spacing
    {
      _id: 'tx-492',
      date: new Date('2026-12-14T07:00:00Z'),
      voucherNo: 'PT-492-12-26',
      detail: 'Being salary payment processed to Nausheen for the period November 2026 via ABL Uraan venture',
      amount: 31000,
      categoryId: nausheenCat,
      crAccountId: { name: 'ABL (Uraan Ventures)' },
      status: 'VERIFIED',
    },
    {
      _id: 'tx-497',
      date: new Date('2026-12-14T07:00:00Z'),
      voucherNo: 'PT-497-12-26',
      detail: 'Being salary payment processed toRizwan Ullah for the period November 2026 via ABL Uraan venture',
      amount: 40000,
      categoryId: salaryMain,
      crAccountId: { name: 'ABL (Uraan Ventures)' },
      status: 'VERIFIED',
    },
    {
      _id: 'tx-414',
      date: new Date('2026-12-03T07:00:00Z'),
      voucherNo: 'PT-414-12-26',
      detail: 'Salary - Hafiz Usman (Qari sb) - November 2026 Salary (paid 2026-12)',
      amount: 5000,
      categoryId: salaryMain,
      crAccountId: { name: 'Bank Al Falah (Kamran Ijaz Sb)' },
      status: 'VERIFIED',
    },
  ];

  const sarfrazExt = buildExternalEmployeeSalaryLedgerEntries({
    employee: sarfraz,
    allEmployees,
    payrollDocs: sarfrazPayrolls,
    postedTransactions,
    pendingSalaryEntries: [],
  });
  assert.equal(sarfrazExt.length, 1);
  assert.equal(sarfrazExt[0].voucherNo, 'PT-511-12-26');
  assert.equal(sarfrazExt[0].paidAmount, 35000);
  assert.equal(sarfrazExt[0].salaryForMonth, '2026-11');
  assert.equal(sarfrazExt[0].paidFromAccount, 'ABL (Uraan Ventures)');

  const nausheenExt = buildExternalEmployeeSalaryLedgerEntries({
    employee: nausheen,
    allEmployees,
    payrollDocs: [],
    postedTransactions,
  });
  assert.deepEqual(nausheenExt.map((e) => e.voucherNo), ['PT-492-12-26']);

  const rizwanExt = buildExternalEmployeeSalaryLedgerEntries({
    employee: rizwan,
    allEmployees,
    payrollDocs: [],
    postedTransactions,
  });
  assert.deepEqual(rizwanExt.map((e) => e.voucherNo), ['PT-497-12-26']);

  // Disambiguation: Hafiz Usman entry must NOT show in Usman Salah Udin's ledger
  assert.equal(doesSalaryEntryMatchEmployee(postedTransactions[6], hafizUsman, allEmployees), true);
  assert.equal(doesSalaryEntryMatchEmployee(postedTransactions[6], usmanS, allEmployees), false);
});

test('getEmployeeLedger includes voucher-paid salary & unverified entries without corrupting official pending balance', async (t) => {
  const sarfraz = {
    _id: 'emp-sarfraz-1',
    name: 'Sarfraz Khan',
    employeeCode: 'EMP-001',
    designation: 'Accountant',
    department: 'Accounts',
    basicSalary: 55000,
    loanBalance: 0,
  };
  const chain = (rows) => ({
    select() { return this; },
    sort() { return this; },
    populate() { return this; },
    lean: async () => rows,
  });

  t.mock.method(Employee, 'findById', () => chain(sarfraz));
  t.mock.method(Employee, 'find', () => chain([sarfraz]));
  t.mock.method(Payroll, 'find', () => chain([
    {
      _id: 'pay-nov',
      employeeId: sarfraz._id,
      payrollMonth: '2026-11',
      grossSalary: 55000,
      netPayable: 55000,
      totalInstallmentsPaid: 20000,
      paymentStatus: 'PARTIAL_PAYMENT',
      salaryInstallments: [
        {
          amount: 20000,
          paymentDate: new Date('2026-12-03T07:00:00Z'),
          paidFromAccountName: 'Bank Al Falah (Kamran Ijaz Sb)',
          voucherNo: 'PT-422-12-26',
          transactionId: 'tx-422',
        },
      ],
    },
  ]));
  t.mock.method(Transaction, 'find', () => chain([
    {
      _id: 'tx-511',
      date: new Date('2026-12-14T07:00:00Z'),
      voucherNo: 'PT-511-12-26',
      detail: 'Paid salary to Sarfraz Khan for the month of November 2026 via ABL (Uraan Ventures).',
      amount: 35000,
      transactionType: 'EXPENSE',
      categoryId: {
        _id: 'cat-sarfraz',
        name: 'Sarfraz Khan',
        parentCategoryId: { _id: 'cat-sal', name: 'Salary' },
      },
      crAccountId: { _id: 'acc-abl', name: 'ABL (Uraan Ventures)' },
      status: 'VERIFIED',
    },
  ]));
  t.mock.method(PendingEntry, 'find', () => chain([
    {
      _id: 'pend-1',
      entryType: 'SALARY',
      status: 'PENDING_VERIFICATION',
      date: new Date('2026-12-20T07:00:00Z'),
      rentMonth: '2026-12',
      voucherNo: 'PT-525-12-26',
      detail: 'Advance salary - Sarfraz Khan',
      amount: 5000,
      tenantId: sarfraz._id,
      crAccountId: { _id: 'acc-abl', name: 'ABL (Uraan Ventures)' },
      submittedByName: 'Sarfraz Khan',
    },
  ]));

  let payload;
  await getEmployeeLedger(
    { params: { employeeId: sarfraz._id } },
    {
      status() { return this; },
      json(body) { payload = body; return body; },
    }
  );

  assert.equal(payload.success, true);
  assert.equal(payload.data.summary.totalAccrued, 55000);
  assert.equal(payload.data.summary.totalPaid, 55000);
  assert.equal(payload.data.summary.pendingBalance, 0);
  assert.equal(payload.data.summary.pendingEntryCount, 1);
  assert.equal(payload.data.summary.pendingAmount, 5000);

  const vouchers = payload.data.ledger.map((row) => row.voucherNo);
  assert.ok(vouchers.includes('PT-422-12-26'));
  assert.ok(vouchers.includes('PT-511-12-26'));
  assert.ok(vouchers.includes('PT-525-12-26'));
  const unverifiedRow = payload.data.ledger.find((row) => row.voucherNo === 'PT-525-12-26');
  assert.equal(unverifiedRow.status, 'UNVERIFIED');
  assert.equal(unverifiedRow.isPendingVerification, true);
  assert.equal(unverifiedRow.runningPendingBalance, 0);
});
