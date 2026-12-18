import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getBankStatementHeading,
  getLiquidityLedgerAmounts,
  getLiquidityStatementAmounts,
} from '../services/ledgerPresentation.js';
import { toPendingTransactionForDisplay, buildPendingTransactionsQuery } from '../services/ledgerService.js';
import { PDFDocument } from 'pdf-lib';
import { generateMonthlyFundsReportFallback } from '../services/fundsReportPdfFallback.js';

const bankAccountId = 'bank-account';

test('liquidity ledger presents expenses and salary payments as debit/out', () => {
  const amounts = getLiquidityLedgerAmounts({
    drAccountId: 'salary-expense',
    crAccountId: bankAccountId,
    amount: 12500,
  }, bankAccountId);

  assert.deepEqual(amounts, {
    debit: 12500,
    credit: 0,
    balanceChange: -12500,
  });
});

test('liquidity ledger presents rent and other income as credit/in', () => {
  const amounts = getLiquidityLedgerAmounts({
    drAccountId: bankAccountId,
    crAccountId: 'income-clearing',
    amount: 8400,
  }, bankAccountId);

  assert.deepEqual(amounts, {
    debit: 0,
    credit: 8400,
    balanceChange: 8400,
  });
});

test('liquidity ledger preserves normal account balance movement on transfers', () => {
  const outgoing = getLiquidityLedgerAmounts({
    drAccountId: 'cash-account',
    crAccountId: bankAccountId,
    amount: 2500,
  }, bankAccountId);
  const incoming = getLiquidityLedgerAmounts({
    drAccountId: bankAccountId,
    crAccountId: 'cash-account',
    amount: 2500,
  }, bankAccountId);

  assert.equal(outgoing.debit, 2500);
  assert.equal(outgoing.credit, 0);
  assert.equal(outgoing.balanceChange, -2500);
  assert.equal(incoming.debit, 0);
  assert.equal(incoming.credit, 2500);
  assert.equal(incoming.balanceChange, 2500);
});

test('monthly bank and cash statements show expenses as debit/out', () => {
  assert.deepEqual(getLiquidityStatementAmounts({
    drAmount: 0,
    crAmount: 12500,
    counterpartyAccount: 'Salary Expense',
  }, 'Cash in Hand'), {
    debit: 12500,
    credit: 0,
    debitAccount: 'Salary Expense',
    creditAccount: 'Cash in Hand',
  });
});

test('monthly bank and cash statements show rent and other income as credit/in', () => {
  assert.deepEqual(getLiquidityStatementAmounts({
    drAmount: 8400,
    crAmount: 0,
    counterpartyAccount: 'Rental Income',
  }, 'Cash in Hand'), {
    debit: 0,
    credit: 8400,
    debitAccount: 'Cash in Hand',
    creditAccount: 'Rental Income',
  });
});

test('monthly bank statement headings use the holder named in each account', () => {
  assert.deepEqual(getBankStatementHeading('UBL (Saba Kamran)', 'BANK'), {
    title: 'UBL',
    subtitle: 'Saba Kamran',
  });
  assert.deepEqual(getBankStatementHeading('ABL (Abida Ijaz)', 'BANK'), {
    title: 'Allied Bank',
    subtitle: 'Abida Ijaz',
  });
});

test('monthly bank statement headings preserve existing Uraan and Kamran labels', () => {
  assert.deepEqual(getBankStatementHeading('UBL (Uraan Ventures)', 'BANK'), {
    title: 'UBL',
    subtitle: 'Uraan Ventures',
  });
  assert.deepEqual(getBankStatementHeading('ABL (Kamran Ijaz Sb)', 'BANK'), {
    title: 'Allied Bank',
    subtitle: 'Kamran Ijaz Sb',
  });
});

test('pending ledger display rows retain edited values and remain explicitly unverified', () => {
  const pending = toPendingTransactionForDisplay({
    _id: 'pending-1',
    entryType: 'EXPENSE',
    status: 'EDITED',
    date: new Date('2026-06-01T00:00:00.000Z'),
    voucherNo: 'EXP-101',
    detail: 'Updated generator repair',
    amount: 1250,
    categoryId: { _id: 'category-1', name: 'Repairs' },
    drAccountId: { _id: 'account-1', name: 'Repairs' },
    crAccountId: { _id: 'account-2', name: 'Cash' },
    submittedByName: 'Sarfraz',
  });

  assert.equal(pending.detail, 'Updated generator repair');
  assert.equal(pending.amount, 1250);
  assert.equal(pending.status, 'PENDING_VERIFICATION');
  assert.equal(pending.pendingStatus, 'EDITED');
  assert.equal(pending.isPendingVerification, true);
  assert.equal(pending.reportCategory, 'Payments');
});

test('buildPendingTransactionsQuery supports PENDING/UNVERIFIED filters and excludes verified status', () => {
  const pendingFilter = buildPendingTransactionsQuery({ status: 'PENDING' }, {});
  assert.deepEqual(pendingFilter.status, { $in: ['PENDING_VERIFICATION', 'EDITED'] });

  const unverifiedFilter = buildPendingTransactionsQuery({ status: 'UNVERIFIED' }, {});
  assert.deepEqual(unverifiedFilter.status, { $in: ['PENDING_VERIFICATION', 'EDITED'] });

  const verifiedFilter = buildPendingTransactionsQuery({ status: 'VERIFIED' }, {});
  assert.equal(verifiedFilter.status, '__NO_PENDING_MATCH__');
});

test('salary pending display keeps clearing account as Dr so credit-from bank stays outflow', () => {
  const salaryPending = toPendingTransactionForDisplay({
    _id: 'pending-sal-1',
    entryType: 'SALARY',
    status: 'PENDING_VERIFICATION',
    date: new Date('2026-12-10T07:00:00.000Z'),
    voucherNo: '',
    detail: 'December Salary - Test Staff',
    amount: 45000,
    drAccountId: { _id: 'clearing-1', name: 'Salary Expense Clearing' },
    crAccountId: { _id: 'bank-1', name: 'UBL (Uraan Ventures)' },
    receivingAccountId: { _id: 'bank-1', name: 'UBL (Uraan Ventures)' },
    submittedByName: 'Sarfraz Khan',
  });

  assert.equal(salaryPending.drAccountId._id, 'clearing-1');
  assert.equal(salaryPending.crAccountId._id, 'bank-1');
  assert.equal(salaryPending.voucherNo, 'PENDING--sal-1');
  assert.equal(salaryPending.isPendingVerification, true);
});

test('monthly funds PDF fallback renders unverified master journal and statement entries safely', async () => {
  const buf = await generateMonthlyFundsReportFallback({
    periodName: '2026-12',
    monthNameYear: 'December-2026',
    asOfDate: '31-December-2026',
    generatedDate: '18-Dec-26',
    reportStatus: 'DRAFT',
    macro: {},
    rentalFinancial: {},
    financial40AB: {},
    otherFinancial: {},
    page2Matrix: { rows: [], totals: {} },
    page3Tenancy: { plazas: [], totals: {} },
    masterJournal: {
      pendingCount: 1,
      sections: [
        {
          category: 'Payments',
          vouchers: [
            {
              date: '18-12-26',
              vn: 'PT-009-12-26',
              head: 'Office Maintenance',
              dr: 'Office Maintenance',
              cr: 'UBL (Uraan Ventures)',
              amount: 12000,
              detail: 'Unverified plumbing work',
              isPendingVerification: true,
            },
          ],
        },
      ],
    },
    headWiseReport: { groups: [], grandTotal: 0 },
    accountStatements: [
      {
        bankOrCashTitle: 'UBL',
        accountSubtitle: 'Uraan Ventures',
        accountNumber: '1234',
        priorDate: '30-11-26',
        openingBalance: 100000,
        totalDr: 0,
        totalCr: 0,
        closingBalance: 100000,
        pendingEntryCount: 1,
        entries: [
          {
            date: '18-Dec-26',
            vn: 'PT-009-12-26',
            detail: 'Unverified plumbing work',
            debit: 12000,
            credit: 0,
            balance: 100000,
            isPendingVerification: true,
          },
        ],
      },
    ],
  });

  const doc = await PDFDocument.load(buf);
  assert.ok(doc.getPageCount() >= 3);
});
