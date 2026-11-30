import type { MessageKey } from '@ftth/i18n';
import {
  MATERIALS_SHEET_MAX_BYTES,
  MATERIAL_KIND_INFO,
  MATERIAL_SPEC_KEYS,
  MaterialChoiceSchema,
  MaterialSpecsSchema,
  MaterialsSheetInvalidDetailsSchema,
  readMaterialName,
  type MaterialChoice,
  type MaterialKind,
  type MaterialSpecKey,
  type MaterialSpecs,
  type MaterialState,
  type MaterialsSheetProblem,
} from '@ftth/shared';
import { ApiClientError, errorCodeOf, errorReasonOf } from '@/shared/api/bff-client';

/** What the admin is editing: a name with its current state (null = not read yet). */
export interface ChoiceTarget {
  key: string;
  name: string;
  unit: string;
  state: MaterialState | null;
  choiceVersion: number;
}

/** The editor's form values; `main` empty = the default works main group of the kind. */
export interface ChoiceDraft {
  kind: MaterialKind | '';
  specs: Partial<Record<MaterialSpecKey, string>>;
  main: string;
}

export interface SpecField {
  key: MaterialSpecKey;
  required: boolean;
}

/** The specs a kind asks for (required or optional), in the shared order. */
export function specFields(kind: MaterialKind | ''): SpecField[] {
  if (kind === '') return [];
  const info = MATERIAL_KIND_INFO[kind];
  return MATERIAL_SPEC_KEYS.filter(
    (key) => info.required.includes(key) || info.optional.includes(key),
  ).map((key) => ({ key, required: info.required.includes(key) }));
}

export function kindDefaultMain(kind: MaterialKind | ''): string | null {
  return kind === '' ? null : MATERIAL_KIND_INFO[kind].main;
}

const SIZE_PAIR = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/;

/** «3.5\7» becomes «7/3.5»: backslash to slash, no spaces, the larger number first. */
export function normalizeSize(text: string): string {
  const clean = text
    .normalize('NFKC')
    .replace(/\\/g, '/')
    .replace(/\s*\/\s*/g, '/')
    .trim();
  const match = SIZE_PAIR.exec(clean);
  if (!match) return clean;
  const [, a = '', b = ''] = match;
  return Number(a) >= Number(b) ? `${a}/${b}` : `${b}/${a}`;
}

export function normalizeSpec(key: MaterialSpecKey, value: string): string {
  const clean = value.normalize('NFKC').trim();
  return key === 'size' ? normalizeSize(clean) : clean;
}

export function draftOf(state: MaterialState | null): ChoiceDraft {
  if (!state || state.kind === null) return { kind: '', specs: {}, main: '' };
  const isDefault = state.main === MATERIAL_KIND_INFO[state.kind].main;
  return { kind: state.kind, specs: { ...state.specs }, main: isDefault ? '' : (state.main ?? '') };
}

/** Changing the kind keeps only the specs the new kind asks for. */
export function withKind(draft: ChoiceDraft, kind: MaterialKind | ''): ChoiceDraft {
  const keep = new Set(specFields(kind).map((field) => field.key));
  const specs = Object.fromEntries(
    Object.entries(draft.specs).filter(([key]) => keep.has(key as MaterialSpecKey)),
  ) as ChoiceDraft['specs'];
  return { kind, specs, main: draft.main };
}

export interface ChoiceErrors {
  kind?: MessageKey;
  main?: MessageKey;
  specs: Partial<Record<MaterialSpecKey, MessageKey>>;
}

export type BuiltChoice =
  { ok: true; choice: MaterialChoice } | { ok: false; errors: ChoiceErrors };

/** Validates the draft with the shared schema; per-field messages for what the admin can fix. */
export function buildChoice(draft: ChoiceDraft): BuiltChoice {
  const errors: ChoiceErrors = { specs: {} };
  if (draft.kind === '') {
    return { ok: false, errors: { ...errors, kind: 'materials.editor.kindRequired' } };
  }
  const specs: MaterialSpecs = {};
  for (const { key, required } of specFields(draft.kind)) {
    const value = normalizeSpec(key, draft.specs[key] ?? '');
    if (value === '') {
      if (required) errors.specs[key] = 'materials.editor.specRequired';
    } else if (!MaterialSpecsSchema.safeParse({ [key]: value }).success) {
      errors.specs[key] = 'materials.editor.specInvalid';
    } else {
      specs[key] = value;
    }
  }
  const main = draft.main.trim();
  if (draft.kind === 'other' && main === '') errors.main = 'materials.editor.mainRequired';
  if (errors.main || Object.keys(errors.specs).length > 0) return { ok: false, errors };
  const parsed = MaterialChoiceSchema.safeParse({
    kind: draft.kind,
    specs,
    main: main === '' ? null : main,
  });
  if (!parsed.success) {
    return { ok: false, errors: { ...errors, main: 'materials.editor.mainInvalid' } };
  }
  return { ok: true, choice: parsed.data };
}

/** The specs of a state in the shared order: `[['ways', '24'], ['size', '7/3.5']]`. */
export function specEntries(specs: MaterialSpecs): [MaterialSpecKey, string][] {
  return MATERIAL_SPEC_KEYS.flatMap((key) => {
    const value = specs[key];
    return value === undefined ? [] : [[key, value] as [MaterialSpecKey, string]];
  });
}

/** What the rule reads from a typed name (null = it cannot be read, a warning later). */
export function previewReading(name: string) {
  return name.trim() === '' ? null : readMaterialName(name);
}

export function sheetFileProblem(
  file: Pick<File, 'name' | 'type' | 'size'>,
): 'type' | 'size' | null {
  if (!/\.xlsx$/i.test(file.name)) return 'type';
  if (file.size > MATERIALS_SHEET_MAX_BYTES) return 'size';
  return null;
}

/** A version conflict (409) on a choice or a base list add: reload and look again. */
export function isConflict(error: unknown): boolean {
  return (
    (error instanceof ApiClientError && error.status === 409) ||
    errorReasonOf(error) === 'STALE_VERSION'
  );
}

export function materialsErrorKey(
  error: unknown,
  conflict: MessageKey = 'materials.stale',
): MessageKey {
  return isConflict(error) ? conflict : `errors.${errorCodeOf(error)}`;
}

/** The row-by-row problems of a rejected sheet (422 MATERIALS_SHEET); null for any other error. */
export function sheetProblemsOf(error: unknown): MaterialsSheetProblem[] | null {
  if (!(error instanceof ApiClientError) || error.status !== 422) return null;
  const parsed = MaterialsSheetInvalidDetailsSchema.safeParse(error.details);
  return parsed.success ? parsed.data.problems : null;
}
