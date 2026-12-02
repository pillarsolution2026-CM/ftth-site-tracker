import ExcelJS from 'exceljs';
import {
  INVOICE_PLANNING_SECTION_TITLE,
  INVOICE_TEMPLATE_LABEL_KEYS,
  type CertificateLine,
  type InvoiceTemplateLabel,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import { prepareXlsx, unsafeFileAppError } from '../../../common/xlsx/safe-xlsx.js';
import { UnsafeFileError } from '../../../common/xlsx/safe-zip.js';
import { readZipEntries } from '../../../common/xlsx/zip-entries.js';
import { hasZipSignature } from '../../work-orders/domain/file-signatures.js';
import type {
  InvoiceFill,
  InvoiceWorkbook,
  ScannedTemplate,
} from '../application/invoice-template.ports.js';
import {
  addressOf,
  addToReference,
  columnLetters,
  decimalOfNumber,
  evaluateFormula,
  exactNumberOrNull,
  FORMULA_STEP_BUDGET,
  MAX_FORMULA_CHARS,
  rowPlan,
  shiftFormulaRows,
  withFormulaPercent,
  withHeaderValue,
  withLabelPercent,
  type CellResolver,
  type FormulaValue,
  type RowPlan,
  type RowReplacement,
} from '../domain/invoice-formula.js';
import {
  findInvoiceLabels,
  footerRateCells,
  labelEnd,
  type FooterRate,
  type LabelPlace,
  type TemplateSheetText,
} from '../domain/invoice-template.js';

type Style = Partial<ExcelJS.Style>;

interface CellSnap {
  column: number;
  value: ExcelJS.CellValue;
  style: Style;
}

interface RowSnap {
  height: number | undefined;
  hidden: boolean;
  outlineLevel: number;
  style: Style;
  cells: CellSnap[];
}

interface Box {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** Row fields exceljs keeps as plain properties (its typings omit some). */
interface RowFields {
  height?: number;
  hidden: boolean;
  outlineLevel?: number;
  style: Style;
}

/** Subtotal label of the planning section the system adds (none in the client's template). */
export const PLANNING_SUBTOTAL_LABEL = 'إجمالي أعمال التخطيط';

/** Columns of an item row, from the column of the civil-works title (م, code … line total). */
const COLUMN = { number: 0, code: 1, description: 2, unit: 3, quantity: 4, price: 5, total: 6 };

const notXlsx = () =>
  new AppError(
    'UNSUPPORTED_FILE',
    'The file is not a readable Excel workbook (.xlsx)',
    { reason: 'NOT_XLSX' },
    422,
  );

const clone = <T>(value: T): T => structuredClone(value);

/** A formula value as exceljs keeps it (its typings omit `shareType` / `ref`). */
interface FormulaCell {
  formula?: string;
  sharedFormula?: string;
  result?: ExcelJS.CellValue;
  shareType?: string;
  ref?: string;
}

function isFormula(value: ExcelJS.CellValue): value is ExcelJS.CellValue & FormulaCell {
  return (
    typeof value === 'object' &&
    value !== null &&
    !(value instanceof Date) &&
    ('formula' in value || 'sharedFormula' in value)
  );
}

/** The value when it is a formula of its own (not a shared-formula follower). */
function formulaOf(value: ExcelJS.CellValue): (FormulaCell & { formula: string }) | null {
  if (!isFormula(value) || typeof value.formula !== 'string') return null;
  return value as FormulaCell & { formula: string };
}

/** A formula value with its formula (and array range) rewritten; any other value unchanged. */
function shiftedValue(
  value: ExcelJS.CellValue,
  shift: (text: string) => string,
): ExcelJS.CellValue {
  const formula = formulaOf(value);
  if (!formula) return value;
  return {
    ...formula,
    formula: shift(formula.formula),
    ...(formula.ref ? { ref: shift(formula.ref) } : {}),
  } as ExcelJS.CellValue;
}

function textOf(value: ExcelJS.CellValue): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'richText' in value) {
    return value.richText.map((part) => part.text).join('');
  }
  return null;
}

/**
 * exceljs reads a table without `headerRowCount` (= 1, the default) as having no header row and
 * would write it so — a file Excel repairs. The flag is read back from the package itself.
 */
function repairTables(workbook: ExcelJS.Workbook, file: Buffer): void {
  let headerless: Set<string>;
  try {
    const tables = readZipEntries(file, (name) => /^xl\/tables\/[^/]+\.xml$/.test(name));
    headerless = new Set();
    for (const xml of tables.values()) {
      const head = /<table\b[^>]*>/.exec(xml.toString('utf8'))?.[0] ?? '';
      const name = /\bname="([^"]*)"/.exec(head)?.[1];
      if (name !== undefined && /\bheaderRowCount="0"/.test(head)) headerless.add(name);
    }
  } catch {
    return;
  }
  for (const sheet of workbook.worksheets) {
    const tables = (
      sheet as unknown as { tables: Record<string, { model: { headerRow: boolean } }> }
    ).tables;
    for (const [name, table] of Object.entries(tables)) {
      table.model.headerRow = !headerless.has(name);
    }
  }
}

/** A template this large is not an invoice: refused before any row is walked (ADR-069). */
const TEMPLATE_MAX_ROWS = 5_000;
const TEMPLATE_MAX_COLUMNS = 200;

function assertTemplateSize(workbook: ExcelJS.Workbook): void {
  const tooComplex = (message: string) =>
    new AppError('UNSUPPORTED_FILE', message, { reason: 'FILE_TOO_COMPLEX' }, 422);
  for (const sheet of workbook.worksheets) {
    if (sheet.rowCount > TEMPLATE_MAX_ROWS) {
      throw tooComplex('The invoice template has too many rows');
    }
    if (sheet.columnCount > TEMPLATE_MAX_COLUMNS) {
      throw tooComplex('The invoice template has too many columns');
    }
    sheet.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        const value = cell.value;
        const text =
          typeof value === 'object' && value !== null && 'formula' in value
            ? (value as { formula?: string }).formula
            : undefined;
        if (text !== undefined && text.length > MAX_FORMULA_CHARS) {
          throw tooComplex('The invoice template has a formula that is too long');
        }
      });
    });
  }
}

async function load(file: Buffer): Promise<ExcelJS.Workbook> {
  if (!hasZipSignature(file)) throw notXlsx();
  const workbook = new ExcelJS.Workbook();
  let checked: Buffer;
  try {
    checked = await prepareXlsx(file);
    await workbook.xlsx.load(checked as unknown as ArrayBuffer);
  } catch (error) {
    if (error instanceof UnsafeFileError) throw unsafeFileAppError(error);
    throw notXlsx();
  }
  if (workbook.worksheets.length === 0) throw notXlsx();
  assertTemplateSize(workbook);
  repairTables(workbook, checked);
  return workbook;
}

function sheetTexts(workbook: ExcelJS.Workbook): TemplateSheetText[] {
  return workbook.worksheets.map((sheet) => {
    const cells: TemplateSheetText['cells'][number][] = [];
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      row.eachCell({ includeEmpty: false }, (cell, column) => {
        if (cell.type === ExcelJS.ValueType.Merge) return;
        const text = textOf(cell.value);
        if (text !== null) cells.push({ row: rowNumber, column, text });
      });
    });
    return { name: sheet.name, cells };
  });
}

/** Shared formulas become plain ones: rows move, and a moved master would break its group. */
function unshareFormulas(workbook: ExcelJS.Workbook): void {
  for (const sheet of workbook.worksheets) {
    const changes: { cell: ExcelJS.Cell; value: ExcelJS.CellValue }[] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        const value = cell.value;
        if (!isFormula(value)) return;
        const shared = 'sharedFormula' in value || value.shareType === 'shared';
        if (!shared) return;
        const formula = cell.formula;
        changes.push({
          cell,
          value: (formula
            ? { formula, result: value.result }
            : (value.result ?? null)) as ExcelJS.CellValue,
        });
      });
    });
    for (const change of changes) change.cell.value = change.value as ExcelJS.CellValue;
  }
}

function snapshotRow(sheet: ExcelJS.Worksheet, rowNumber: number): RowSnap {
  const row = sheet.findRow(rowNumber);
  if (!row) return { height: undefined, hidden: false, outlineLevel: 0, style: {}, cells: [] };
  const fields = row as unknown as RowFields;
  const cells: CellSnap[] = [];
  for (let column = 1; column <= row.cellCount; column += 1) {
    const cell = row.findCell(column);
    if (!cell) continue;
    const slave = cell.type === ExcelJS.ValueType.Merge;
    cells.push({
      column,
      value: slave ? null : clone(cell.value),
      style: clone(cell.style),
    });
  }
  return {
    height: fields.height,
    hidden: fields.hidden,
    outlineLevel: fields.outlineLevel ?? 0,
    style: clone(fields.style),
    cells,
  };
}

function clearRow(row: ExcelJS.Row): void {
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.value = null;
    cell.style = {};
  });
  const fields = row as unknown as RowFields;
  delete fields.height;
  fields.hidden = false;
  fields.outlineLevel = 0;
  fields.style = {};
}

function writeRow(row: ExcelJS.Row, snap: RowSnap): void {
  const fields = row as unknown as RowFields;
  if (snap.height === undefined) delete fields.height;
  else fields.height = snap.height;
  fields.hidden = snap.hidden;
  fields.outlineLevel = snap.outlineLevel;
  fields.style = clone(snap.style);
  for (const cell of snap.cells) {
    const target = row.getCell(cell.column);
    target.value = cell.value;
    target.style = clone(cell.style);
  }
}

function parseBox(range: string): Box | null {
  const match = /^\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(range);
  if (!match) return null;
  const toNumber = (letters: string) =>
    [...letters].reduce((n, char) => n * 26 + char.charCodeAt(0) - 64, 0);
  const left = toNumber(match[1] ?? '');
  const top = Number(match[2]);
  return {
    top,
    left,
    bottom: match[4] ? Number(match[4]) : top,
    right: match[3] ? toNumber(match[3]) : left,
  };
}

const intersects = (a: Box, b: Box): boolean =>
  a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;

/** The last row strictly between two rows that holds a formula (a section's subtotal). */
function lastFormulaRow(sheet: ExcelJS.Worksheet, after: number, before: number): number | null {
  for (let rowNumber = before - 1; rowNumber > after; rowNumber -= 1) {
    const row = sheet.findRow(rowNumber);
    let found = false;
    row?.eachCell({ includeEmpty: false }, (cell) => {
      if (cell.type !== ExcelJS.ValueType.Merge && isFormula(cell.value)) found = true;
    });
    if (found) return rowNumber;
  }
  return null;
}

interface Section {
  title: number;
  /** Template item rows between the title and the subtotal. */
  itemsFirst: number;
  itemsCount: number;
  subtotal: number | null;
}

function sectionBetween(sheet: ExcelJS.Worksheet, title: number, next: number): Section {
  const subtotal = lastFormulaRow(sheet, title, next) ?? (next - 1 > title ? next - 1 : null);
  return {
    title,
    itemsFirst: title + 1,
    itemsCount: (subtotal ?? next) - title - 1,
    subtotal,
  };
}

function required(
  places: Partial<Record<InvoiceTemplateLabel, LabelPlace>>,
  label: InvoiceTemplateLabel,
) {
  const place = places[label];
  if (!place) throw new Error(`invoice template label ${label} missing`);
  return place;
}

/** Fills the client's own template (ADR-063 part 5-A) — see `fill`. */
export class ExcelJsInvoiceWorkbook implements InvoiceWorkbook {
  async scan(file: Buffer): Promise<ScannedTemplate> {
    const workbook = await load(file);
    const { places, missing } = findInvoiceLabels(sheetTexts(workbook));
    return {
      found: INVOICE_TEMPLATE_LABEL_KEYS.flatMap((label) => {
        const place = places[label];
        return place ? [{ label, sheet: place.sheet, cell: place.cell }] : [];
      }),
      missing,
    };
  }

  /**
   * Writes the frozen certificate version into the template: the header values after their
   * labels; civil, installation (and, when present, planning) lines in rows inserted under their
   * titles, styled like the template's first item row; the client's subtotal / total / علاوة /
   * VAT formulas kept, their ranges following the rows, the rate inside the علاوة and VAT formulas
   * (and shown in their labels) set to the version's frozen علاوة % (0 when none) and VAT %, so the
   * file's grand total is the frozen one. Cached results come from the frozen totals; Excel
   * recalculates on open.
   */
  async fill(
    template: Buffer,
    invoice: InvoiceFill,
  ): Promise<{ file: Buffer; textCells: string[] }> {
    const workbook = await load(template);
    unshareFormulas(workbook);
    const texts = sheetTexts(workbook);
    const { places } = findInvoiceLabels(texts);
    const civilTitle = required(places, 'civilSection');
    const installationTitle = required(places, 'installationSection');
    const totalLabel = required(places, 'total');
    const sheet = workbook.getWorksheet(civilTitle.sheet);
    if (!sheet) throw new Error('invoice sheet missing');

    const civil = sectionBetween(sheet, civilTitle.row, installationTitle.row);
    const installation = sectionBetween(sheet, installationTitle.row, totalLabel.row);
    const byType = (workType: CertificateLine['workType']) =>
      invoice.lines.filter((line) => line.workType === workType);
    const civilLines = byType('civil');
    const installationLines = byType('installation');
    const planningLines = byType('planning');
    const installationEnd =
      installation.subtotal ?? installation.itemsFirst + installation.itemsCount - 1;

    const replacements: RowReplacement[] = [
      {
        oldFirst: civil.itemsFirst,
        oldCount: civil.itemsCount,
        newCount: Math.max(civilLines.length, 1),
      },
      {
        oldFirst: installation.itemsFirst,
        oldCount: installation.itemsCount,
        newCount: Math.max(installationLines.length, 1),
      },
    ];
    if (planningLines.length > 0) {
      replacements.push({
        oldFirst: installationEnd + 1,
        oldCount: 0,
        newCount: planningLines.length + 2,
      });
    }
    const plan = rowPlan(replacements);
    const oldLast = sheet.rowCount;
    const newLast = plan.newLastRow(oldLast);

    const snaps = new Map<number, RowSnap>();
    for (let rowNumber = 1; rowNumber <= oldLast; rowNumber += 1) {
      snaps.set(rowNumber, snapshotRow(sheet, rowNumber));
    }
    const merges = sheet.model.merges.flatMap((range) => {
      const box = parseBox(range);
      return box ? [{ range, box }] : [];
    });
    const rowMerges = (rowNumber: number): Box[] =>
      merges
        .filter(({ box }) => box.top === rowNumber && box.bottom === rowNumber)
        .map(({ box }) => box);

    const base = civilTitle.column;
    const at = (offset: number) => base + offset;
    const totalColumn = at(COLUMN.total);
    const totalLetters = columnLetters(totalColumn);
    const exact = new Map<string, string>();
    const textCells: string[] = [];

    const civilStyleRow = civil.itemsCount > 0 ? civil.itemsFirst : null;
    const installationStyleRow =
      installation.itemsCount > 0 ? installation.itemsFirst : civilStyleRow;
    const styleOf = (rowNumber: number | null): RowSnap =>
      (rowNumber === null ? undefined : snaps.get(rowNumber)) ?? {
        height: undefined,
        hidden: false,
        outlineLevel: 0,
        style: {},
        cells: [],
      };

    const newRows = new Map<number, RowSnap>();
    const newMerges: Box[] = [];

    // Kept rows, their formulas following the plan.
    for (const [old, snap] of snaps) {
      const kept = plan.keptRow(old);
      if (kept === null) continue;
      newRows.set(kept, {
        ...snap,
        cells: snap.cells.map((cell) => ({
          ...cell,
          value: shiftedValue(cell.value, (text) =>
            shiftFormulaRows(text, plan, sheet.name, sheet.name),
          ),
        })),
      });
    }
    for (const { box } of merges) {
      if (plan.keptRow(box.top) === null && plan.keptRow(box.bottom) === null) continue;
      newMerges.push({ ...box, top: plan.start(box.top), bottom: plan.end(box.bottom) });
    }

    const putItems = (
      lines: readonly CertificateLine[],
      firstRow: number,
      count: number,
      styleRow: number | null,
    ): void => {
      const style = styleOf(styleRow);
      const merged = styleRow === null ? [] : rowMerges(styleRow);
      for (let index = 0; index < count; index += 1) {
        const rowNumber = firstRow + index;
        const cells = new Map<number, CellSnap>(
          style.cells.map((cell) => [
            cell.column,
            { ...cell, value: null, style: clone(cell.style) },
          ]),
        );
        const put = (offset: number, value: ExcelJS.CellValue) => {
          const column = at(offset);
          const cell = cells.get(column) ?? { column, value: null, style: {} };
          cells.set(column, { ...cell, value });
        };
        const line = lines[index];
        if (line) {
          const exactOrText = (offset: number, decimal: string) => {
            const address = addressOf(at(offset), rowNumber);
            exact.set(address, decimal);
            const number = exactNumberOrNull(decimal);
            if (number === null) textCells.push(`${sheet.name}!${address}`);
            put(offset, number ?? decimal);
          };
          put(COLUMN.number, index + 1);
          put(COLUMN.code, line.code);
          put(COLUMN.description, line.description);
          put(COLUMN.unit, line.unit);
          exactOrText(COLUMN.quantity, line.quantity);
          exactOrText(COLUMN.price, line.unitPrice);
          const total = addressOf(totalColumn, rowNumber);
          exact.set(total, line.lineTotal);
          put(COLUMN.total, {
            formula: `${addressOf(at(COLUMN.quantity), rowNumber)}*${addressOf(at(COLUMN.price), rowNumber)}`,
            result: Number(line.lineTotal),
          });
        }
        newRows.set(rowNumber, {
          ...style,
          style: clone(style.style),
          cells: [...cells.values()].sort((a, b) => a.column - b.column),
        });
        for (const box of merged) newMerges.push({ ...box, top: rowNumber, bottom: rowNumber });
      }
    };
    putItems(civilLines, plan.newFirst(0), Math.max(civilLines.length, 1), civilStyleRow);
    putItems(
      installationLines,
      plan.newFirst(1),
      Math.max(installationLines.length, 1),
      installationStyleRow,
    );

    const sectionTotal = (workType: CertificateLine['workType']) =>
      invoice.totals.sections.find((section) => section.workType === workType)?.total ?? '0';
    const seedSubtotal = (oldRow: number | null, workType: CertificateLine['workType']) => {
      const row = oldRow === null ? null : plan.keptRow(oldRow);
      if (row !== null) exact.set(addressOf(totalColumn, row), sectionTotal(workType));
      return row;
    };
    seedSubtotal(civil.subtotal, 'civil');
    const installationSubtotal = seedSubtotal(installation.subtotal, 'installation');

    // Planning: title, items and subtotal, styled like the installation section.
    let planningSubtotal: number | null = null;
    if (planningLines.length > 0) {
      const titleRow = plan.newFirst(2);
      const itemsFirst = titleRow + 1;
      planningSubtotal = itemsFirst + planningLines.length;
      const titleStyle = styleOf(installation.title);
      newRows.set(titleRow, {
        ...titleStyle,
        style: clone(titleStyle.style),
        cells: titleStyle.cells.map((cell) => ({
          ...cell,
          value: cell.column === installationTitle.column ? INVOICE_PLANNING_SECTION_TITLE : null,
          style: clone(cell.style),
        })),
      });
      for (const box of rowMerges(installation.title)) {
        newMerges.push({ ...box, top: titleRow, bottom: titleRow });
      }
      putItems(planningLines, itemsFirst, planningLines.length, installationStyleRow);
      const subtotalStyle = styleOf(installation.subtotal);
      const labelColumn =
        subtotalStyle.cells.find((cell) => textOf(cell.value) !== null)?.column ?? base;
      const cells = new Map<number, CellSnap>(
        subtotalStyle.cells.map((cell) => [
          cell.column,
          { ...cell, value: null, style: clone(cell.style) },
        ]),
      );
      const setCell = (column: number, value: ExcelJS.CellValue) =>
        cells.set(column, { ...(cells.get(column) ?? { column, style: {} }), column, value });
      setCell(labelColumn, PLANNING_SUBTOTAL_LABEL);
      setCell(totalColumn, {
        formula: `SUM(${totalLetters}${itemsFirst}:${totalLetters}${planningSubtotal - 1})`,
        result: Number(sectionTotal('planning')),
      });
      exact.set(addressOf(totalColumn, planningSubtotal), sectionTotal('planning'));
      newRows.set(planningSubtotal, {
        ...subtotalStyle,
        style: clone(subtotalStyle.style),
        cells: [...cells.values()].sort((a, b) => a.column - b.column),
      });
      if (installation.subtotal !== null) {
        for (const box of rowMerges(installation.subtotal)) {
          newMerges.push({ ...box, top: planningSubtotal, bottom: planningSubtotal });
        }
      }
    }

    // The works total: the planning subtotal joins it; its cached result is the frozen one.
    const totalRow = plan.keptRow(totalLabel.row);
    if (totalRow !== null) {
      const totalCell = newRows.get(totalRow)?.cells.find((cell) => cell.column === totalColumn);
      const totalFormula = totalCell ? formulaOf(totalCell.value) : null;
      if (totalCell && totalFormula) {
        exact.set(addressOf(totalColumn, totalRow), invoice.totals.worksTotal);
        if (planningSubtotal !== null) {
          totalCell.value = {
            ...totalFormula,
            formula:
              installationSubtotal === null
                ? `(${totalFormula.formula})+${totalLetters}${planningSubtotal}`
                : addToReference(
                    totalFormula.formula,
                    totalColumn,
                    installationSubtotal,
                    `${totalLetters}${planningSubtotal}`,
                  ),
          } as ExcelJS.CellValue;
        }
      }
    }

    // The علاوة and VAT rows after the works total: the version's rates in the client's formulas.
    const invoiceText = texts.find((text) => text.name === sheet.name) ?? { name: '', cells: [] };
    const rateCells = footerRateCells(invoiceText, totalLabel.row);
    const rates: [FooterRate, string | null, string | null][] = [
      ['allowance', invoice.allowancePercent, invoice.totals.allowance],
      ['vat', invoice.vatPercent, invoice.totals.vat],
    ];
    for (const [rate, percent, amount] of rates) {
      const written = writeRate(newRows, plan, rateCells[rate], totalColumn, percent ?? '0');
      if (written) {
        exact.set(written, amount ?? '0');
        continue;
      }
      // No allowance row and no allowance: nothing to write. Anything else cannot match.
      if (rate === 'allowance' && percent === null && rateCells.allowance.length === 0) continue;
      throw new AppError('CONFLICT', 'The invoice template lacks labels', {
        reason: 'TEMPLATE_LABELS_MISSING',
        missing: [rate],
      });
    }

    // Rewrite the sheet: merges off, every row cleared, the planned rows written, merges back.
    for (const { range } of merges) sheet.unMergeCells(range);
    for (let rowNumber = 1; rowNumber <= Math.max(oldLast, newLast); rowNumber += 1) {
      clearRow(sheet.getRow(rowNumber));
    }
    for (const [rowNumber, snap] of [...newRows].sort((a, b) => a[0] - b[0])) {
      writeRow(sheet.getRow(rowNumber), snap);
    }
    const placed: Box[] = [];
    for (const box of newMerges) {
      if (box.top === box.bottom && box.left === box.right) continue;
      if (box.top > box.bottom || placed.some((other) => intersects(other, box))) continue;
      sheet.mergeCellsWithoutStyle(box.top, box.left, box.bottom, box.right);
      placed.push(box);
    }

    shiftSheetParts(workbook, sheet, plan);
    writeHeader(workbook, sheet, plan, places, invoice);
    cacheResults(workbook, sheet, exact);
    workbook.calcProperties.fullCalcOnLoad = true;
    return { file: Buffer.from(await workbook.xlsx.writeBuffer()), textCells };
  }
}

/**
 * Sets the rate of the first candidate row whose formula holds one (`withFormulaPercent`) and the
 * rate its label shows; returns the address of that formula cell, or null when no row has one.
 */
function writeRate(
  rows: ReadonlyMap<number, RowSnap>,
  plan: RowPlan,
  candidates: readonly { row: number; column: number }[],
  totalColumn: number,
  percent: string,
): string | null {
  for (const candidate of candidates) {
    const rowNumber = plan.keptRow(candidate.row);
    const row = rowNumber === null ? undefined : rows.get(rowNumber);
    if (rowNumber === null || !row) continue;
    const formulaCells = row.cells.filter((cell) => formulaOf(cell.value) !== null);
    const target =
      formulaCells.find((cell) => cell.column === totalColumn) ??
      formulaCells.find((cell) => cell.column > candidate.column) ??
      formulaCells[0];
    const formula = target ? formulaOf(target.value) : null;
    const rewritten = formula ? withFormulaPercent(formula.formula, percent) : null;
    if (!target || !formula || rewritten === null) continue;
    target.value = { ...formula, formula: rewritten } as ExcelJS.CellValue;
    const label = row.cells.find((cell) => cell.column === candidate.column);
    const text = label ? textOf(label.value) : null;
    if (label && text !== null) {
      const relabelled = withLabelPercent(text, percent);
      const current = label.value;
      if (relabelled !== text) {
        label.value =
          typeof current === 'object' && current !== null && 'richText' in current
            ? {
                richText: [
                  {
                    ...(current.richText[0]?.font ? { font: current.richText[0].font } : {}),
                    text: relabelled,
                  },
                ],
              }
            : relabelled;
      }
    }
    return addressOf(target.column, rowNumber);
  }
  return null;
}

/** Everything else that points at the invoice sheet's rows follows the plan. */
function shiftSheetParts(
  workbook: ExcelJS.Workbook,
  sheet: ExcelJS.Worksheet,
  plan: RowPlan,
): void {
  const shift = (text: string, ownSheet: string) =>
    shiftFormulaRows(text, plan, sheet.name, ownSheet);
  for (const other of workbook.worksheets) {
    if (other === sheet) continue;
    other.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        const value = formulaOf(cell.value);
        if (cell.type === ExcelJS.ValueType.Merge || !value) return;
        const formula = shift(value.formula, other.name);
        if (formula !== value.formula) cell.value = { ...value, formula } as ExcelJS.CellValue;
      });
    });
  }
  // Defined names: the hidden filter names are dropped (Excel rebuilds them from the sheets'
  // filters; exceljs loses their sheet scope, which would make duplicates), the rest follow.
  const names = workbook.definedNames.model as unknown as {
    name: string;
    ranges: string[];
    localSheetId?: number;
  }[];
  const seen = new Set<string>();
  workbook.definedNames.model = names
    .filter((entry) => entry.name !== '_xlnm._FilterDatabase')
    .filter((entry) => {
      const key = `${entry.name}\u0000${entry.localSheetId ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((entry) => ({ ...entry, ranges: entry.ranges.map((range) => shift(range, '')) })) as never;

  if (sheet.pageSetup.printArea) {
    sheet.pageSetup.printArea = sheet.pageSetup.printArea
      .split('&&')
      .map((range) => shift(range, sheet.name))
      .join('&&');
  }
  for (const image of sheet.getImages()) {
    for (const anchor of [image.range.tl, image.range.br]) {
      if (anchor) anchor.nativeRow = plan.point(anchor.nativeRow + 1) - 1;
    }
  }
  const formatted = sheet as unknown as {
    conditionalFormattings?: { ref: string; rules: { formulae?: string[] }[] }[];
  };
  for (const format of formatted.conditionalFormattings ?? []) {
    format.ref = format.ref
      .split(' ')
      .map((range) => shift(range, sheet.name))
      .join(' ');
    for (const rule of format.rules) {
      if (rule.formulae) rule.formulae = rule.formulae.map((f) => shift(f, sheet.name));
    }
  }
  const validations = (sheet as unknown as { dataValidations: unknown }).dataValidations as {
    model: Record<string, { formulae?: unknown[] }>;
  };
  const moved: Record<string, { formulae?: unknown[] }> = {};
  for (const [key, rule] of Object.entries(validations.model)) {
    const prefix = key.startsWith('range:') ? 'range:' : '';
    const range = key.slice(prefix.length);
    const formulae = rule.formulae?.map((f) => (typeof f === 'string' ? shift(f, sheet.name) : f));
    moved[`${prefix}${shift(range, sheet.name)}`] = formulae ? { ...rule, formulae } : rule;
  }
  validations.model = moved;
}

function writeHeader(
  workbook: ExcelJS.Workbook,
  invoiceSheet: ExcelJS.Worksheet,
  plan: RowPlan,
  places: Partial<Record<InvoiceTemplateLabel, LabelPlace>>,
  invoice: InvoiceFill,
): void {
  const values: [InvoiceTemplateLabel, string][] = [
    ['invoiceNumber', invoice.invoiceNumber],
    ['workOrder', invoice.workOrderNumber],
    ['site', invoice.site],
    ['date', invoice.issueDate],
    ['central', invoice.central],
  ];
  for (const [label, value] of values) {
    const place = places[label];
    if (!place) continue;
    const sheet = workbook.getWorksheet(place.sheet);
    if (!sheet) continue;
    const rowNumber = sheet === invoiceSheet ? plan.point(place.row) : place.row;
    const cell = sheet.getCell(rowNumber, place.column);
    const current = cell.value;
    const text = textOf(current) ?? place.text;
    const written = withHeaderValue(text, labelEnd(text, label), value);
    // Rich text keeps the font of its first run; the cell's own style is never touched.
    cell.value =
      typeof current === 'object' && current !== null && 'richText' in current
        ? {
            richText: [
              {
                ...(current.richText[0]?.font ? { font: current.richText[0].font } : {}),
                text: written,
              },
            ],
          }
        : written;
  }
}

/**
 * Cached results of the invoice sheet's formulas: the written lines and the frozen subtotals /
 * works total as seeds; every other formula of the client (علاوة, VAT, grand total…) evaluated
 * exactly from them. A formula that cannot be evaluated keeps no cached result (Excel recalculates).
 */
function cacheResults(
  workbook: ExcelJS.Workbook,
  sheet: ExcelJS.Worksheet,
  exact: ReadonlyMap<string, string>,
): void {
  const memo = new Map<string, FormulaValue>();
  const budget = { steps: FORMULA_STEP_BUDGET * 3 }; // one budget for the whole sheet (ADR-069)
  const visiting = new Set<string>();
  const UNKNOWN: FormulaValue = { kind: 'unknown' };
  const valueOf = (value: ExcelJS.CellValue): FormulaValue => {
    if (value === null || value === undefined) return { kind: 'empty' };
    if (typeof value === 'number') {
      const decimal = decimalOfNumber(value);
      return decimal === null ? UNKNOWN : { kind: 'number', value: decimal };
    }
    const text = textOf(value);
    if (text !== null) return { kind: 'text', value: text };
    if (typeof value === 'object' && 'error' in value) return { kind: 'error' };
    return UNKNOWN;
  };
  const resolver: CellResolver = {
    cell(sheetName, column, row) {
      if (sheetName !== null && sheetName !== sheet.name) {
        const other = workbook.getWorksheet(sheetName);
        const cell = other?.findCell(row, column);
        if (!cell) return other ? { kind: 'empty' } : UNKNOWN;
        const value = cell.value;
        return isFormula(value) ? valueOf(value.result ?? null) : valueOf(value);
      }
      const address = addressOf(column, row);
      const seeded = exact.get(address);
      if (seeded !== undefined) return { kind: 'number', value: seeded };
      const known = memo.get(address);
      if (known) return known;
      const cell = sheet.findCell(row, column);
      if (!cell || cell.type === ExcelJS.ValueType.Merge) return { kind: 'empty' };
      const value = formulaOf(cell.value);
      if (!value) return valueOf(cell.value);
      if (visiting.has(address)) return UNKNOWN;
      visiting.add(address);
      const result = evaluateFormula(value.formula, resolver, budget);
      visiting.delete(address);
      const evaluated: FormulaValue = result === null ? UNKNOWN : { kind: 'number', value: result };
      memo.set(address, evaluated);
      return evaluated;
    },
  };
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    row.eachCell({ includeEmpty: false }, (cell, column) => {
      const value = formulaOf(cell.value);
      if (cell.type === ExcelJS.ValueType.Merge || !value) return;
      const evaluated = resolver.cell(null, column, rowNumber);
      const formula = { ...value };
      delete formula.result;
      cell.value = (
        evaluated.kind === 'number' ? { ...formula, result: Number(evaluated.value) } : formula
      ) as ExcelJS.CellValue;
    });
  });
}
