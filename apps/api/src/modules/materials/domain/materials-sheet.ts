import {
  MATERIALS_SHEET_HEADERS,
  MAX_CONTRACT_MATERIALS,
  MaterialNameSchema,
  MaterialUnitSchema,
  groupTextKey,
  materialNameKey,
  type MaterialEntry,
  type MaterialsSheetProblem,
} from '@ftth/shared';
import type {
  RawCell,
  RawSheet,
  RawWorkbook,
} from '../../work-orders/domain/import/raw-workbook.js';

/** Most problems listed back to the admin (the rest is cut). */
export const MAX_SHEET_PROBLEMS = 200;

export interface SheetMaterial extends MaterialEntry {
  key: string;
}

export type ParsedMaterialsSheet =
  { ok: true; rows: SheetMaterial[] } | { ok: false; problems: MaterialsSheetProblem[] };

const NAME_HEADER = groupTextKey(MATERIALS_SHEET_HEADERS.name);
const UNIT_HEADER = groupTextKey(MATERIALS_SHEET_HEADERS.unit);

/** The cell as text; null for a blank cell; undefined for a cell that cannot be read (formula). */
function textOf(cell: RawCell | undefined): string | null | undefined {
  if (cell === null || cell === undefined) return null;
  if (cell.kind === 'unresolved') return undefined;
  const text = cell.kind === 'number' ? String(cell.value) : cell.value;
  return text.trim() === '' ? null : text;
}

interface Header {
  sheet: RawSheet;
  row: number;
  nameColumn: number;
  unitColumn: number;
}

function findHeader(workbook: RawWorkbook): Header | null {
  for (const sheet of workbook.sheets) {
    const rowNumbers = [...sheet.rows.keys()].sort((a, b) => a - b);
    for (const row of rowNumbers) {
      const cells = sheet.rows.get(row) ?? [];
      const keyOf = (cell: RawCell | undefined) => {
        const text = textOf(cell);
        return typeof text === 'string' ? groupTextKey(text) : '';
      };
      const nameColumn = cells.findIndex((cell) => keyOf(cell) === NAME_HEADER);
      const unitColumn = cells.findIndex((cell) => keyOf(cell) === UNIT_HEADER);
      if (nameColumn >= 0 && unitColumn >= 0) return { sheet, row, nameColumn, unitColumn };
    }
  }
  return null;
}

/**
 * The materials of a contract's sheet (ADR-065): the first sheet row holding both headers, then
 * every row below it; rows with both cells blank are ignored, the name's inner whitespace is
 * collapsed. All problems are listed (cut at `MAX_SHEET_PROBLEMS`); a name repeated with the same
 * unit is taken once.
 */
export function parseMaterialsSheet(workbook: RawWorkbook): ParsedMaterialsSheet {
  const header = findHeader(workbook);
  if (header === null) {
    return { ok: false, problems: [{ problem: 'header_missing', row: 0, name: null }] };
  }
  const problems: MaterialsSheetProblem[] = [];
  const rows: SheetMaterial[] = [];
  const byKey = new Map<string, SheetMaterial>();
  const rowNumbers = [...header.sheet.rows.keys()]
    .filter((row) => row > header.row)
    .sort((a, b) => a - b);
  for (const row of rowNumbers) {
    const cells = header.sheet.rows.get(row) ?? [];
    const nameText = textOf(cells[header.nameColumn]);
    const unitText = textOf(cells[header.unitColumn]);
    if (nameText === null && unitText === null) continue;
    const problem = (kind: MaterialsSheetProblem['problem'], name: string | null) =>
      problems.push({ problem: kind, row, name });
    if (nameText === undefined || unitText === undefined) {
      problem('invalid_text', typeof nameText === 'string' ? nameText : null);
      continue;
    }
    if (nameText === null) {
      problem('name_missing', null);
      continue;
    }
    const name = nameText.replace(/\s+/g, ' ').trim();
    const key = materialNameKey(name);
    if (!MaterialNameSchema.safeParse(name).success || key === '') {
      problem('invalid_text', name);
      continue;
    }
    if (unitText === null) {
      problem('unit_missing', name);
      continue;
    }
    const unit = unitText.trim();
    if (!MaterialUnitSchema.safeParse(unit).success) {
      problem('invalid_text', name);
      continue;
    }
    const earlier = byKey.get(key);
    if (earlier !== undefined) {
      if (earlier.unit !== unit) problem('duplicate', name);
      continue;
    }
    const material = { key, name, unit };
    byKey.set(key, material);
    rows.push(material);
  }
  if (rows.length > MAX_CONTRACT_MATERIALS)
    problems.unshift({ problem: 'too_many', row: 0, name: null });
  if (rows.length === 0 && problems.length === 0) {
    problems.push({ problem: 'empty', row: 0, name: null });
  }
  return problems.length > 0
    ? { ok: false, problems: problems.slice(0, MAX_SHEET_PROBLEMS) }
    : { ok: true, rows };
}
