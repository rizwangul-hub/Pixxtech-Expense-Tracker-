import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { applyCpanelStdinGuard } from '../utils/cpanelRuntimeFix.js';
import {
  createIsolatedFontconfig,
  getLocalBrowserExecutablePath,
  resolveChromiumRuntimeDir,
} from '../utils/puppeteerLauncher.js';

test('cpanelRuntimeFix: replaces throwing process.stdin with safe Readable stream', () => {
  const originalDesc = Object.getOwnPropertyDescriptor(process, 'stdin');
  try {
    Object.defineProperty(process, 'stdin', {
      configurable: true,
      get() {
        const err = new Error('open EEXIST');
        err.code = 'EEXIST';
        throw err;
      },
    });

    assert.doesNotThrow(() => applyCpanelStdinGuard());
    assert.equal(typeof process.stdin.on, 'function');
  } finally {
    if (originalDesc) {
      Object.defineProperty(process, 'stdin', originalDesc);
    }
  }
});

test('puppeteerLauncher: resolves a writable isolated runtime directory outside Vercel', () => {
  const prevVercel = process.env.VERCEL;
  try {
    delete process.env.VERCEL;
    const dir = resolveChromiumRuntimeDir();
    assert.ok(dir.includes('chromium-runtime'));
    assert.equal(fs.existsSync(dir), true);
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
  }
});

test('puppeteerLauncher: respects PUPPETEER_EXECUTABLE_PATH when file exists', () => {
  const prev = process.env.PUPPETEER_EXECUTABLE_PATH;
  try {
    process.env.PUPPETEER_EXECUTABLE_PATH = process.execPath;
    assert.equal(getLocalBrowserExecutablePath(), process.execPath);
  } finally {
    if (prev === undefined) delete process.env.PUPPETEER_EXECUTABLE_PATH;
    else process.env.PUPPETEER_EXECUTABLE_PATH = prev;
  }
});

test('puppeteerLauncher: creates isolated fontconfig pointing to extracted fonts directory', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fontconfig-test-'));
  try {
    const fakeFontsDir = path.join(tmpRoot, 'extract', 'fonts');
    const fakeUserDir = path.join(tmpRoot, 'profile');
    fs.mkdirSync(fakeFontsDir, { recursive: true });
    fs.mkdirSync(fakeUserDir, { recursive: true });

    const { fontConfigDir, fontConfigFile } = createIsolatedFontconfig(fakeUserDir, fakeFontsDir);
    assert.equal(fs.existsSync(fontConfigFile), true);
    assert.equal(fontConfigDir, path.dirname(fontConfigFile));

    const xml = fs.readFileSync(fontConfigFile, 'utf8');
    assert.ok(xml.includes(`<dir>${fakeFontsDir}</dir>`));
    assert.ok(xml.includes(`<dir>${path.join(fakeFontsDir, 'fonts')}</dir>`));
    assert.ok(xml.includes('<family>Open Sans</family>'));
    assert.ok(xml.includes(`<cachedir>${path.join(fakeUserDir, 'fontconfig-cache')}</cachedir>`));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

import pdfAssert from 'node:assert/strict';
import { test as pdfTest } from 'node:test';
import { PDFDocument as PdfLibDocument } from 'pdf-lib';
import { buildSparticuzLaunchArgs as buildLaunchArgs, isConstrainedLinuxHost as checkConstrainedHost } from '../utils/puppeteerLauncher.js';
import { generateMonthlyFundsReportFallback as generateFundsFallback } from '../services/fundsReportPdfFallback.js';

pdfTest('buildSparticuzLaunchArgs enforces clean headless shell & LVE bounds', () => {
  const singleArgs = buildLaunchArgs({ singleProcess: true });
  pdfAssert.ok(singleArgs.includes('--headless'), 'Must include exact --headless flag');
  pdfAssert.ok(
    !singleArgs.some((a) => a.startsWith('--headless=')),
    'Must not emit --headless=new or --headless=shell'
  );
  pdfAssert.ok(singleArgs.includes('--no-sandbox'));
  pdfAssert.ok(singleArgs.includes('--single-process'));
  pdfAssert.ok(singleArgs.includes('--renderer-process-limit=1'));
  pdfAssert.ok(singleArgs.includes('--js-flags=--max-old-space-size=128'));

  const disableFeaturesArg = singleArgs.find((a) => a.startsWith('--disable-features='));
  pdfAssert.ok(disableFeaturesArg && disableFeaturesArg.includes('PdfOopif'));

  const multiArgs = buildLaunchArgs({ singleProcess: false });
  pdfAssert.ok(!multiArgs.includes('--single-process'), 'singleProcess:false must omit --single-process');
  pdfAssert.ok(multiArgs.includes('--headless'));
});

pdfTest('generateMonthlyFundsReportFallback produces valid multi-page PDF with attachments & Unicode sanitization', async () => {
  const attachedPdf = await PdfLibDocument.create();
  attachedPdf.addPage([595.28, 841.89]);
  const attachedPdfBuffer = Buffer.from(await attachedPdf.save());

  const png1x1 =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const sampleData = {
    periodName: 'November 2026',
    monthNameYear: 'November 2026',
    asOfDate: '2026-11-30',
    generatedDate: '2026-11-30',
    reportStatus: 'DRAFT',
    dataEnteredByName: 'Sarfraz Khan',
    checkedByName: 'Khurshid Alam',
    preparedByName: 'Finance Team',
    macro: {
      totalRentalIncomeReceived: 500000,
      totalOtherReceipts: 50000,
      totalAmountAvailable: 550000,
      generalExpenses: 25000,
      propertyOwnExpenses: 15000,
      unitExpenses: 10000,
      totalNetExpenses: 50000,
      closingAvailableBalance: 500000,
    },
    rentalFinancial: { income: 500000, expense: 25000, net: 475000 },
    financial40AB: { income: 0, expense: 0, net: 0 },
    otherFinancial: { income: 50000, expense: 25000, net: 25000 },
    page2Matrix: {
      rows: [
        {
          name: 'ABL (Uraan Ventures)',
          openingBalance: 100000,
          rentalIncome: 500000,
          otherInput: 50000,
          input40AB: 0,
          totalInput: 550000,
          rentalExpenses: 25000,
          totalOutput: 50000,
          closingBalance: 600000,
        },
      ],
      totals: {
        openingBalance: 100000,
        rentalIncome: 500000,
        otherInput: 50000,
        input40AB: 0,
        totalInput: 550000,
        rentalExpenses: 25000,
        totalOutput: 50000,
        closingBalance: 600000,
      },
    },
    page3Tenancy: {
      currentMonthLabel: 'November 2026',
      plazas: [
        {
          plazaName: '4C Plaza',
          units: [
            {
              unitName: '3rd Floor — Unit 301',
              agreedRent: 35000,
              priorReceivable: 0,
              currentActualRent: 35000,
              receivedAmount: 35000,
              receivedDate: '2026-11-05',
              receivingBank: 'ABL Uraan',
              receivable: 0,
              advanceRent: 0,
            },
          ],
        },
      ],
      totals: {
        agreedRent: 35000,
        priorReceivable: 0,
        currentActualRent: 35000,
        receivedAmount: 35000,
        receivable: 0,
        advanceRent: 0,
      },
    },
    masterJournal: {
      sections: [
        {
          category: 'Rent Collection',
          vouchers: [
            {
              date: '2026-11-05',
              vn: 'RV-2026-001',
              head: 'Property Rent',
              dr: 'ABL (Uraan Ventures)',
              cr: '4C Plaza 301',
              amount: 35000,
              detail: 'Monthly rent — مرمت / repair check ✓',
            },
          ],
        },
      ],
    },
    headWiseReport: {
      grandTotal: 25000,
      groups: [
        {
          headName: 'Property Maintenance',
          totalAmount: 25000,
          items: [{ name: 'Electrical Repair', count: 1, amount: 25000 }],
        },
      ],
    },
    accountStatements: [
      {
        bankOrCashTitle: 'ABL',
        accountSubtitle: 'Uraan Ventures',
        accountNumber: 'PK80ABPA0020117346700014',
        priorDate: '2026-10-31',
        openingBalance: 100000,
        totalCr: 0,
        totalDr: 35000,
        closingBalance: 135000,
        entries: [
          {
            date: '2026-11-05',
            vn: 'RV-2026-001',
            detail: 'Rent from 301 — note ﷺ',
            debit: 0,
            credit: 35000,
            balance: 135000,
          },
        ],
        attachedImages: [{ fileName: 'receipt.png', src: png1x1 }],
        attachedPdfs: [{ fileName: 'bank_advice.pdf', buffer: attachedPdfBuffer }],
      },
    ],
  };

  const pdfBuffer = await generateFundsFallback(sampleData);
  pdfAssert.ok(Buffer.isBuffer(pdfBuffer), 'Fallback output must be a Buffer');
  pdfAssert.ok(pdfBuffer.length > 500, 'Generated PDF buffer must not be empty');

  const loaded = await PdfLibDocument.load(pdfBuffer);
  pdfAssert.ok(loaded.getPageCount() >= 5, `Expected multi-page report (>=5 pages), got ${loaded.getPageCount()}`);
});

pdfTest('isConstrainedLinuxHost identifies shared cPanel Linux without local browser cleanly', () => {
  pdfAssert.equal(
    checkConstrainedHost({ platform: 'linux', env: {}, localExecutablePath: null }),
    true
  );
  pdfAssert.equal(
    checkConstrainedHost({ platform: 'linux', env: { VERCEL: '1' }, localExecutablePath: null }),
    false
  );
  pdfAssert.equal(
    checkConstrainedHost({ platform: 'linux', env: { FORCE_CHROMIUM_PDF: 'true' }, localExecutablePath: null }),
    false
  );
  pdfAssert.equal(
    checkConstrainedHost({ platform: 'linux', env: {}, localExecutablePath: '/usr/bin/chromium' }),
    false
  );
  pdfAssert.equal(
    checkConstrainedHost({ platform: 'win32', env: {}, localExecutablePath: null }),
    false
  );
});
