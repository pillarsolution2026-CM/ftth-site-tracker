import ExcelJS from 'exceljs';
import type { SheetHeader, TakeoffSheetWorkbook } from '../application/takeoff-sheets.ports.js';
import { exactNumberOrNull } from '../domain/invoice-formula.js';
import type {
  RowLabel,
  SheetBook,
  SheetItem,
  SheetPage,
  SheetRow,
} from '../domain/takeoff-sheets.js';

/**
 * The takeoff sheets as one Excel workbook (ADR-063 part 5-B), laid out for A4 printing: each page
 * is a block (header, item columns, rows, total, signatures) followed by a page break; the sheet is
 * fitted to one page wide. Right to left; codes and numbers as written.
 */

/** Item columns above which a sheet prints landscape. */
const PORTRAIT_MAX_COLUMNS = 8;
/** Data rows that fit one A4 sheet under the header and above the total and signatures. */
const ROWS_PORTRAIT = 25;
const ROWS_LANDSCAPE = 14;

export const isLandscape = (columnCount: number): boolean => columnCount > PORTRAIT_MAX_COLUMNS;
export const a4RowsPerPage = (columnCount: number): number =>
  isLandscape(columnCount) ? ROWS_LANDSCAPE : ROWS_PORTRAIT;

const TITLES = { civil: 'حصر أعمال مدنية', installation: 'حصر أعمال تدفيع وتركيبات' } as const;
const DIM_LABELS = ['الطول (م)', 'العرض (م)', 'العمق (م)', 'الكمية'] as const;
const FIRST_ITEM_COLUMN = 4;

const thin = { style: 'thin' as const };
const BORDER = { top: thin, left: thin, bottom: thin, right: thin };
const BOLD = { bold: true };
const CENTER = { horizontal: 'center' as const, vertical: 'middle' as const, wrapText: true };
const HEAD_FILL = {
  type: 'pattern' as const,
  pattern: 'solid' as const,
  fgColor: { argb: 'FFE7EEF7' },
};

function labelText(label: RowLabel): [string, string] {
  switch (label.kind) {
    case 'route':
      return [label.from, label.to];
    case 'cabinet':
      return ['الكابينة', ''];
    case 'element':
      return [label.name, ''];
    case 'page':
      return [`صفحة رقم ${label.pageNo}`, ''];
    case 'cabinetSheet':
      return [`كابينة ${label.name}`, ''];
    case 'main':
      return ['رئيسي', ''];
    case 'addedBack':
      return ['مخصوم سابق أُضيف لهذا المستخلص', ''];
  }
}

/** A number cell when Excel keeps it exactly, else the exact text. */
function quantityValue(value: string | null): ExcelJS.CellValue {
  if (value === null) return null;
  return exactNumberOrNull(value) ?? value;
}

interface Block {
  /** Title line under the kind, e.g. «مسار في الكابينة». */
  subtitle: string;
  cabinet: string | null;
  siteName: string;
  /** «صفحة رقم X من Y», or a word for the cabinet / total pages. */
  pageLabel: string;
  page: SheetPage;
}

class SheetWriter {
  private row = 1;
  private widest = 0;

  constructor(
    private readonly sheet: ExcelJS.Worksheet,
    private readonly book: SheetBook,
    private readonly header: SheetHeader,
  ) {}

  private item(id: string): SheetItem {
    const item = this.book.items.find((i) => i.workOrderItemId === id);
    if (!item) throw new Error(`takeoff sheets: unknown item ${id}`);
    return item;
  }

  private text(rowNo: number, col: number, value: string, style: Partial<ExcelJS.Style> = {}) {
    const cell = this.sheet.getCell(rowNo, col);
    cell.value = value;
    Object.assign(cell, style);
    return cell;
  }

  private merge(rowNo: number, from: number, to: number): void {
    if (to > from) this.sheet.mergeCells(rowNo, from, rowNo, to);
  }

  write(block: Block): void {
    const { page } = block;
    const withDims = new Set(
      page.columns.filter((id) =>
        page.rows.some((r) => {
          const cell = r.cells.get(id);
          return cell !== undefined && cell.lengthM !== null;
        }),
      ),
    );
    const spans = page.columns.map((id) => ({ id, width: withDims.has(id) ? 4 : 1 }));
    const lastCol = FIRST_ITEM_COLUMN - 1 + spans.reduce((n, s) => n + s.width, 0);
    const right = Math.max(lastCol, 6);
    this.widest = Math.max(this.widest, lastCol - FIRST_ITEM_COLUMN + 1);

    // Header.
    const h = this.header;
    this.text(this.row, 1, TITLES[this.book.kind], {
      font: { bold: true, size: 14 },
      alignment: CENTER,
    });
    this.merge(this.row, 1, right);
    this.row += 1;
    this.text(this.row, 1, block.subtitle, { font: BOLD, alignment: CENTER });
    this.merge(this.row, 1, right);
    this.row += 1;
    const facts: [string, string][] = [
      ['الموقع', block.siteName],
      ['السنترال', h.central],
      ['المحافظة', h.governorate],
      ['الكابينة', block.cabinet ?? '—'],
      ['أمر التكليف', h.workOrderNumber],
      ['المستخلص رقم', `${h.certificateNumber} (نسخة ${h.version})`],
    ];
    const half = Math.ceil(right / 3);
    for (let line = 0; line < 2; line += 1) {
      for (let part = 0; part < 3; part += 1) {
        const fact = facts[line * 3 + part];
        if (!fact) continue;
        const [label, value] = fact;
        const from = 1 + part * half;
        const to = Math.min(right, from + half - 1);
        if (from > right) continue;
        this.text(this.row, from, `${label} : ${value}`, { font: BOLD });
        this.merge(this.row, from, to);
      }
      this.row += 1;
    }
    this.text(this.row, 1, block.pageLabel, { font: BOLD, alignment: CENTER });
    this.merge(this.row, 1, right);
    this.row += 2;

    // Column heads: description / code / sub-column / unit.
    const top = this.row;
    const head = (r: number, c: number, v: string) =>
      this.text(r, c, v, { font: BOLD, alignment: CENTER, border: BORDER, fill: HEAD_FILL });
    for (let r = top; r < top + 4; r += 1) for (let c = 1; c <= lastCol; c += 1) head(r, c, '');
    head(top, 1, 'م');
    head(top, 2, 'من');
    head(top, 3, 'إلى');
    for (const c of [1, 2, 3]) this.sheet.mergeCells(top, c, top + 3, c);
    let col = FIRST_ITEM_COLUMN;
    for (const span of spans) {
      const item = this.item(span.id);
      head(top, col, item.description);
      this.merge(top, col, col + span.width - 1);
      head(top + 1, col, item.code);
      this.merge(top + 1, col, col + span.width - 1);
      if (span.width === 4) DIM_LABELS.forEach((label, i) => head(top + 2, col + i, label));
      head(top + 3, col + span.width - 1, item.unit);
      col += span.width;
    }
    this.row = top + 4;

    // Rows, then the total.
    const body = (rowNo: number, row: SheetRow | null, index: number | null, total = false) => {
      const [from, to] = row ? labelText(row.label) : ['الإجمالي', ''];
      const style = {
        border: BORDER,
        alignment: CENTER,
        ...(total ? { font: BOLD, fill: HEAD_FILL } : {}),
      };
      this.text(rowNo, 1, index === null ? '' : String(index), style);
      this.text(rowNo, 2, from, style);
      this.text(rowNo, 3, to, style);
      if (to === '' && !(row && row.label.kind === 'route'))
        this.sheet.mergeCells(rowNo, 2, rowNo, 3);
      let c = FIRST_ITEM_COLUMN;
      for (const span of spans) {
        const cell = row
          ? row.cells.get(span.id)
          : {
              quantity: page.total.get(span.id) ?? null,
              lengthM: null,
              widthM: null,
              depthM: null,
            };
        const values =
          span.width === 4
            ? [
                cell?.lengthM ?? null,
                cell?.widthM ?? null,
                cell?.depthM ?? null,
                cell?.quantity ?? null,
              ]
            : [cell?.quantity ?? null];
        values.forEach((v, i) => {
          const target = this.sheet.getCell(rowNo, c + i);
          target.value = quantityValue(v);
          Object.assign(target, style);
        });
        c += span.width;
      }
    };
    page.rows.forEach((r, i) => {
      body(this.row, r, i + 1);
      this.row += 1;
    });
    body(this.row, null, null, true);
    this.row += 2;

    // Signatures.
    const mid = Math.max(3, Math.floor(right / 2));
    this.text(this.row, 1, 'عن الشركة المنفذة', { font: BOLD, alignment: CENTER });
    this.merge(this.row, 1, mid);
    this.text(this.row, mid + 1, 'عن العميل', { font: BOLD, alignment: CENTER });
    this.merge(this.row, mid + 1, right);
    this.row += 1;
    this.text(this.row, 1, 'الاسم : ....................   التوقيع : ....................', {
      alignment: CENTER,
    });
    this.merge(this.row, 1, mid);
    this.text(this.row, mid + 1, 'الاسم : ....................   التوقيع : ....................', {
      alignment: CENTER,
    });
    this.merge(this.row, mid + 1, right);
    this.sheet.getRow(this.row).addPageBreak();
    this.row += 1;
  }

  finish(): void {
    this.sheet.getColumn(1).width = 5;
    this.sheet.getColumn(2).width = 16;
    this.sheet.getColumn(3).width = 16;
    for (let c = FIRST_ITEM_COLUMN; c < FIRST_ITEM_COLUMN + Math.max(this.widest, 3); c += 1) {
      this.sheet.getColumn(c).width = 13;
    }
    this.sheet.pageSetup = {
      ...this.sheet.pageSetup,
      paperSize: 9,
      orientation: isLandscape(this.widest) ? 'landscape' : 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    };
  }
}

/** Excel sheet names: ≤ 31 characters, none of []:*?/\, unique (case-insensitive). */
function sheetName(wanted: string, used: Set<string>): string {
  const base =
    wanted
      .replace(/[[\]:*?/\\]/g, '-')
      .slice(0, 28)
      .trim() || 'Sheet';
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base} ${n}`.slice(0, 31);
  used.add(name.toLowerCase());
  return name;
}

export class ExcelJsTakeoffSheets implements TakeoffSheetWorkbook {
  async write(book: SheetBook, header: SheetHeader): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'FTTH Site Tracker';
    const used = new Set<string>();
    const add = (name: string) => {
      const sheet = workbook.addWorksheet(sheetName(name, used), {
        views: [{ rightToLeft: true }],
      });
      return new SheetWriter(sheet, book, header);
    };
    const allSites = [
      ...new Set([...book.cabinets.map((c) => c.siteId), ...(book.main?.siteIds ?? [])]),
    ];
    const sitesText = (ids: readonly string[]) => ids.map(header.siteName).join('، ');

    const total = add('الإجمالي');
    total.write({
      subtitle: 'إجمالي المستخلص',
      cabinet: book.cabinets.map((c) => c.cabinetName).join('، ') || null,
      siteName: sitesText(allSites),
      pageLabel: 'الإجمالي',
      page: book.summary,
    });
    total.finish();

    const mainBook = book.main;
    if (mainBook) {
      const main = add('رئيسي');
      mainBook.pages.forEach((page, i, all) =>
        main.write({
          subtitle: 'الرئيسي',
          cabinet: null,
          siteName: sitesText(mainBook.siteIds),
          pageLabel: `صفحة رقم ${i + 1} من ${all.length}`,
          page,
        }),
      );
      main.finish();
    }

    for (const cabinet of book.cabinets) {
      const writer = add(`Cab ${cabinet.cabinetName}`);
      const siteName = header.siteName(cabinet.siteId);
      cabinet.pages.forEach((page, i, all) =>
        writer.write({
          subtitle:
            page.kind === 'route'
              ? 'مسار في الكابينة'
              : page.kind === 'unattached'
                ? 'عناصر غير متصلة بمسار من الكابينة'
                : 'الكابينة',
          cabinet: cabinet.cabinetName,
          siteName,
          pageLabel: `صفحة رقم ${i + 1} من ${all.length}`,
          page,
        }),
      );
      writer.write({
        subtitle: 'إجمالي الكابينة',
        cabinet: cabinet.cabinetName,
        siteName,
        pageLabel: 'صفحة الكابينة',
        page: cabinet.summary,
      });
      writer.finish();
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}
