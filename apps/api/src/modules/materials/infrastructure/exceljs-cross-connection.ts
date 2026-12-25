import type {
  CrossConnectionField,
  CrossConnectionMissing,
  CrossConnectionReason,
} from '@ftth/shared';
import ExcelJS from 'exceljs';
import {
  a4PageSetup,
  BOLD,
  BORDER,
  CENTER,
  HEAD_FILL,
  mergeColumns,
  quantityValue,
  writeText,
} from '../../finance/infrastructure/exceljs-a4-sheet.js';
import type { CrossConnectionWorkbook } from '../application/cross-connection.ports.js';
import type { BoxRow, CrossConnectionSheet } from '../domain/cross-connection.js';

/**
 * The cross-connection workbook (ADR-068): the owner's template (one row per box, A…AK) and the
 * sheet of what is missing. Three source colours: from the system, computed, filled outside.
 */

export const SHEET_NAME = 'الكروس كونيكشن';
export const MISSING_SHEET_NAME = 'النواقص';
export const NO_MISSING_TEXT = 'لا توجد نواقص';
export const titleOf = (cabinetName: string): string => `الكروس كونكشن – ${cabinetName}`;

/** S = from the system, C = computed, O = filled outside. */
const FILL = {
  S: 'FFDDEBF7',
  C: 'FFE4DFEC',
  O: 'FFEDEDED',
  section: 'FFBDD7EE',
  bar: 'FF305496',
} as const;
type Source = 'S' | 'C' | 'O';

const LAST_COLUMN = 37; // AK
const CABINET_LAST = 32; // AF
const WIDTHS: readonly (number | null)[] = [
  10,
  13,
  13,
  10,
  null,
  10,
  null,
  10,
  null,
  11,
  11,
  13,
  8,
  12,
  13,
  8,
  8,
  8,
  12,
  8,
  null,
  8,
  20,
  10,
  12,
  11,
  11,
  12,
  8,
  8,
  10,
  8,
  15,
  10,
  8,
  8,
  8,
];

type Head = readonly [string, Source];
const h = (text: string, source: Source): Head => [text, source];

const CABINET_HEAD_AR: readonly Head[] = [
  h('الاسم', 'S'),
  h('كود الكابينة', 'O'),
  h('كود السنترال', 'O'),
  h('اسم السنترال', 'S'),
  h('رقم السنترال', 'O'),
  h('الموقع', 'S'),
  h('أمر التكليف', 'S'),
  h('الرئيسية', 'O'),
  h('الفرعية', 'O'),
  h('Lat', 'S'),
  h('Long', 'S'),
  h('العنوان', 'S'),
  h('عدد البوكسات', 'S'),
  h('GPON Host', 'O'),
  h('Passive ODF / كاسيت', 'O'),
  h('السعة', 'O'),
  h('الشعيرات', 'O'),
  h('الشعيرات', 'S'),
  h('الطول م', 'S'),
  h('أول', 'S'),
  h('آخر', 'S'),
  h('رقم', 'S'),
  h('النوع', 'S'),
  h('اللون / الرقم', 'S'),
  h('الطول م', 'S'),
  h('أول', 'S'),
  h('آخر', 'S'),
  h('ODF1 / كاسيت', 'S'),
  h('سعة ODF1', 'S'),
  h('توصيل', 'S'),
  h('LGX العدد × السعة', 'S'),
  h('سعة ODF2', 'S'),
];
const CABINET_HEAD_EN: readonly string[] = [
  'Name',
  'POP ID',
  'FCC Code',
  'POP NAME',
  'Central POP ID',
  'Site',
  'WO',
  'Main C.B',
  'Sub C.B',
  'Lat',
  'Long',
  'Address',
  'Boxes',
  'GPON Host',
  'ODF / Cassette',
  'Capacity',
  'Fibers',
  'Core',
  'Length',
  'Start',
  'End',
  'No.',
  'Type',
  'Color / No.',
  'Length',
  'Start',
  'End',
  'ODF1 / Cassette',
  'ODF1 Capacity',
  'Connection',
  'LGX',
  'ODF2 Capacity',
];
const CABINET_SECTIONS: readonly (readonly [string, number, number])[] = [
  ['الكابينة  /  Cabinet', 1, 13],
  ['السنترال  /  Central side', 14, 17],
  ['كابل التغذية  /  Feeder cable', 18, 21],
  ['الباندل الرئيسي للكابينة  /  Feeder bundle', 22, 27],
  ['جوه الكابينة  /  Inside cabinet', 28, 32],
];

const BOX_SECTIONS: readonly (readonly [string, number, number])[] = [
  ['المفتاح  /  Key', 1, 4],
  ['السنترال – GPON  /  POP', 5, 11],
  ['السنترال – Passive ODF  /  Passive ODF', 12, 13],
  ['الكابينة – دخول ODF1  /  Cabinet IN', 14, 15],
  ['مقسم الكابينة LGX  /  Splitter', 16, 18],
  ['الكابينة – خروج ODF2  /  Cabinet OUT', 19, 21],
  ['البوكس  /  Box', 22, 27],
  ['كابل البوكس  /  Fiber cable', 28, 31],
  ['باندل البوكس  /  Bundle', 32, 37],
];
const BOX_HEAD_AR: readonly Head[] = [
  h('م', 'S'),
  h('الكابينة', 'S'),
  h('كود الكابينة', 'O'),
  h('كود السنترال', 'O'),
  h('Shelf', 'O'),
  h('Card', 'O'),
  h('Port', 'O'),
  h('GPON ODF', 'O'),
  h('بورت', 'O'),
  h('Active ODF', 'O'),
  h('بورت', 'O'),
  h('ODF / كاسيت', 'O'),
  h('بورت', 'C'),
  h('ODF1 / كاسيت', 'S'),
  h('بورت', 'C'),
  h('رقم', 'C'),
  h('السعة', 'S'),
  h('بورت', 'C'),
  h('ODF2 / كاسيت', 'C'),
  h('بورت', 'C'),
  h('الشعيرات', 'C'),
  h('رقم البوكس', 'S'),
  h('النوع', 'S'),
  h('السعة', 'S'),
  h('العنوان', 'S'),
  h('Lat', 'S'),
  h('Long', 'S'),
  h('الشعيرات', 'S'),
  h('الطول م', 'S'),
  h('أول', 'S'),
  h('آخر', 'S'),
  h('رقم', 'S'),
  h('النوع', 'S'),
  h('اللون / الرقم', 'S'),
  h('الطول م', 'S'),
  h('أول', 'S'),
  h('آخر', 'S'),
];
const BOX_HEAD_EN: readonly string[] = [
  '#',
  'Cabinet',
  'POP ID',
  'FCC Code',
  'Shelf',
  'Card',
  'Port',
  'GPON ODF',
  'Port',
  'Active ODF',
  'Port',
  'ODF / Cassette',
  'Port',
  'ODF / Cassette',
  'Port',
  'No.',
  'Capacity',
  'Port No.',
  'ODF / Cassette',
  'Port',
  'Connection',
  'Box No.',
  'Type',
  'Capacity',
  'Address',
  'Lat',
  'Long',
  'Core',
  'Length',
  'Start',
  'End',
  'No.',
  'Type',
  'Color / No.',
  'Length',
  'Start',
  'End',
];

const LEGEND: readonly (readonly [string, Source, number, number])[] = [
  ['من السيستم: تسجيل المشرف (الأعمال والمهمات) أو الرسم', 'S', 1, 12],
  ['يتحسب أوتوماتيك بالترتيب (البوكس ← LGX ← ODF)', 'C', 13, 24],
  ['بيطلع فاضي – بيتملي برا السيستم على الشيت (الأكواد وجهة السنترال)', 'O', 25, 37],
];

const ROW = {
  title: 1,
  legend: 2,
  cabinetBar: 4,
  cabinetSection: 5,
  cabinetHead: 6,
  cabinetValues: 8,
};
const BOX_BAR = 10;
const BOX_SECTION = 11;
const BOX_HEAD = 12;
const FIRST_BOX_ROW = 14;

const RTL = { horizontal: 'center', vertical: 'middle', wrapText: true } as const;
const VALUE = {
  horizontal: 'center',
  vertical: 'middle',
  wrapText: true,
  readingOrder: 'ltr',
} as const;
const fillOf = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

/** Arabic names of the fields and reasons of the sheet of what is missing. */
export const FIELD_LABELS: Readonly<Record<CrossConnectionField, string>> = {
  cabinet_gps: 'موقع الكابينة (GPS)',
  feeder_cable: 'كابل التغذية',
  feeder_bundle: 'الباندل الرئيسي للكابينة',
  odf1: 'ODF1',
  odf2: 'ODF2',
  lgx: 'مقسم الكابينة LGX',
  box_number: 'رقم البوكس',
  box: 'البوكس (النوع والسعة)',
  box_gps: 'موقع البوكس (GPS)',
  box_cable: 'كابل البوكس',
  box_bundle: 'باندل البوكس',
  box_ports: 'بورتات البوكس في ODF2',
};
export const REASON_LABELS: Readonly<Record<CrossConnectionReason, string>> = {
  not_recorded: 'لم يُسجَّل',
  pending_review: 'مُسجَّل ولم تتم مراجعته بعد',
  returned: 'مُرتجع للمشرف',
  rejected: 'مرفوض',
  no_gps: 'معتمد بدون موقع GPS',
  unclear: 'غير واضح (قيم مختلفة مُسجَّلة)',
  needs_feeder: 'يتحدد بعد تسجيل كابل التغذية',
  no_box_material: 'التركيب معتمد بدون مهمة البوكس (النوع والسعة)',
  no_route: 'لا يوجد في الرسم العام مسار ينتهي عند الكابينة',
  several_routes: 'أكثر من مسار في الرسم العام ينتهي عند الكابينة',
  bad_number: 'رقم البوكس في الرسم ليس رقمًا صحيحًا موجبًا',
  duplicate_number: 'رقم البوكس مكرر في الرسم',
  mixed: 'قيم مختلفة (كابلات أو LGX بسعات مختلفة)',
  short: 'مخارج LGX المُسجَّلة أقل من البوكسات',
  clash: 'نفس البورت متسجّل لبوكس تاني في الكابينة',
  over_capacity: 'رقم الكاسيت أكبر من سعة ODF2 المُسجَّلة',
  no_tube_colour: 'لون الأنبوب غير مُسجَّل على البوكس',
  no_bundle_number: 'رقم الباندل غير مُسجَّل على البوكس',
  bundle_not_recorded: 'لا يوجد باندل معتمد بهذا الرقم في الكابينة',
};

const MISSING_COLUMNS = [
  ['البوكس / الكابينة', 24],
  ['البيان', 28],
  ['السبب', 44],
  ['كومنت المراجعة', 44],
  ['تاريخ الشغل', 14],
] as const;

export class ExcelJsCrossConnection implements CrossConnectionWorkbook {
  async write(
    sheet: CrossConnectionSheet,
    header: { workOrderNumber: string | null },
  ): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'FTTH Site Tracker';
    this.writeMain(workbook, sheet, header);
    this.writeMissing(workbook, sheet);
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  private writeMain(
    workbook: ExcelJS.Workbook,
    data: CrossConnectionSheet,
    header: { workOrderNumber: string | null },
  ): void {
    const sheet = workbook.addWorksheet(SHEET_NAME, {
      views: [{ rightToLeft: true, showGridLines: false }],
    });
    WIDTHS.forEach((width, i) => {
      if (width !== null) sheet.getColumn(i + 1).width = width;
    });
    const merged = (
      row: number,
      from: number,
      to: number,
      text: string,
      style: Partial<ExcelJS.Style>,
    ) => {
      writeText(sheet, row, from, text, style);
      for (let col = from + 1; col <= to; col += 1) Object.assign(sheet.getCell(row, col), style);
      mergeColumns(sheet, row, from, to);
    };

    merged(ROW.title, 1, LAST_COLUMN, titleOf(data.cabinetName), {
      font: { bold: true, size: 14 },
      alignment: { horizontal: 'center', vertical: 'middle' },
      border: BORDER,
    });
    sheet.getRow(ROW.title).height = 24;
    for (const [text, source, from, to] of LEGEND) {
      merged(ROW.legend, from, to, text, {
        font: { size: 9 },
        fill: fillOf(FILL[source]),
        alignment: RTL,
        border: BORDER,
      });
    }
    sheet.getRow(ROW.legend).height = 28;

    const bar = (row: number, text: string) =>
      merged(row, 1, LAST_COLUMN, text, {
        font: { bold: true, size: 12, color: { argb: 'FFFFFFFF' } },
        fill: fillOf(FILL.bar),
        alignment: { horizontal: 'center' },
        border: BORDER,
      });
    const sections = (row: number, list: readonly (readonly [string, number, number])[]) => {
      for (const [text, from, to] of list) {
        merged(row, from, to, text, {
          font: { bold: true, size: 10 },
          fill: fillOf(FILL.section),
          alignment: RTL,
          border: BORDER,
        });
      }
    };
    const heads = (row: number, list: readonly Head[]) => {
      list.forEach(([text, source], i) =>
        writeText(sheet, row, i + 1, text, {
          font: { bold: true, size: 9 },
          fill: fillOf(FILL[source]),
          alignment: RTL,
          border: BORDER,
        }),
      );
    };
    const englishHeads = (row: number, texts: readonly string[], list: readonly Head[]) => {
      texts.forEach((text, i) =>
        writeText(sheet, row, i + 1, text, {
          font: { bold: true, size: 9 },
          fill: fillOf(FILL[list[i]?.[1] ?? 'S']),
          alignment: RTL,
          border: BORDER,
        }),
      );
    };

    // --- the cabinet
    bar(ROW.cabinetBar, 'بيانات الكابينة  /  Cabinet');
    sections(ROW.cabinetSection, CABINET_SECTIONS);
    heads(ROW.cabinetHead, CABINET_HEAD_AR);
    englishHeads(ROW.cabinetHead + 1, CABINET_HEAD_EN, CABINET_HEAD_AR);
    sheet.getRow(ROW.cabinetHead).height = 28;
    const cabinet = data.cabinet;
    const cabinetValues: readonly CellInput[] = [
      cabinet.name,
      null,
      null,
      null,
      null,
      data.siteName,
      header.workOrderNumber,
      null,
      null,
      cabinet.lat,
      cabinet.lng,
      cabinet.address,
      cabinet.boxCount,
      null,
      null,
      null,
      null,
      cabinet.feeder.cores,
      decimal(cabinet.feeder.length),
      decimal(cabinet.feeder.start),
      decimal(cabinet.feeder.end),
      cabinet.feederBundle.no,
      cabinet.feederBundle.type,
      null,
      decimal(cabinet.feederBundle.length),
      decimal(cabinet.feederBundle.start),
      decimal(cabinet.feederBundle.end),
      cabinet.odf1Cassette,
      cabinet.odf1Capacity,
      cabinet.connection,
      cabinet.lgx,
      cabinet.odf2Capacity,
    ];
    this.values(sheet, ROW.cabinetValues, cabinetValues, CABINET_LAST);

    // --- the boxes
    bar(BOX_BAR, 'صف لكل بوكس – المسار كله  /  One row per box');
    sections(BOX_SECTION, BOX_SECTIONS);
    sheet.getRow(BOX_SECTION).height = 30;
    heads(BOX_HEAD, BOX_HEAD_AR);
    englishHeads(BOX_HEAD + 1, BOX_HEAD_EN, BOX_HEAD_AR);
    sheet.getRow(BOX_HEAD).height = 28;
    data.boxes.forEach((box, i) =>
      this.values(sheet, FIRST_BOX_ROW + i, boxValues(i + 1, data.cabinetName, box), LAST_COLUMN),
    );

    sheet.pageSetup = {
      ...sheet.pageSetup,
      ...a4PageSetup('landscape'),
      printTitlesRow: `${String(BOX_HEAD)}:${String(BOX_HEAD + 1)}`,
    };
  }

  /** A row of value cells (a string is written as a string, never as a formula). */
  private values(
    sheet: ExcelJS.Worksheet,
    row: number,
    values: readonly CellInput[],
    last: number,
  ): void {
    for (let col = 1; col <= last; col += 1) {
      const value = values[col - 1] ?? null;
      const cell = sheet.getCell(row, col);
      if (typeof value === 'string') cell.value = value;
      else if (value !== null) cell.value = value;
      cell.font = { size: 9 };
      cell.alignment = VALUE;
      cell.border = BORDER;
    }
  }

  private writeMissing(workbook: ExcelJS.Workbook, data: CrossConnectionSheet): void {
    const sheet = workbook.addWorksheet(MISSING_SHEET_NAME, {
      views: [{ rightToLeft: true, state: 'frozen', xSplit: 0, ySplit: 1 }],
    });
    MISSING_COLUMNS.forEach(([title, width], i) => {
      sheet.getColumn(i + 1).width = width;
      writeText(sheet, 1, i + 1, title, {
        font: BOLD,
        alignment: CENTER,
        border: BORDER,
        fill: HEAD_FILL,
      });
    });
    const rtl = { horizontal: 'right', vertical: 'middle', wrapText: true } as const;
    const ltr = { ...rtl, readingOrder: 'ltr' } as const;
    if (data.missing.length === 0) {
      writeText(sheet, 2, 1, NO_MISSING_TEXT, { alignment: rtl, border: BORDER });
      for (let col = 2; col <= MISSING_COLUMNS.length; col += 1) {
        sheet.getCell(2, col).border = BORDER;
      }
      mergeColumns(sheet, 2, 1, MISSING_COLUMNS.length);
    }
    data.missing.forEach((entry: CrossConnectionMissing, i) => {
      const row = 2 + i;
      const cells: [string, typeof rtl | typeof ltr][] = [
        [entry.boxName ?? data.cabinetName, ltr],
        [FIELD_LABELS[entry.field], rtl],
        [REASON_LABELS[entry.reason], rtl],
        [entry.comment ?? '', rtl],
        [entry.workDate ?? '', ltr],
      ];
      cells.forEach(([text, alignment], col) =>
        writeText(sheet, row, col + 1, text, { alignment, border: BORDER }),
      );
    });
    sheet.pageSetup = {
      ...sheet.pageSetup,
      ...a4PageSetup('landscape'),
      printTitlesRow: '1:1',
    };
  }
}

type CellInput = string | number | ExcelJS.CellValue | null;

/** An exact decimal as an Excel number when it keeps it, else the exact text. */
const decimal = (value: string | null): ExcelJS.CellValue => quantityValue(value);

function boxValues(index: number, cabinetName: string, box: BoxRow): CellInput[] {
  return [
    index,
    cabinetName,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    box.passiveOdfPort,
    box.odf1Cassette,
    box.odf1Port,
    box.lgxNo,
    box.lgxCapacity,
    box.lgxPort,
    box.odf2Cassette,
    box.odf2Port,
    box.odf2Connection,
    box.number ?? box.numberText,
    box.type,
    box.capacity,
    box.address,
    box.lat,
    box.lng,
    box.cable.cores,
    decimal(box.cable.length),
    decimal(box.cable.start),
    decimal(box.cable.end),
    box.bundle.no,
    box.bundle.type,
    box.tubeColour,
    decimal(box.bundle.length),
    decimal(box.bundle.start),
    decimal(box.bundle.end),
  ];
}
