import { addExact, type ContractorCertificateLine, type WorkType } from '@ftth/shared';
import ExcelJS from 'exceljs';
import type {
  ContractorCertificateWorkbook,
  FrozenContractorVersion,
} from '../application/contractor-certificate.ports.js';
import {
  assertContractorFiguresAddUp,
  contractorTotals,
  type ContractorDetailRow,
} from '../domain/contractor-certificate.js';
import { exactNumberOrNull } from '../domain/invoice-formula.js';

/**
 * The contractor certificate as an Excel workbook (ADR-063 part 6, fixed system layout): «مستخلص
 * المقاول» (one row per item and price, by section) and «تفصيل حسب الكابينة» (place and
 * supervisor). Right to left, A4, one page wide. Line totals and totals are real formulas whose
 * cached results are the frozen figures; texts are always string cells, never formulas.
 */

const SHEET_MAIN = 'مستخلص المقاول';
const SHEET_DETAIL = 'تفصيل حسب الكابينة';
const TITLE = 'مستخلص مقاول';
const ORDINALS = ['أولاً', 'ثانياً', 'ثالثاً'] as const;
const SECTIONS: Record<WorkType, string> = {
  civil: 'الأعمال المدنية',
  installation: 'التركيبات',
  planning: 'أعمال التخطيط',
};
const MAIN_HEADS = ['م', 'رقم البند', 'وصف الأعمال', 'الوحدة', 'الكمية', 'سعر المقاول', 'الإجمالي'];
const DETAIL_HEADS = [
  'م',
  'رقم البند',
  'وصف الأعمال',
  'المشرف',
  'الوحدة',
  'الكمية',
  'سعر المقاول',
  'الإجمالي',
];
const MAIN_WIDTHS = [5, 11, 58, 8, 12, 12, 15];
const DETAIL_WIDTHS = [5, 11, 50, 18, 8, 12, 12, 15];
const SIGNATURE = 'الاسم / التوقيع : ....................';
/** A fact the work order does not have yet: dots to be filled by hand. */
const BLANK = '........';

/** In the API image (fonts-hosny-amiri); covers Arabic and Latin. */
const FONT = 'Amiri';
const FONT_SIZE = 12;
const LINE_HEIGHT = 22;
const LINE_FORMAT = '#,##0.00';
const TOTAL_FORMAT = '#,##0.000';

const thin = { style: 'thin' as const };
const BORDER = { top: thin, left: thin, bottom: thin, right: thin };
const FILL = {
  type: 'pattern' as const,
  pattern: 'solid' as const,
  fgColor: { argb: 'FFE7EEF7' },
};

/**
 * A code or date inside an Arabic sentence, kept left to right (LRM … LRM RLM): without the marks
 * «1-4» after Arabic letters is displayed «4-1».
 */
const ltr = (text: string): string => `‎${text}‎‏`;
/** Characters shown, without the direction marks. */
const shown = (text: string): number => text.replace(/[\u200E\u200F]/g, '').length;
const dayMonthYear = (isoDate: string): string => isoDate.split('-').reverse().join('/');

/** `#,##0` with exactly the decimals of the value, so none is hidden. */
function exactFormat(value: string): string {
  const decimals = value.split('.')[1]?.length ?? 0;
  return decimals === 0 ? '#,##0' : `#,##0.${'0'.repeat(decimals)}`;
}

type Row = ContractorCertificateLine & { supervisorName?: string };

/**
 * The description cell: the item's description, then the scope of his contractor line when he
 * holds a part of it (ADR-093: «… — نطاق العمل: لحام البوكس»).
 */
export const describedRow = (
  row: Pick<ContractorCertificateLine, 'description' | 'scope'>,
): string => (row.scope ? `${row.description} — نطاق العمل: ${row.scope}` : row.description);

class CertificateSheet {
  private row = 1;
  private readonly columns: number;
  /** Where the number columns start: الكمية / سعر المقاول / الإجمالي are the last three. */
  private readonly qtyCol: number;

  constructor(
    private readonly sheet: ExcelJS.Worksheet,
    widths: readonly number[],
    private readonly heads: readonly string[],
  ) {
    this.columns = widths.length;
    this.qtyCol = widths.length - 2;
    widths.forEach((width, index) => {
      sheet.getColumn(index + 1).width = width;
    });
  }

  private letter(column: number): string {
    return this.sheet.getColumn(column).letter;
  }

  private width(from: number, to: number): number {
    let total = 0;
    for (let c = from; c <= to; c += 1) total += this.sheet.getColumn(c).width ?? 10;
    return total;
  }

  private put(
    column: number,
    value: ExcelJS.CellValue,
    style: {
      bold?: boolean;
      size?: number;
      align?: 'center' | 'right';
      ltr?: boolean;
      border?: boolean;
      fill?: boolean;
      numFmt?: string;
    } = {},
  ): void {
    const cell = this.sheet.getCell(this.row, column);
    cell.value = value;
    cell.font = { name: FONT, size: style.size ?? FONT_SIZE, bold: style.bold ?? false };
    cell.alignment = {
      horizontal: style.align ?? 'center',
      vertical: 'middle',
      readingOrder: style.ltr ? 'ltr' : 'rtl',
      ...(style.align === 'right' ? { indent: 1 } : {}),
      // Numbers shrink to fit instead of showing «####»; texts wrap.
      ...(style.numFmt ? { shrinkToFit: true } : { wrapText: true }),
    };
    if (style.border) cell.border = BORDER;
    if (style.fill) cell.fill = FILL;
    if (style.numFmt) cell.numFmt = style.numFmt;
  }

  /** A text over the columns `from`–`to` of the current row; taller when it wraps. */
  private wide(
    from: number,
    to: number,
    text: string,
    style: Parameters<CertificateSheet['put']>[2] = {},
  ): void {
    for (let c = from; c <= to; c += 1) this.put(c, null, style);
    this.put(from, text, style);
    if (to > from) this.sheet.mergeCells(this.row, from, this.row, to);
    this.grow(from, to, text);
  }

  /**
   * Makes the current row high enough for the text: merged cells never grow by themselves, and
   * LibreOffice keeps the default height (the PDF would clip the letters).
   */
  private grow(from: number, to: number, text: string): void {
    const perLine = this.perLine(from, to);
    const lines = text
      .split('\n')
      .reduce((sum, part) => sum + Math.max(1, Math.ceil(shown(part) / perLine)), 0);
    const row = this.sheet.getRow(this.row);
    row.height = Math.min(400, Math.max(row.height ?? 0, lines * LINE_HEIGHT));
  }

  /** Characters that surely fit one line of the columns. */
  private perLine(from: number, to: number): number {
    return Math.max(1, Math.floor(this.width(from, to) * 0.9));
  }

  /** Names after a label; lines are broken between names, never inside «1-25». */
  private list(from: number, to: number, label: string, names: readonly string[]): string {
    const perLine = this.perLine(from, to);
    let text = `${label} : ${names[0] ?? '—'}`;
    let length = shown(text);
    for (const name of names.slice(1)) {
      const breaks = length + shown(name) + 3 > perLine;
      text += breaks ? ` ،\n${name}` : ` ، ${name}`;
      length = breaks ? shown(name) : length + shown(name) + 3;
    }
    return text;
  }

  header(title: string, version: FrozenContractorVersion): void {
    const { header } = version;
    this.wide(1, this.columns, title, { bold: true, size: 16 });
    this.row += 1;
    const contractName = header.contractName ? ` – (${header.contractName})` : '';
    const pairs: [string, string][] = [
      [
        `العقد : عقد رقم (${ltr(header.contractNumber)})${contractName}`,
        `مستخلص مقاول رقم ( ${version.number} )`,
      ],
      [`المقاول : ${header.contractorName}`, `بتاريخ : ${ltr(dayMonthYear(version.issueDate))}`],
      [
        `أمر تكليف : ${ltr(header.workOrderNumber)}`,
        `سنترال : ${header.central ?? BLANK} – محافظة ${header.governorate ?? BLANK}`,
      ],
      [
        this.list(1, 3, 'موقع', header.siteNames),
        this.list(4, this.columns, 'الكابينات', header.cabinetNames.map(ltr)),
      ],
    ];
    for (const [first, second] of pairs) {
      this.wide(1, 3, first, { bold: true, align: 'right' });
      this.wide(4, this.columns, second, { bold: true, align: 'right' });
      this.row += 1;
    }
    this.wide(1, this.columns, this.list(1, this.columns, 'المشرفين', header.supervisorNames), {
      bold: true,
      align: 'right',
    });
    this.row += 1;
    this.heads.forEach((text, index) =>
      this.put(index + 1, text, { bold: true, border: true, fill: true }),
    );
    const head = this.row;
    this.grow(1, this.columns, '');
    this.sheet.pageSetup = {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      printTitlesRow: `${head}:${head}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    };
    this.row += 1;
  }

  /** A titled block of rows with its subtotal; returns the address of the subtotal cell. */
  block(title: string, totalLabel: string, rows: readonly Row[]): string {
    this.wide(1, this.columns, title, { bold: true, align: 'right', border: true });
    this.row += 1;
    const first = this.row;
    rows.forEach((row, index) => {
      const cell = { border: true };
      this.put(1, index + 1, cell);
      this.put(2, row.code, { ...cell, ltr: true, numFmt: '@' });
      const description = describedRow(row);
      this.put(3, description, { ...cell, align: 'right' });
      this.grow(3, 3, description);
      if (row.supervisorName !== undefined && this.heads === DETAIL_HEADS) {
        this.put(4, row.supervisorName, cell);
        this.grow(4, 4, row.supervisorName);
      }
      this.put(this.qtyCol - 1, row.unit, cell);
      this.grow(this.qtyCol - 1, this.qtyCol - 1, row.unit);
      this.number(this.qtyCol, row.quantity);
      this.number(this.qtyCol + 1, row.unitPrice);
      const qty = `${this.letter(this.qtyCol)}${this.row}`;
      const price = `${this.letter(this.qtyCol + 1)}${this.row}`;
      this.formula(`${qty}*${price}`, row.lineTotal, LINE_FORMAT, false);
      this.row += 1;
    });
    const column = this.letter(this.columns);
    return this.total(
      totalLabel,
      `SUM(${column}${first}:${column}${this.row - 1})`,
      addExact(...rows.map((row) => row.lineTotal)),
    );
  }

  /** A labelled total row; returns the address of its value. */
  total(label: string, formula: string, value: string): string {
    this.wide(1, this.columns - 1, label, { bold: true, border: true, fill: true });
    this.formula(formula, value, TOTAL_FORMAT, true);
    const address = `${this.letter(this.columns)}${this.row}`;
    this.row += 1;
    return address;
  }

  signatures(): void {
    this.row += 1;
    for (const [first, second] of [
      ['عن المقاول', 'عن الشركة'],
      [SIGNATURE, SIGNATURE],
    ] as const) {
      this.wide(1, 3, first, { bold: true });
      this.wide(4, this.columns, second, { bold: true });
      this.row += 1;
    }
  }

  /** The exact number, or its exact text when an Excel number would lose a digit. */
  private number(column: number, value: string): void {
    this.put(column, exactNumberOrNull(value) ?? value, {
      border: true,
      ltr: true,
      numFmt: exactFormat(value),
    });
  }

  /** A real formula; its cached result is the frozen figure (as near as an Excel number gets). */
  private formula(formula: string, result: string, numFmt: string, total: boolean): void {
    this.put(
      this.columns,
      { formula, result: Number(result), date1904: false },
      { border: true, ltr: true, numFmt, bold: total, fill: total },
    );
  }
}

/** Consecutive rows of the same cabinet, or of «رئيسي» / «التخطيط» of a site. */
function blocksOf(rows: readonly ContractorDetailRow[]): ContractorDetailRow[][] {
  const blocks: ContractorDetailRow[][] = [];
  let last = '';
  for (const row of rows) {
    const key = JSON.stringify([row.place, row.siteId, row.cabinetName]);
    if (key === last) blocks[blocks.length - 1]?.push(row);
    else blocks.push([row]);
    last = key;
  }
  return blocks;
}

function blockName(row: ContractorDetailRow, severalSites: boolean): string {
  const name =
    row.place === 'cabinet'
      ? `كابينة ${ltr(row.cabinetName ?? '')}`
      : row.place === 'main'
        ? 'رئيسي'
        : 'التخطيط';
  return severalSites ? `${name} – ${row.siteName}` : name;
}

export class ExcelJsContractorCertificate implements ContractorCertificateWorkbook {
  async write(version: FrozenContractorVersion): Promise<Buffer> {
    assertContractorFiguresAddUp(version);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'FTTH Site Tracker';
    const view = { views: [{ rightToLeft: true }] };

    const main = new CertificateSheet(
      workbook.addWorksheet(SHEET_MAIN, view),
      MAIN_WIDTHS,
      MAIN_HEADS,
    );
    main.header(TITLE, version);
    const subtotals = contractorTotals(version.lines).sections.map(({ workType }, index) => {
      const name = SECTIONS[workType];
      return main.block(
        `${ORDINALS[index] ?? ''} : ${name}`,
        `إجمالي ${name}`,
        version.lines.filter((line) => line.workType === workType),
      );
    });
    main.total('إجمالي قيمة الأعمال (بدون أي خصومات)', subtotals.join('+'), version.total);
    main.signatures();

    const detail = new CertificateSheet(
      workbook.addWorksheet(SHEET_DETAIL, view),
      DETAIL_WIDTHS,
      DETAIL_HEADS,
    );
    detail.header(`${TITLE} – ${SHEET_DETAIL}`, version);
    const severalSites = version.header.siteNames.length > 1;
    const blocks = blocksOf(version.detail).map((rows) => {
      const name = blockName(rows[0] as ContractorDetailRow, severalSites);
      return detail.block(name, `إجمالي ${name}`, rows);
    });
    detail.total('الإجمالي (نفس إجمالي المستخلص)', blocks.join('+'), version.total);

    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}
