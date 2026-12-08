import {
  ConfirmedColumnMappingSchema,
  IMPORT_FIELDS,
  REQUIRED_IMPORT_FIELDS,
  WORK_ORDER_REQUIRED_IMPORT_FIELDS,
  ContractorConfirmedColumnMappingSchema,
  WorkOrderConfirmedColumnMappingSchema,
  type ColumnMapping,
  type ContractImportCommitPayload,
  type ContractorImportCommitPayload,
  type ContractorImportTarget,
  type ImportField,
  type ImportPreviewRow,
  type WorkOrderHeaderInput,
  type WorkOrderImportCommitPayload,
  type WorkOrderImportPreviewOptions,
  type WorkOrderImportPreviewResponse,
} from '@ftth/shared';
import { sumDecimals } from './decimals';
import { cleanWholeNumberInput } from '../../../shared/model/typed-input';

/**
 * Import wizard state machine (pure), the web's rules for the imports the phone does: a contract
 * BOQ and a subcontractor's sheet (ADR-074 part 5-D2), and a new work order (ADR-075; its header
 * is typed above the wizard). The server re-parses the file on commit, so the client only records
 * decisions: which rows to leave out, which duplicate codes to keep as separate lines.
 */

export type DuplicateDecision = 'exclude' | 'keep';

export interface WizardState {
  /** Preview of the file with the *applied* sheet/header row/mapping. */
  preview: WorkOrderImportPreviewResponse | null;
  /** Editable draft; differs from the preview until the user re-reads the file. */
  draft: { sheetName: string; headerRow: number | null; mapping: ColumnMapping } | null;
  /** Rows the user unchecked by hand. */
  excludedRows: number[];
  /** "Exclude rows with errors". */
  excludeErrorRows: boolean;
  decisions: Record<string, DuplicateDecision>;
}

export const INITIAL_WIZARD_STATE: WizardState = {
  preview: null,
  draft: null,
  excludedRows: [],
  excludeErrorRows: false,
  decisions: {},
};

export type WizardAction =
  | { type: 'previewLoaded'; preview: WorkOrderImportPreviewResponse }
  | { type: 'setSheet'; sheetName: string }
  | { type: 'setHeaderRow'; headerRow: number | null }
  | { type: 'setMapping'; field: ImportField; column: number | null }
  | { type: 'toggleRow'; rowNumber: number }
  | { type: 'setExcludeErrorRows'; value: boolean }
  | { type: 'decide'; code: string; decision: DuplicateDecision | null }
  | { type: 'reset' };

export function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case 'previewLoaded':
      // A new read changes the rows, so earlier row decisions no longer apply.
      return {
        ...state,
        preview: action.preview,
        draft: {
          sheetName: action.preview.sheetName,
          headerRow: action.preview.headerRow,
          mapping: action.preview.mapping,
        },
        excludedRows: [],
        excludeErrorRows: false,
        decisions: {},
      };
    case 'setSheet':
      // Another sheet has its own header row and columns: fall back to auto-detection.
      return state.draft
        ? {
            ...state,
            draft: {
              sheetName: action.sheetName,
              headerRow: null,
              mapping: state.draft.mapping,
            },
          }
        : state;
    case 'setHeaderRow':
      return state.draft
        ? { ...state, draft: { ...state.draft, headerRow: action.headerRow } }
        : state;
    case 'setMapping':
      return state.draft
        ? {
            ...state,
            draft: {
              ...state.draft,
              mapping: { ...state.draft.mapping, [action.field]: action.column },
            },
          }
        : state;
    case 'toggleRow':
      return {
        ...state,
        excludedRows: state.excludedRows.includes(action.rowNumber)
          ? state.excludedRows.filter((row) => row !== action.rowNumber)
          : [...state.excludedRows, action.rowNumber],
      };
    case 'setExcludeErrorRows':
      return { ...state, excludeErrorRows: action.value };
    case 'decide': {
      const decisions = Object.fromEntries(
        Object.entries(state.decisions).filter(([code]) => code !== action.code),
      ) as Record<string, DuplicateDecision>;
      if (action.decision) decisions[action.code] = action.decision;
      return { ...state, decisions };
    }
    case 'reset':
      return INITIAL_WIZARD_STATE;
  }
}

// ---------- derived values ----------

export const hasErrors = (row: ImportPreviewRow): boolean =>
  row.issues.some((issue) => issue.severity === 'error');
export const isHeadingRow = (row: ImportPreviewRow): boolean => row.kind === 'heading';
export const hasWarnings = (row: ImportPreviewRow): boolean =>
  row.issues.some((issue) => issue.severity === 'warning');

export interface Selection {
  excluded: ReadonlySet<number>;
  included: ImportPreviewRow[];
  counts: {
    total: number;
    included: number;
    /** Section-heading rows of the sheet (contract BOQ; skipped by the work-order import). */
    headingRows: number;
    /** Rows the import leaves out by itself (kind skipped: empty quantity, no code, contract heading). */
    skippedRows: number;
    errorRows: number;
    warningRows: number;
  };
  /** Σ amount of included rows without errors (exact decimal string). */
  total: string;
  /** Included rows that still have errors: they block the commit. */
  blockingErrorRows: number[];
  /** Duplicate codes with two or more included rows and no "keep" decision. */
  unresolvedDuplicates: string[];
}

export function deriveSelection(state: WizardState): Selection {
  const rows = state.preview?.rows ?? [];
  const excluded = new Set<number>(state.excludedRows);
  if (state.excludeErrorRows) {
    for (const row of rows) if (hasErrors(row)) excluded.add(row.rowNumber);
  }
  for (const duplicate of state.preview?.summary.duplicateCodes ?? []) {
    if (state.decisions[duplicate.code] === 'exclude') {
      for (const rowNumber of duplicate.rowNumbers) excluded.add(rowNumber);
    }
  }
  const included = rows.filter((row) => !excluded.has(row.rowNumber));
  const includedNumbers = new Set(included.map((row) => row.rowNumber));
  const unresolvedDuplicates = (state.preview?.summary.duplicateCodes ?? [])
    .filter(
      (duplicate) =>
        duplicate.rowNumbers.filter((n) => includedNumbers.has(n)).length >= 2 &&
        state.decisions[duplicate.code] !== 'keep',
    )
    .map((duplicate) => duplicate.code);

  return {
    excluded,
    included,
    counts: {
      total: rows.length,
      included: included.length,
      headingRows: state.preview?.summary.headingCount ?? rows.filter(isHeadingRow).length,
      skippedRows: state.preview?.summary.skippedCount ?? 0,
      errorRows: rows.filter(hasErrors).length,
      warningRows: rows.filter(hasWarnings).length,
    },
    total: sumDecimals(
      included.flatMap((row) => (!hasErrors(row) && row.amount !== null ? [row.amount] : [])),
    ),
    blockingErrorRows: included.filter(hasErrors).map((row) => row.rowNumber),
    unresolvedDuplicates,
  };
}

export function isDraftApplied(state: WizardState): boolean {
  const { preview, draft } = state;
  if (!preview || !draft) return true;
  return (
    draft.sheetName === preview.sheetName &&
    draft.headerRow === preview.headerRow &&
    IMPORT_FIELDS.every((field) => draft.mapping[field] === preview.mapping[field])
  );
}

/** Columns of a contractor sheet (ADR-036): no work type, no amount; the scope is optional. */
export const CONTRACTOR_IMPORT_FIELDS: readonly ImportField[] = [
  'code',
  'description',
  'unit',
  'scope',
  'quantity',
  'unitPrice',
];
export const CONTRACTOR_REQUIRED_FIELDS: readonly ImportField[] = [
  'code',
  'description',
  'unit',
  'quantity',
  'unitPrice',
];
/** Work-order and contract sheets: every field except the contractor-only scope. */
export const STANDARD_IMPORT_FIELDS: readonly ImportField[] = IMPORT_FIELDS.filter(
  (field) => field !== 'scope',
);

export function mappingProblems(
  mapping: ColumnMapping,
  required: readonly ImportField[] = REQUIRED_IMPORT_FIELDS,
): {
  unmapped: ImportField[];
  duplicated: number[];
} {
  const unmapped = required.filter((field) => mapping[field] === null);
  const used = IMPORT_FIELDS.flatMap((field) => (mapping[field] === null ? [] : [mapping[field]]));
  const duplicated = [...new Set(used.filter((value, index) => used.indexOf(value) !== index))];
  return { unmapped, duplicated: duplicated.filter((v): v is number => v !== null) };
}

/** Options for re-reading the file with the user's draft. */
export function previewOptionsFromDraft(
  state: WizardState,
  contractor = false,
): WorkOrderImportPreviewOptions {
  const { draft } = state;
  if (!draft) return {};
  return {
    sheetName: draft.sheetName,
    ...(draft.headerRow !== null ? { headerRow: draft.headerRow } : {}),
    // A contractor sheet has no work type or amount column.
    mapping: contractor ? { ...draft.mapping, workType: null, amount: null } : draft.mapping,
  };
}

export type CommitBlocker =
  | 'draftNotApplied'
  | 'fileIssues'
  | 'noHeaderRow'
  | 'mappingIncomplete'
  | 'headerInvalid'
  | 'noRows'
  | 'errorRows'
  | 'unresolvedDuplicates';

export type ImportTarget = 'contract' | 'contractor' | 'workOrder';

export interface CommitOptions {
  /**
   * `contract` also stores heading rows; `contractor` counts item rows only; `workOrder` needs
   * only the code and quantity columns (ADR-044) and skips headings.
   */
  target: ImportTarget;
  /** `workOrder`: false while the header typed above the wizard is not valid. */
  headerValid?: boolean;
}

/** The columns that must be mapped for each import. */
export const requiredFieldsFor = (target: ImportTarget): readonly ImportField[] =>
  target === 'contractor'
    ? CONTRACTOR_REQUIRED_FIELDS
    : target === 'workOrder'
      ? WORK_ORDER_REQUIRED_IMPORT_FIELDS
      : REQUIRED_IMPORT_FIELDS;

export function commitBlockers(state: WizardState, options: CommitOptions): CommitBlocker[] {
  const contractor = options.target === 'contractor';
  const { preview } = state;
  if (!preview) return ['noRows'];
  const blockers: CommitBlocker[] = [];
  const selection = deriveSelection(state);
  if (!isDraftApplied(state)) blockers.push('draftNotApplied');
  if (preview.fileIssues.length > 0) blockers.push('fileIssues');
  if (preview.headerRow === null) blockers.push('noHeaderRow');
  const problems = mappingProblems(preview.mapping, requiredFieldsFor(options.target));
  if (problems.unmapped.length > 0 || problems.duplicated.length > 0) {
    blockers.push('mappingIncomplete');
  }
  if (options.target === 'workOrder' && options.headerValid === false) {
    blockers.push('headerInvalid');
  }
  const counting = contractor
    ? selection.included.filter((row) => row.kind === 'item')
    : options.target === 'workOrder'
      ? selection.included.filter((row) => !isHeadingRow(row) && row.kind !== 'skipped')
      : selection.included;
  if (counting.length === 0) blockers.push('noRows');
  if (selection.blockingErrorRows.length > 0) blockers.push('errorRows');
  if (options.target === 'contract' && selection.unresolvedDuplicates.length > 0) {
    blockers.push('unresolvedDuplicates');
  }
  return blockers;
}

/** Commit payload of the contract BOQ import (no work-order header; replaces every line). */
export function buildContractCommitPayload(
  state: WizardState,
  expectedVersion: number,
): ContractImportCommitPayload | null {
  const { preview } = state;
  if (!preview || preview.headerRow === null) return null;
  if (commitBlockers(state, { target: 'contract' }).length > 0) return null;
  const mapping = ConfirmedColumnMappingSchema.safeParse(preview.mapping);
  if (!mapping.success) return null;
  const selection = deriveSelection(state);
  return {
    fileSha256: preview.file.sha256,
    sheetName: preview.sheetName,
    headerRow: preview.headerRow,
    mapping: mapping.data,
    excludedRowNumbers: [...selection.excluded].sort((a, b) => a - b),
    acceptedDuplicateCodes: Object.entries(state.decisions)
      .filter(([, decision]) => decision === 'keep')
      .map(([code]) => code),
    expectedVersion,
  };
}

/**
 * Commit payload of a new work order from Excel (ADR-044, ADR-075): only the code and quantity
 * columns are confirmed; the header comes from the form above the wizard.
 */
export function buildWorkOrderCommitPayload(
  state: WizardState,
  header: WorkOrderHeaderInput,
): WorkOrderImportCommitPayload | null {
  const { preview } = state;
  if (!preview || preview.headerRow === null) return null;
  if (commitBlockers(state, { target: 'workOrder' }).length > 0) return null;
  const mapping = WorkOrderConfirmedColumnMappingSchema.safeParse(preview.mapping);
  if (!mapping.success) return null;
  const selection = deriveSelection(state);
  return {
    fileSha256: preview.file.sha256,
    sheetName: preview.sheetName,
    headerRow: preview.headerRow,
    mapping: mapping.data,
    excludedRowNumbers: [...selection.excluded].sort((a, b) => a - b),
    // Ignored by the server since ADR-028 (a repeated code is the error CODE_REPEATED).
    acceptedDuplicateCodes: [],
    workOrder: header,
  };
}

/**
 * Commit payload of a contractor sheet (ADR-036). Headings and rows with an empty quantity are
 * skipped by the server; the work type and amount columns are not used.
 */
export function buildContractorCommitPayload(
  state: WizardState,
  target: ContractorImportTarget,
): ContractorImportCommitPayload | null {
  const { preview } = state;
  if (!preview || preview.headerRow === null) return null;
  if (commitBlockers(state, { target: 'contractor' }).length > 0) return null;
  const mapping = ContractorConfirmedColumnMappingSchema.safeParse({
    ...preview.mapping,
    workType: null,
    amount: null,
  });
  if (!mapping.success) return null;
  const selection = deriveSelection(state);
  return {
    fileSha256: preview.file.sha256,
    sheetName: preview.sheetName,
    headerRow: preview.headerRow,
    mapping: mapping.data,
    excludedRowNumbers: [...selection.excluded].sort((a, b) => a - b),
    target,
  };
}

/**
 * The header row as typed: Arabic digits and hidden marks an iPhone keyboard may add are read
 * (owner trial 2026-12-07); null while empty or not a whole number from 1.
 */
export function parseHeaderRow(text: string): number | null {
  const digits = cleanWholeNumberInput(text);
  if (!/^\d{1,6}$/.test(digits)) return null;
  const row = Number(digits);
  return row >= 1 ? row : null;
}
