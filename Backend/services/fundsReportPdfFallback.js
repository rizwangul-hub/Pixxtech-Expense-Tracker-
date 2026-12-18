import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_X = 28;
const TOP_Y = PAGE_H - 34;
const BOTTOM_Y = 38;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const COLORS = {
  navy: rgb(0.118, 0.161, 0.231),
  gold: rgb(0.96, 0.75, 0.12),
  purple: rgb(0.231, 0.027, 0.392),
  slateBg: rgb(0.945, 0.961, 0.976),
  zebra: rgb(0.975, 0.982, 0.992),
  border: rgb(0.81, 0.84, 0.89),
  text: rgb(0.08, 0.1, 0.14),
  muted: rgb(0.38, 0.43, 0.5),
  emerald: rgb(0.02, 0.47, 0.34),
  rose: rgb(0.72, 0.11, 0.11),
  amberBg: rgb(0.996, 0.96, 0.85),
  white: rgb(1, 1, 1),
  totalBg: rgb(0.89, 0.92, 0.97),
};

const safeText = (value) => {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '-')
    .trim();
};

const fmtNum = (val, decimals = 2) => {
  if (val === undefined || val === null || Number.isNaN(Number(val)) || val === '') return '-';
  const num = Number(val);
  if (Math.abs(num) < 0.005) return '-';
  const formatted = new Intl.NumberFormat('en-PK', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(num));
  return num < 0 ? `(${formatted})` : formatted;
};

const fmtPKRZero = (val) => {
  const num = Number(val || 0);
  if (Number.isNaN(num)) return '0.00';
  const formatted = new Intl.NumberFormat('en-PK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(num));
  return num < 0 ? `(${formatted})` : formatted;
};

const fitText = (font, text, size, maxWidth) => {
  const clean = safeText(text);
  if (!clean) return '';
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  const ellipsis = '...';
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = clean.slice(0, mid) + ellipsis;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? clean.slice(0, lo) + ellipsis : '';
};

const wrapText = (font, text, size, maxWidth, maxLines = 2) => {
  const clean = safeText(text);
  if (!clean) return [''];
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return [clean];

  const words = clean.split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(test, size) <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      if (lines.length >= maxLines - 1) {
        const rest = [word, ...words.slice(words.indexOf(word) + 1)].join(' ');
        lines.push(fitText(font, rest, size, maxWidth));
        return lines;
      }
      current = fitText(font, word, size, maxWidth);
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
};

class PdfWriter {
  constructor(pdfDoc, fonts, meta) {
    this.doc = pdfDoc;
    this.font = fonts.regular;
    this.bold = fonts.bold;
    this.meta = meta;
    this.pages = [];
    this.page = null;
    this.y = TOP_Y;
    this.addPage();
  }

  addPage(titleSuffix = '') {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);

    // Brand top bar
    this.page.drawRectangle({
      x: MARGIN_X,
      y: PAGE_H - 42,
      width: CONTENT_W,
      height: 22,
      color: COLORS.gold,
      borderColor: COLORS.border,
      borderWidth: 0.5,
    });
    this.page.drawRectangle({
      x: MARGIN_X,
      y: PAGE_H - 42,
      width: 6,
      height: 22,
      color: COLORS.purple,
    });

    const headerTitle = `PIXX TECHNOLOGIES — MONTHLY FUNDS MANAGEMENT REPORT (${safeText(this.meta.periodName)})${titleSuffix ? ` | ${safeText(titleSuffix)}` : ''}`;
    this.page.drawText(fitText(this.bold, headerTitle, 8.5, CONTENT_W - 140), {
      x: MARGIN_X + 12,
      y: PAGE_H - 34,
      size: 8.5,
      font: this.bold,
      color: COLORS.text,
    });

    const rightTag = `${safeText(this.meta.reportStatus)} | ${safeText(this.meta.asOfDate)}`;
    const rw = this.bold.widthOfTextAtSize(rightTag, 7.5);
    this.page.drawText(rightTag, {
      x: PAGE_W - MARGIN_X - rw - 6,
      y: PAGE_H - 33.5,
      size: 7.5,
      font: this.bold,
      color: COLORS.purple,
    });

    this.y = PAGE_H - 54;
  }

  ensureSpace(heightNeeded, onNewPage) {
    if (this.y - heightNeeded < BOTTOM_Y) {
      this.addPage();
      if (typeof onNewPage === 'function') {
        onNewPage();
      }
      return true;
    }
    return false;
  }

  drawSectionTitle(title, subtitle = '') {
    this.ensureSpace(28);
    this.page.drawRectangle({
      x: MARGIN_X,
      y: this.y - 16,
      width: CONTENT_W,
      height: 16,
      color: COLORS.navy,
    });
    this.page.drawText(fitText(this.bold, title, 8.5, CONTENT_W - 12), {
      x: MARGIN_X + 6,
      y: this.y - 11.5,
      size: 8.5,
      font: this.bold,
      color: COLORS.white,
    });
    if (subtitle) {
      const cleanSub = safeText(subtitle);
      const sw = this.font.widthOfTextAtSize(cleanSub, 7);
      this.page.drawText(cleanSub, {
        x: PAGE_W - MARGIN_X - sw - 6,
        y: this.y - 11,
        size: 7,
        font: this.font,
        color: COLORS.gold,
      });
    }
    this.y -= 20;
  }

  drawTableHeader(columns, fontSize = 6.5, rowHeight = 16) {
    this.ensureSpace(rowHeight + 14);
    this.page.drawRectangle({
      x: MARGIN_X,
      y: this.y - rowHeight,
      width: CONTENT_W,
      height: rowHeight,
      color: COLORS.slateBg,
      borderColor: COLORS.border,
      borderWidth: 0.5,
    });
    let x = MARGIN_X;
    for (const col of columns) {
      const label = fitText(this.bold, col.label, fontSize, col.width - 4);
      const tw = this.bold.widthOfTextAtSize(label, fontSize);
      const tx = col.align === 'right'
        ? x + col.width - tw - 3
        : col.align === 'center'
        ? x + (col.width - tw) / 2
        : x + 3;
      this.page.drawText(label, {
        x: tx,
        y: this.y - rowHeight + (rowHeight - fontSize) / 2 + 1,
        size: fontSize,
        font: this.bold,
        color: COLORS.text,
      });
      x += col.width;
    }
    this.y -= rowHeight;
  }

  drawTableRow(columns, values, options = {}) {
    const {
      fontSize = 6.5,
      minHeight = 13,
      bold = false,
      fillColor = null,
      repeatHeader = null,
    } = options;

    const fontToUse = bold ? this.bold : this.font;
    const wrappedCells = columns.map((col, idx) => {
      const raw = values[idx];
      if (col.wrap) {
        return wrapText(fontToUse, raw, fontSize, col.width - 6, 2);
      }
      return [fitText(fontToUse, raw, fontSize, col.width - 6)];
    });
    const maxLines = Math.max(1, ...wrappedCells.map((c) => c.length));
    const rowHeight = Math.max(minHeight, maxLines * (fontSize + 2.5) + 4);

    if (this.ensureSpace(rowHeight + 2)) {
      if (typeof repeatHeader === 'function') {
        repeatHeader();
      }
    }

    if (fillColor) {
      this.page.drawRectangle({
        x: MARGIN_X,
        y: this.y - rowHeight,
        width: CONTENT_W,
        height: rowHeight,
        color: fillColor,
      });
    }
    this.page.drawLine({
      start: { x: MARGIN_X, y: this.y - rowHeight },
      end: { x: PAGE_W - MARGIN_X, y: this.y - rowHeight },
      thickness: 0.35,
      color: COLORS.border,
    });

    let x = MARGIN_X;
    for (let i = 0; i < columns.length; i++) {
      const col = columns[i];
      const cellLines = wrappedCells[i];
      const cellColor = col.color || (bold ? COLORS.text : COLORS.text);

      for (let li = 0; li < cellLines.length; li++) {
        const lineText = cellLines[li];
        const tw = fontToUse.widthOfTextAtSize(lineText, fontSize);
        const tx = col.align === 'right'
          ? x + col.width - tw - 3
          : col.align === 'center'
          ? x + (col.width - tw) / 2
          : x + 3;
        const ty = this.y - 4 - (li + 1) * fontSize - li * 2;
        this.page.drawText(lineText, {
          x: tx,
          y: ty,
          size: fontSize,
          font: fontToUse,
          color: cellColor,
        });
      }
      x += col.width;
    }

    this.y -= rowHeight;
  }

  addFooters() {
    const total = this.pages.length;
    for (let i = 0; i < total; i++) {
      const p = this.pages[i];
      p.drawLine({
        start: { x: MARGIN_X, y: 26 },
        end: { x: PAGE_W - MARGIN_X, y: 26 },
        thickness: 0.4,
        color: COLORS.border,
      });
      p.drawText(
        fitText(this.font, `Pixx Technologies • Monthly Funds Management Report (${this.meta.periodName}) • Generated ${this.meta.generatedDate}`, 7, CONTENT_W - 90),
        { x: MARGIN_X, y: 15, size: 7, font: this.font, color: COLORS.muted }
      );
      const pageLabel = `Page ${i + 1} of ${total}`;
      const pw = this.bold.widthOfTextAtSize(pageLabel, 7);
      p.drawText(pageLabel, {
        x: PAGE_W - MARGIN_X - pw,
        y: 15,
        size: 7,
        font: this.bold,
        color: COLORS.text,
      });
    }
  }
}

const drawSummarySection = (writer, data) => {
  const { macro = {}, rentalFinancial = {}, financial40AB = {}, otherFinancial = {} } = data;
  writer.drawSectionTitle('1. EXECUTIVE FINANCIAL OVERVIEW', `Month: ${data.monthNameYear || data.periodName}`);

  const cols = [
    { label: 'Financial Metric', width: CONTENT_W * 0.52, align: 'left' },
    { label: 'Category / Scope', width: CONTENT_W * 0.24, align: 'left' },
    { label: 'Amount (PKR)', width: CONTENT_W * 0.24, align: 'right' },
  ];
  writer.drawTableHeader(cols, 7.5, 16);

  const summaryRows = [
    ['Rental Income Received', 'Inflow', fmtPKRZero(macro.totalRentalIncomeReceived)],
    ['Other Receipts / Non-Rental Income', 'Inflow', fmtPKRZero(macro.totalOtherReceipts)],
    ['Total Funds Available (Rental + Other)', 'Gross Inflow', fmtPKRZero(macro.totalAmountAvailable)],
    ['General Expenses', 'Expense', fmtPKRZero(macro.generalExpenses)],
    ['Property Own Expenses', 'Expense', fmtPKRZero(macro.propertyOwnExpenses)],
    ['Unit Expenses', 'Expense', fmtPKRZero(macro.unitExpenses)],
    ['Total Net Business Expenses', 'Total Outflow', fmtPKRZero(macro.totalNetExpenses)],
    ['Closing Available Balance (Net Position)', 'Net Surplus / Deficit', fmtPKRZero(macro.closingAvailableBalance)],
    ['Rental Segment Net (Income - Expense)', `${fmtPKRZero(rentalFinancial.income)} - ${fmtPKRZero(rentalFinancial.expense)}`, fmtPKRZero(rentalFinancial.net)],
    ['40-AB Segment Net (Input - Expense)', `${fmtPKRZero(financial40AB.income)} - ${fmtPKRZero(financial40AB.expense)}`, fmtPKRZero(financial40AB.net)],
    ['Other Segment Net (Input - Expense)', `${fmtPKRZero(otherFinancial.income)} - ${fmtPKRZero(otherFinancial.expense)}`, fmtPKRZero(otherFinancial.net)],
  ];

  summaryRows.forEach((row, idx) => {
    const isHighlight = idx === 2 || idx === 6 || idx === 7;
    writer.drawTableRow(cols, row, {
      fontSize: 7.5,
      bold: isHighlight,
      fillColor: isHighlight ? COLORS.totalBg : idx % 2 === 1 ? COLORS.zebra : null,
      repeatHeader: () => writer.drawTableHeader(cols, 7.5, 16),
    });
  });

  writer.y -= 8;
  writer.ensureSpace(24);
  const sigText = `Data Entry: ${safeText(data.dataEnteredByName || '-')}   |   Checked By: ${safeText(data.checkedByName || '-')}   |   Prepared By: ${safeText(data.preparedByName || '-')}`;
  writer.page.drawText(fitText(writer.font, sigText, 7, CONTENT_W), {
    x: MARGIN_X,
    y: writer.y,
    size: 7,
    font: writer.font,
    color: COLORS.muted,
  });
  writer.y -= 14;
};

const drawLiquidityMatrixSection = (writer, data) => {
  const matrix = data.page2Matrix || { rows: [], totals: {} };
  writer.drawSectionTitle('2. CASH & BANK OPENING & CLOSING LIQUIDITY MATRIX');

  const cols = [
    { label: 'Account / Custodian', width: 120, align: 'left', wrap: true },
    { label: 'Opening', width: 62, align: 'right' },
    { label: 'Rental In', width: 55, align: 'right' },
    { label: 'Other In', width: 52, align: 'right' },
    { label: 'Total In', width: 62, align: 'right' },
    { label: 'Rental Out', width: 55, align: 'right' },
    { label: 'Total Out', width: 62, align: 'right' },
    { label: 'Closing Bal.', width: CONTENT_W - 468, align: 'right' },
  ];

  const drawHeader = () => writer.drawTableHeader(cols, 6.3, 16);
  drawHeader();

  (matrix.rows || []).forEach((r, idx) => {
    writer.drawTableRow(
      cols,
      [
        r.name,
        fmtNum(r.openingBalance),
        fmtNum(r.rentalIncome),
        fmtNum((Number(r.otherInput) || 0) + (Number(r.input40AB) || 0)),
        fmtNum(r.totalInput),
        fmtNum(r.rentalExpenses),
        fmtNum(r.totalOutput),
        fmtPKRZero(r.closingBalance),
      ],
      {
        fontSize: 6.3,
        fillColor: idx % 2 === 1 ? COLORS.zebra : null,
        repeatHeader: drawHeader,
      }
    );
  });

  const t = matrix.totals || {};
  writer.drawTableRow(
    cols,
    [
      'GRAND TOTAL',
      fmtPKRZero(t.openingBalance),
      fmtPKRZero(t.rentalIncome),
      fmtPKRZero((Number(t.otherInput) || 0) + (Number(t.input40AB) || 0)),
      fmtPKRZero(t.totalInput),
      fmtPKRZero(t.rentalExpenses),
      fmtPKRZero(t.totalOutput),
      fmtPKRZero(t.closingBalance),
    ],
    { fontSize: 6.5, bold: true, fillColor: COLORS.totalBg, repeatHeader: drawHeader }
  );
  writer.y -= 10;
};

const drawTenancySection = (writer, data) => {
  const tenancy = data.page3Tenancy || { plazas: [], totals: {} };
  if (!tenancy.plazas?.length) return;

  writer.addPage('Tenancy Register');
  writer.drawSectionTitle('3. PLAZA-WISE RENTAL INCOME & TENANCY REGISTER', `${tenancy.currentMonthLabel || data.periodName}`);

  const cols = [
    { label: 'Unit / Tenant', width: 138, align: 'left', wrap: true },
    { label: 'Agreed', width: 52, align: 'right' },
    { label: 'Prior Bal.', width: 52, align: 'right' },
    { label: 'Curr. Due', width: 52, align: 'right' },
    { label: 'Received', width: 55, align: 'right' },
    { label: 'Date / Bank', width: 88, align: 'left', wrap: true },
    { label: 'Receivable', width: 52, align: 'right' },
    { label: 'Advance', width: CONTENT_W - 489, align: 'right' },
  ];
  const drawHeader = () => writer.drawTableHeader(cols, 6.2, 16);
  drawHeader();

  for (const plaza of tenancy.plazas) {
    if (!plaza.units?.length) continue;
    writer.drawTableRow(
      [{ label: 'Plaza', width: CONTENT_W, align: 'left' }],
      [plaza.plazaName],
      { fontSize: 7, bold: true, fillColor: COLORS.slateBg, repeatHeader: drawHeader }
    );
    plaza.units.forEach((u, idx) => {
      const dateBank = [u.receivedDate || '-', u.receivingBank && u.receivingBank !== '-' ? u.receivingBank : '']
        .filter(Boolean)
        .join(' ');
      writer.drawTableRow(
        cols,
        [
          u.unitName,
          fmtNum(u.agreedRent),
          fmtNum(u.priorReceivable),
          fmtNum(u.currentActualRent),
          fmtNum(u.receivedAmount),
          dateBank,
          fmtNum(u.receivable),
          fmtNum(u.advanceRent),
        ],
        {
          fontSize: 6,
          fillColor: idx % 2 === 1 ? COLORS.zebra : null,
          repeatHeader: drawHeader,
        }
      );
    });
  }

  const t = tenancy.totals || {};
  writer.drawTableRow(
    cols,
    [
      'PORTFOLIO TOTAL',
      fmtPKRZero(t.agreedRent),
      fmtPKRZero(t.priorReceivable),
      fmtPKRZero(t.currentActualRent),
      fmtPKRZero(t.receivedAmount),
      '-',
      fmtPKRZero(t.receivable),
      fmtPKRZero(t.advanceRent),
    ],
    { fontSize: 6.3, bold: true, fillColor: COLORS.totalBg, repeatHeader: drawHeader }
  );
  writer.y -= 10;
};

const drawMasterJournalSection = (writer, data) => {
  const sections = data.masterJournal?.sections || [];
  if (!sections.length) return;

  writer.addPage('Master Journal');
  writer.drawSectionTitle('4. MASTER TRANSACTION JOURNAL');

  const cols = [
    { label: 'Date', width: 46, align: 'left' },
    { label: 'Voucher #', width: 66, align: 'left' },
    { label: 'Head / Category', width: 92, align: 'left', wrap: true },
    { label: 'Dr. Account', width: 72, align: 'left', wrap: true },
    { label: 'Cr. Account', width: 72, align: 'left', wrap: true },
    { label: 'Amount', width: 58, align: 'right' },
    { label: 'Narration / Detail', width: CONTENT_W - 406, align: 'left', wrap: true },
  ];
  const drawHeader = () => writer.drawTableHeader(cols, 6.2, 16);
  drawHeader();

  for (const sec of sections) {
    writer.drawTableRow(
      [{ label: 'Section', width: CONTENT_W, align: 'left' }],
      [`${sec.category} (${sec.vouchers?.length || 0} entries)`],
      { fontSize: 7, bold: true, fillColor: COLORS.slateBg, repeatHeader: drawHeader }
    );
    (sec.vouchers || []).forEach((v, idx) => {
      const detailLabel = v.isPendingVerification ? `${v.detail || ''} [UNVERIFIED]` : v.detail;
      writer.drawTableRow(
        cols,
        [v.date, v.vn, v.head, v.dr, v.cr, fmtNum(v.amount), detailLabel],
        {
          fontSize: 6,
          fillColor: v.isPendingVerification ? COLORS.amberBg : idx % 2 === 1 ? COLORS.zebra : null,
          repeatHeader: drawHeader,
        }
      );
    });
  }
  writer.y -= 10;
};

const drawHeadWiseExpensesSection = (writer, data) => {
  const headWise = data.headWiseReport || { groups: [], grandTotal: 0 };
  if (!headWise.groups?.length) return;

  writer.addPage('Head-Wise Expenses');
  writer.drawSectionTitle('5. HEAD-WISE EXPENSES SUMMARY', `Total: Rs. ${fmtPKRZero(headWise.grandTotal)}`);

  const cols = [
    { label: 'Expense Head / Sub-Head', width: CONTENT_W * 0.62, align: 'left', wrap: true },
    { label: 'Entries', width: CONTENT_W * 0.14, align: 'center' },
    { label: 'Total Spent (PKR)', width: CONTENT_W * 0.24, align: 'right' },
  ];
  const drawHeader = () => writer.drawTableHeader(cols, 7, 16);
  drawHeader();

  for (const grp of headWise.groups) {
    writer.drawTableRow(
      cols,
      [grp.headName, '', fmtPKRZero(grp.totalAmount)],
      { fontSize: 7, bold: true, fillColor: COLORS.slateBg, repeatHeader: drawHeader }
    );
    (grp.items || []).forEach((item, idx) => {
      writer.drawTableRow(
        cols,
        [`  - ${item.name || item.subHeadName || ''}`, String(item.count || item.transactionCount || ''), fmtPKRZero(item.amount || item.totalSpent || 0)],
        {
          fontSize: 6.5,
          fillColor: idx % 2 === 1 ? COLORS.zebra : null,
          repeatHeader: drawHeader,
        }
      );
    });
  }

  writer.drawTableRow(
    cols,
    ['GRAND TOTAL EXPENSES', '', fmtPKRZero(headWise.grandTotal)],
    { fontSize: 7.2, bold: true, fillColor: COLORS.totalBg, repeatHeader: drawHeader }
  );
  writer.y -= 10;
};

const embedAttachedImage = async (doc, writer, imgItem) => {
  try {
    let bytes = null;
    let isPng = false;
    if (imgItem.src?.startsWith('data:')) {
      const match = imgItem.src.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) return;
      isPng = match[1].includes('png');
      bytes = Buffer.from(match[2], 'base64');
    } else if (imgItem.src) {
      const res = await fetch(imgItem.src, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return;
      const contentType = res.headers.get('content-type') || '';
      isPng = contentType.includes('png') || /\.png$/i.test(imgItem.src);
      bytes = Buffer.from(await res.arrayBuffer());
    }
    if (!bytes) return;

    let embedded;
    try {
      embedded = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    } catch {
      embedded = isPng ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    }

    writer.addPage('Statement Attachment');
    writer.drawSectionTitle(`Attached Statement Image: ${imgItem.fileName || 'Document'}`);

    const maxW = CONTENT_W;
    const maxH = writer.y - BOTTOM_Y - 10;
    const scale = Math.min(maxW / embedded.width, maxH / embedded.height, 1);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;

    writer.page.drawImage(embedded, {
      x: MARGIN_X + (CONTENT_W - drawW) / 2,
      y: writer.y - drawH,
      width: drawW,
      height: drawH,
    });
    writer.y -= drawH + 8;
  } catch (err) {
    console.warn(`[PDF Fallback] Skipped attached image "${imgItem.fileName}":`, err.message);
  }
};

const drawAccountStatementsSection = async (doc, writer, data) => {
  const statements = data.accountStatements || [];
  if (!statements.length) return;

  const cols = [
    { label: 'Date', width: 48, align: 'left' },
    { label: 'V.N.', width: 64, align: 'left' },
    { label: 'Narration / Particular', width: CONTENT_W - 292, align: 'left', wrap: true },
    { label: 'Debit (Out)', width: 58, align: 'right' },
    { label: 'Credit (In)', width: 58, align: 'right' },
    { label: 'Balance', width: 64, align: 'right' },
  ];

  for (const acc of statements) {
    writer.addPage(acc.bankOrCashTitle || 'Account Statement');
    writer.drawSectionTitle(
      `${acc.bankOrCashTitle || 'Account'} ${acc.accountSubtitle ? `(${acc.accountSubtitle})` : ''}`,
      acc.accountNumber ? `A/C: ${acc.accountNumber}` : ''
    );
    const drawHeader = () => writer.drawTableHeader(cols, 6.3, 16);
    drawHeader();

    writer.drawTableRow(
      cols,
      [acc.priorDate || '-', 'B/F', 'Opening Balance Brought Forward', '-', '-', fmtPKRZero(acc.openingBalance)],
      { fontSize: 6.3, bold: true, fillColor: COLORS.slateBg, repeatHeader: drawHeader }
    );

    (acc.entries || []).forEach((e, idx) => {
      const detailLabel = e.isPendingVerification ? `${e.detail || ''} [UNVERIFIED]` : e.detail;
      writer.drawTableRow(
        cols,
        [e.date, e.vn, detailLabel, fmtNum(e.debit), fmtNum(e.credit), fmtPKRZero(e.balance)],
        {
          fontSize: 6,
          fillColor: e.isPendingVerification ? COLORS.amberBg : idx % 2 === 1 ? COLORS.zebra : null,
          repeatHeader: drawHeader,
        }
      );
    });

    writer.drawTableRow(
      cols,
      ['CLOSING', '-', 'Period Totals & Closing Balance', fmtPKRZero(acc.totalCr), fmtPKRZero(acc.totalDr), fmtPKRZero(acc.closingBalance)],
      { fontSize: 6.5, bold: true, fillColor: COLORS.totalBg, repeatHeader: drawHeader }
    );

    if (Array.isArray(acc.attachedImages)) {
      for (const imgItem of acc.attachedImages) {
        await embedAttachedImage(doc, writer, imgItem);
      }
    }

    if (Array.isArray(acc.attachedPdfs)) {
      for (const pdfItem of acc.attachedPdfs) {
        try {
          const attachedDoc = await PDFDocument.load(pdfItem.buffer);
          const copied = await doc.copyPages(attachedDoc, attachedDoc.getPageIndices());
          for (const page of copied) {
            doc.addPage(page);
            writer.pages.push(page);
          }
        } catch (err) {
          console.warn(`[PDF Fallback] Failed to append attached PDF "${pdfItem.fileName}":`, err.message);
        }
      }
    }
  }
};

/**
 * Pure-JS `pdf-lib` Monthly Funds Management Report PDF generator used as a safe,
 * low-memory fallback when headless Chromium cannot launch on constrained shared hosts.
 *
 * @param {object} templateData - Verified report payload compiled for `fundsReportTemplate.html`
 * @returns {Promise<Buffer>} - Valid A4 PDF binary buffer
 */
export const generateMonthlyFundsReportFallback = async (templateData) => {
  const doc = await PDFDocument.create();
  const [regular, bold] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
  ]);

  const writer = new PdfWriter(
    doc,
    { regular, bold },
    {
      periodName: templateData.periodName || '',
      reportStatus: templateData.reportStatus || 'DRAFT',
      asOfDate: templateData.asOfDate || '',
      generatedDate: templateData.generatedDate || new Date().toISOString().slice(0, 10),
    }
  );

  drawSummarySection(writer, templateData);
  drawLiquidityMatrixSection(writer, templateData);
  drawTenancySection(writer, templateData);
  drawMasterJournalSection(writer, templateData);
  drawHeadWiseExpensesSection(writer, templateData);
  await drawAccountStatementsSection(doc, writer, templateData);

  writer.addFooters();

  const pdfBytes = await doc.save();
  return Buffer.from(pdfBytes);
};
