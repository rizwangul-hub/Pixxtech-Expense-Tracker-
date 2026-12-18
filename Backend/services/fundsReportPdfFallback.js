import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_X = 28;
const TOP_Y = PAGE_H - 34;
const BOTTOM_Y = 38;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const COLORS = {
  navy: rgb(0, 0.125, 0.376), // #002060
  gold: rgb(1, 0.753, 0), // #ffc000
  purple: rgb(0.231, 0.027, 0.392), // #3b0764
  incomeHdr: rgb(0.851, 0.918, 0.827), // #d9ead3
  incomeText: rgb(0.153, 0.306, 0.075), // #274e13
  expenseHdr: rgb(0.957, 0.8, 0.8), // #f4cccc
  expenseText: rgb(0.6, 0, 0), // #990000
  yellowHighlight: rgb(1, 1, 0), // #ffff00
  slateBg: rgb(0.953, 0.957, 0.965), // #f3f4f6
  zebra: rgb(0.985, 0.988, 0.994),
  border: rgb(0.15, 0.15, 0.15),
  text: rgb(0.02, 0.02, 0.04),
  muted: rgb(0.32, 0.36, 0.42),
  emerald: rgb(0.016, 0.471, 0.341), // #047857
  rose: rgb(0.725, 0.11, 0.11), // #b91c1c
  amberBg: rgb(0.996, 0.96, 0.85),
  white: rgb(1, 1, 1),
  totalBg: rgb(0.953, 0.957, 0.965),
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

  addPage(titleSuffix = '', { showBanner = true } = {}) {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);

    if (showBanner) {
      this.page.drawRectangle({
        x: MARGIN_X,
        y: PAGE_H - 54,
        width: CONTENT_W,
        height: 30,
        color: COLORS.gold,
        borderColor: rgb(0.79, 0.59, 0),
        borderWidth: 0.75,
      });
      this.page.drawRectangle({
        x: MARGIN_X,
        y: PAGE_H - 54,
        width: 11,
        height: 30,
        color: COLORS.purple,
      });

      const brandTitle = 'Pixx Technologies';
      const btw = this.bold.widthOfTextAtSize(brandTitle, 17);
      this.page.drawText(brandTitle, {
        x: MARGIN_X + (CONTENT_W - btw) / 2,
        y: PAGE_H - 45,
        size: 17,
        font: this.bold,
        color: COLORS.navy,
      });

      if (titleSuffix) {
        const sub = safeText(titleSuffix);
        const stw = this.bold.widthOfTextAtSize(sub, 10);
        this.page.drawText(sub, {
          x: MARGIN_X + (CONTENT_W - stw) / 2,
          y: PAGE_H - 68,
          size: 10,
          font: this.bold,
          color: COLORS.text,
        });
      }
      const dateTxt = safeText(this.meta.asOfDate || this.meta.periodName);
      const dtw = this.bold.widthOfTextAtSize(dateTxt, 8.5);
      this.page.drawText(dateTxt, {
        x: MARGIN_X + (CONTENT_W - dtw) / 2,
        y: PAGE_H - 79,
        size: 8.5,
        font: this.bold,
        color: COLORS.text,
      });

      const statusBadge = `REPORT STATUS: ${safeText(this.meta.reportStatus)} • GENERATED: ${safeText(this.meta.generatedDate)}`;
      const sbw = this.bold.widthOfTextAtSize(statusBadge, 7);
      const boxW = sbw + 14;
      const boxX = MARGIN_X + (CONTENT_W - boxW) / 2;
      this.page.drawRectangle({
        x: boxX,
        y: PAGE_H - 94,
        width: boxW,
        height: 12,
        color: COLORS.slateBg,
        borderColor: COLORS.muted,
        borderWidth: 0.5,
      });
      this.page.drawText(statusBadge, {
        x: boxX + 7,
        y: PAGE_H - 90.5,
        size: 7,
        font: this.bold,
        color: COLORS.text,
      });

      this.y = PAGE_H - 108;
    } else {
      this.y = PAGE_H - 36;
    }
  }

  drawCenteredHeading(title, subtitle = '', color = COLORS.navy) {
    this.ensureSpace(46);
    const t = fitText(this.bold, title, 14, CONTENT_W);
    const tw = this.bold.widthOfTextAtSize(t, 14);
    this.page.drawText(t, {
      x: MARGIN_X + (CONTENT_W - tw) / 2,
      y: this.y - 12,
      size: 14,
      font: this.bold,
      color,
    });
    this.y -= 20;
    if (subtitle) {
      const s = fitText(this.bold, subtitle, 9.5, CONTENT_W);
      const sw = this.bold.widthOfTextAtSize(s, 9.5);
      this.page.drawText(s, {
        x: MARGIN_X + (CONTENT_W - sw) / 2,
        y: this.y - 4,
        size: 9.5,
        font: this.bold,
        color: COLORS.text,
      });
      this.y -= 14;
    }
    const d = safeText(this.meta.asOfDate || this.meta.periodName);
    const dw = this.bold.widthOfTextAtSize(d, 8.5);
    this.page.drawText(d, {
      x: MARGIN_X + (CONTENT_W - dw) / 2,
      y: this.y - 4,
      size: 8.5,
      font: this.bold,
      color: COLORS.text,
    });
    this.y -= 16;
  }

  drawSignOffBlock(data) {
    this.ensureSpace(45);
    this.y -= 18;
    const names = [
      { top: data.dataEnteredByName || 'Sarfraz Khan (Accountant - Data Entry)', label: 'Data Entered By' },
      { top: data.checkedByName || 'Khurshid Anwar', label: 'Checked By' },
      { top: data.preparedByName || 'Pixx Tech Expense Tracker System', label: 'Prepared By' },
    ];
    const slotW = CONTENT_W / 3;
    names.forEach((item, idx) => {
      const cx = MARGIN_X + idx * slotW + slotW / 2;
      const lineW = slotW - 24;
      const topTxt = fitText(this.bold, item.top, 7.5, lineW);
      const ttw = this.bold.widthOfTextAtSize(topTxt, 7.5);
      this.page.drawText(topTxt, {
        x: cx - ttw / 2,
        y: this.y,
        size: 7.5,
        font: this.bold,
        color: COLORS.text,
      });
      this.page.drawLine({
        start: { x: cx - lineW / 2, y: this.y - 4 },
        end: { x: cx + lineW / 2, y: this.y - 4 },
        thickness: 0.75,
        color: COLORS.text,
      });
      const lbl = fitText(this.bold, item.label, 8, lineW);
      const ltw = this.bold.widthOfTextAtSize(lbl, 8);
      this.page.drawText(lbl, {
        x: cx - ltw / 2,
        y: this.y - 14,
        size: 8,
        font: this.bold,
        color: COLORS.text,
      });
    });
    this.y -= 28;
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

const drawFinancialSummaryPage = (writer, data, config) => {
  const {
    subtitle,
    incomeHeader,
    incomeTitle,
    incomeSub,
    incomeTotalLabel,
    incomeVal,
    expenseHeader,
    expenseTitle,
    expenseSub,
    expenseTotalLabel,
    expenseVal,
    netLabel,
    netVal,
  } = config;

  const cols = [
    { label: '', width: CONTENT_W * 0.65, align: 'left', wrap: true },
    { label: '', width: CONTENT_W * 0.35, align: 'right' },
  ];

  // Income block
  writer.drawTableRow(
    [{ label: 'H', width: CONTENT_W, align: 'center' }],
    [incomeHeader],
    { fontSize: 10, minHeight: 22, bold: true, fillColor: COLORS.incomeHdr }
  );
  writer.drawTableRow(
    cols,
    [`${incomeTitle} (${incomeSub})`, fmtPKRZero(incomeVal)],
    { fontSize: 8.2, minHeight: 24 }
  );
  writer.drawTableRow(
    [{ label: 'L', width: CONTENT_W * 0.65, align: 'center' }, { label: 'R', width: CONTENT_W * 0.35, align: 'right' }],
    [incomeTotalLabel, fmtPKRZero(incomeVal)],
    { fontSize: 8.8, minHeight: 20, bold: true, fillColor: COLORS.incomeHdr }
  );
  writer.drawTableRow(
    [{ label: 'L', width: CONTENT_W * 0.65, align: 'center' }, { label: 'R', width: CONTENT_W * 0.35, align: 'right' }],
    ['TOTAL AMOUNT AVAILABLE', fmtPKRZero(incomeVal)],
    { fontSize: 9, minHeight: 20, bold: true, fillColor: rgb(0.941, 0.992, 0.957) }
  );

  writer.y -= 18;

  // Expenses block
  writer.drawTableRow(
    [{ label: 'H', width: CONTENT_W, align: 'center' }],
    [expenseHeader],
    { fontSize: 10, minHeight: 22, bold: true, fillColor: COLORS.expenseHdr }
  );
  writer.drawTableRow(
    cols,
    [`${expenseTitle} (${expenseSub})`, fmtNum(expenseVal, 0)],
    { fontSize: 8.2, minHeight: 24 }
  );
  writer.drawTableRow(
    [{ label: 'L', width: CONTENT_W * 0.65, align: 'center' }, { label: 'R', width: CONTENT_W * 0.35, align: 'right' }],
    [expenseTotalLabel, fmtNum(expenseVal, 0)],
    { fontSize: 8.8, minHeight: 20, bold: true, fillColor: COLORS.expenseHdr }
  );

  writer.y -= 18;

  // Net position box
  writer.drawTableRow(
    [{ label: 'L', width: CONTENT_W * 0.65, align: 'center', wrap: true }, { label: 'R', width: CONTENT_W * 0.35, align: 'right' }],
    [`${netLabel} (${data.dayDateString || data.asOfDate || subtitle})`, fmtPKRZero(netVal)],
    { fontSize: 10.5, minHeight: 32, bold: true }
  );

  writer.drawSignOffBlock(data);
};

const drawSummarySection = (writer, data) => {
  const { rentalFinancial = {}, financial40AB = {}, otherFinancial = {} } = data;
  const monthLabel = data.monthNameYear || data.periodName || '';

  // Page 1: Rental Financial (already on initial page — redraw banner header cleanly)
  writer.page.drawText(fitText(writer.bold, 'Rental Financial', 10, CONTENT_W), {
    x: MARGIN_X + (CONTENT_W - writer.bold.widthOfTextAtSize('Rental Financial', 10)) / 2,
    y: PAGE_H - 68,
    size: 10,
    font: writer.bold,
    color: COLORS.text,
  });
  drawFinancialSummaryPage(writer, data, {
    subtitle: 'Rental Financial',
    incomeHeader: 'RENTAL INCOME',
    incomeTitle: `Rent Received In ${monthLabel}`,
    incomeSub: 'Includes All Rent Received From Properties & Units',
    incomeTotalLabel: 'TOTAL RENTAL INCOME',
    incomeVal: rentalFinancial.income,
    expenseHeader: 'RENTAL EXPENSES',
    expenseTitle: `Rental Expenses In ${monthLabel}`,
    expenseSub: 'All Property Maintenance, Plazas & Unit Rental Payments',
    expenseTotalLabel: 'TOTAL RENTAL EXPENSES',
    expenseVal: rentalFinancial.expense,
    netLabel: 'Net Rental Position',
    netVal: rentalFinancial.net,
  });

  // Page 2: 40-AB Financial
  writer.addPage('40-AB Financial');
  drawFinancialSummaryPage(writer, data, {
    subtitle: '40-AB Financial',
    incomeHeader: '40-AB INCOME',
    incomeTitle: `40-AB Income In ${monthLabel}`,
    incomeSub: 'Shops G1-G6, Security, Partner Receipts',
    incomeTotalLabel: 'TOTAL 40-AB INCOME',
    incomeVal: financial40AB.income,
    expenseHeader: '40-AB EXPENSES',
    expenseTitle: `40-AB Expenses In ${monthLabel}`,
    expenseSub: '40-AB Site Operations, Maintenance & Repairs',
    expenseTotalLabel: 'TOTAL 40-AB EXPENSES',
    expenseVal: financial40AB.expense,
    netLabel: 'Net 40-AB Position',
    netVal: financial40AB.net,
  });

  // Page 3: Other Financial
  writer.addPage('Other Financial');
  drawFinancialSummaryPage(writer, data, {
    subtitle: 'Other Financial',
    incomeHeader: 'OTHER INCOME',
    incomeTitle: `Other Receipts / Inputs In ${monthLabel}`,
    incomeSub: 'Cash Returned, Re-payments, Vendor / Employee Refunds, Other Inflows',
    incomeTotalLabel: 'TOTAL OTHER INCOME',
    incomeVal: otherFinancial.income,
    expenseHeader: 'OTHER EXPENSES',
    expenseTitle: `Other Expenses In ${monthLabel}`,
    expenseSub: 'General, Administrative, Office & Non-Rental Payments',
    expenseTotalLabel: 'TOTAL OTHER EXPENSES',
    expenseVal: otherFinancial.expense,
    netLabel: 'Net Other Position',
    netVal: otherFinancial.net,
  });

  writer.addPage('Opening & Closing Balance Detail');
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
      'TOTAL',
      fmtPKRZero(t.openingBalance),
      fmtPKRZero(t.rentalIncome),
      fmtPKRZero((Number(t.otherInput) || 0) + (Number(t.input40AB) || 0)),
      fmtPKRZero(t.totalInput),
      fmtPKRZero(t.rentalExpenses),
      fmtPKRZero(t.totalOutput),
      fmtPKRZero(t.closingBalance),
    ],
    { fontSize: 6.5, bold: true, fillColor: COLORS.yellowHighlight, repeatHeader: drawHeader }
  );
  writer.drawSignOffBlock(data);
};

const drawTenancySection = (writer, data) => {
  const tenancy = data.page3Tenancy || { plazas: [], totals: {} };
  if (!tenancy.plazas?.length) return;

  writer.addPage('', { showBanner: false });
  writer.drawCenteredHeading('Pixx Technologies', `Rental Income Summary — ${tenancy.currentMonthLabel || data.periodName}`);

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

  writer.addPage('', { showBanner: false });
  writer.drawCenteredHeading('Pixx Technologies', 'All Transactions');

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

  writer.addPage('', { showBanner: false });
  writer.drawCenteredHeading('Pixx Technologies', `Head Wise Expenses Summary — Total: Rs. ${fmtPKRZero(headWise.grandTotal)}`);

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
    writer.addPage('', { showBanner: false });
    writer.drawCenteredHeading(
      `${acc.bankOrCashTitle || 'Account'}`,
      `${acc.accountSubtitle || ''}${acc.accountNumber ? ` • Account Number # ${acc.accountNumber}` : ''}`,
      COLORS.rose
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
