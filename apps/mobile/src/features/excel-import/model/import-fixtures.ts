import type { ImportPreviewRow, WorkOrderImportPreviewResponse } from '@ftth/shared';
import type { ImportApi } from '../api/import-api';

export const XLSX = {
  name: 'boq.xlsx',
  size: 4096,
  mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  uri: 'file:///boq.xlsx',
};

export function previewRow(
  rowNumber: number,
  over: Partial<ImportPreviewRow> = {},
): ImportPreviewRow {
  return {
    rowNumber,
    kind: 'item',
    raw: {
      code: `C${String(rowNumber)}`,
      description: `Line ${String(rowNumber)}`,
      unit: 'm',
      quantity: '2',
      unitPrice: '10',
      workType: null,
      amount: null,
      scope: null,
    },
    code: `C${String(rowNumber)}`,
    description: `Line ${String(rowNumber)}`,
    unit: 'm',
    quantity: '2',
    unitPrice: '10',
    workType: 'civil',
    scope: null,
    sheetAmount: null,
    amount: '20',
    issues: [],
    ...over,
  };
}

/**
 * A read sheet: row 2 a heading, rows 3–4 the same code C3 (a repeated code), row 5 with an
 * error (bad quantity). Columns A–F mapped to code, description, unit, quantity, price, type.
 */
export function previewResponse(
  over: Partial<WorkOrderImportPreviewResponse> = {},
): WorkOrderImportPreviewResponse {
  const mapping = {
    code: 0,
    description: 1,
    unit: 2,
    quantity: 3,
    unitPrice: 4,
    workType: 5,
    amount: null,
    scope: null,
  };
  return {
    file: { name: 'boq.xlsx', sizeBytes: 4096, sha256: 'b'.repeat(64) },
    sheets: [
      { name: 'BOQ', rowCount: 5 },
      { name: 'Notes', rowCount: 2 },
    ],
    sheetName: 'BOQ',
    headerRow: 1,
    columns: ['Code', 'Description', 'Unit', 'Qty', 'Price', 'Type'].map((header, index) => ({
      index,
      letter: String.fromCharCode(65 + index),
      header,
    })),
    suggestedMapping: mapping,
    mapping,
    fileIssues: [],
    rows: [
      previewRow(2, { kind: 'heading', amount: null, quantity: null, unitPrice: null }),
      previewRow(3),
      previewRow(4, { code: 'C3', raw: { ...previewRow(4).raw, code: 'C3' } }),
      previewRow(5, {
        amount: null,
        issues: [{ code: 'INVALID_NUMBER', severity: 'error', field: 'quantity' }],
      }),
    ],
    summary: {
      rowCount: 4,
      headingCount: 1,
      skippedCount: 0,
      errorRowCount: 1,
      warningRowCount: 0,
      duplicateCodes: [{ code: 'C3', rowNumbers: [3, 4] }],
      total: '40',
    },
    ...over,
  };
}

/** Every call rejects unless the test gives it. */
export function fakeImportApi(overrides: Partial<ImportApi> = {}): ImportApi {
  const reject = () => jest.fn(async () => Promise.reject(new Error('not stubbed')));
  return {
    previewContract: reject(),
    commitContract: reject(),
    previewContractor: reject(),
    commitContractor: reject(),
    ...overrides,
  };
}
