import type ExcelJS from 'exceljs';
import {
  columnNumber,
  decimalOfNumber,
  evaluateFormula,
  type CellResolver,
  type FormulaValue,
} from '../domain/invoice-formula.js';

/**
 * TEST HELPER: our own exact evaluation of a cell over the WRITTEN cells of an invoice sheet —
 * formulas recomputed, cached results ignored — i.e. what Excel shows after its recalculation,
 * without float. Null when a formula cannot be evaluated exactly.
 */
export function evaluateCell(sheet: ExcelJS.Worksheet, address: string): string | null {
  const resolver: CellResolver = {
    cell(sheetName, column, row): FormulaValue {
      if (sheetName !== null && sheetName !== sheet.name) return { kind: 'unknown' };
      const value = sheet.getCell(row, column).value;
      if (value === null || value === undefined) return { kind: 'empty' };
      if (typeof value === 'number') {
        const decimal = decimalOfNumber(value);
        return decimal === null ? { kind: 'unknown' } : { kind: 'number', value: decimal };
      }
      if (typeof value === 'string') return { kind: 'text', value };
      if (typeof value === 'object' && 'formula' in value && typeof value.formula === 'string') {
        const result = evaluateFormula(value.formula, resolver);
        return result === null ? { kind: 'unknown' } : { kind: 'number', value: result };
      }
      return { kind: 'unknown' };
    },
  };
  const [, letters = '', row = '0'] = /^([A-Z]+)(\d+)$/.exec(address) ?? [];
  const value = resolver.cell(null, columnNumber(letters), Number(row));
  return value.kind === 'number' ? value.value : null;
}
