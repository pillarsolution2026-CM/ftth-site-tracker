import { describe, expect, it } from 'vitest';
import { ApiClientError } from '@/shared/api/bff-client';
import {
  buildChoice,
  draftOf,
  isConflict,
  materialsErrorKey,
  normalizeSize,
  previewReading,
  sheetFileProblem,
  sheetProblemsOf,
  specEntries,
  specFields,
  withKind,
} from './materials-model';

describe('normalizeSize', () => {
  it('turns a backslash into a slash and puts the larger number first', () => {
    expect(normalizeSize('3.5\\7')).toBe('7/3.5');
    expect(normalizeSize('12 / 16')).toBe('16/12');
    expect(normalizeSize('7/3.5')).toBe('7/3.5');
  });

  it('keeps a single number and leaves unreadable text for the schema to refuse', () => {
    expect(normalizeSize(' 3.5 ')).toBe('3.5');
    expect(normalizeSize('abc')).toBe('abc');
  });
});

describe('specFields', () => {
  it('lists only the specs of the kind, required ones marked', () => {
    expect(specFields('bundle')).toEqual([
      { key: 'ways', required: true },
      { key: 'size', required: true },
    ]);
    expect(specFields('pipe')).toEqual([
      { key: 'diameterMm', required: true },
      { key: 'lengthM', required: false },
    ]);
    expect(specFields('other')).toEqual([]);
    expect(specFields('')).toEqual([]);
  });
});

describe('buildChoice', () => {
  it('normalises the size and sends a choice the shared schema accepts', () => {
    const built = buildChoice({ kind: 'bundle', specs: { ways: '24', size: '3.5\\7' }, main: '' });
    expect(built).toEqual({
      ok: true,
      choice: { kind: 'bundle', specs: { ways: '24', size: '7/3.5' }, main: null },
    });
  });

  it('accepts a box without a splitter as 0', () => {
    const built = buildChoice({ kind: 'box', specs: { capacity: '8', splitter: '0' }, main: '' });
    expect(built.ok && built.choice.specs).toEqual({ capacity: '8', splitter: '0' });
  });

  it('asks for the kind, the required specs and the works group of other', () => {
    expect(buildChoice({ kind: '', specs: {}, main: '' })).toMatchObject({
      ok: false,
      errors: { kind: 'materials.editor.kindRequired' },
    });
    expect(buildChoice({ kind: 'odf', specs: {}, main: '' })).toMatchObject({
      ok: false,
      errors: { specs: { cores: 'materials.editor.specRequired' } },
    });
    expect(buildChoice({ kind: 'other', specs: {}, main: ' ' })).toMatchObject({
      ok: false,
      errors: { main: 'materials.editor.mainRequired' },
    });
    expect(buildChoice({ kind: 'other', specs: {}, main: 'أعمال خاصة' })).toMatchObject({
      ok: true,
    });
  });

  it('refuses a spec that is not a number', () => {
    expect(buildChoice({ kind: 'odf', specs: { cores: 'many' }, main: '' })).toMatchObject({
      ok: false,
      errors: { specs: { cores: 'materials.editor.specInvalid' } },
    });
  });

  it('leaves out an empty optional spec', () => {
    const built = buildChoice({
      kind: 'pipe',
      specs: { diameterMm: '110', lengthM: ' ' },
      main: '',
    });
    expect(built.ok && built.choice.specs).toEqual({ diameterMm: '110' });
  });
});

describe('draft', () => {
  it('shows an override only when the main differs from the default of the kind', () => {
    const base = { place: null, source: 'rule' as const };
    expect(draftOf({ ...base, kind: 'odf', specs: { cores: '144' }, main: 'ODF' }).main).toBe('');
    expect(draftOf({ ...base, kind: 'odf', specs: { cores: '144' }, main: 'Other' }).main).toBe(
      'Other',
    );
    expect(draftOf(null)).toEqual({ kind: '', specs: {}, main: '' });
  });

  it('drops the specs the new kind does not ask for', () => {
    const next = withKind(
      { kind: 'bundle', specs: { ways: '24', size: '7/3.5' }, main: '' },
      'abf',
    );
    expect(next.specs).toEqual({});
    expect(next.kind).toBe('abf');
  });
});

describe('helpers', () => {
  it('orders the specs and previews what the rule reads', () => {
    expect(specEntries({ size: '7/3.5', ways: '24' })).toEqual([
      ['ways', '24'],
      ['size', '7/3.5'],
    ]);
    expect(previewReading('ODF 144')).toEqual({ kind: 'odf', specs: { cores: '144' } });
    expect(previewReading('???')).toBeNull();
    expect(previewReading('  ')).toBeNull();
  });

  it('checks the sheet file before the upload', () => {
    expect(sheetFileProblem({ name: 'a.xls', type: '', size: 1 })).toBe('type');
    expect(sheetFileProblem({ name: 'a.xlsx', type: '', size: 6 * 1024 * 1024 })).toBe('size');
    expect(sheetFileProblem({ name: 'a.xlsx', type: '', size: 10 })).toBeNull();
  });

  it('knows a conflict and reads the sheet problems of a 422', () => {
    expect(isConflict(new ApiClientError('CONFLICT', 409))).toBe(true);
    expect(isConflict(new ApiClientError('INTERNAL', 500))).toBe(false);
    expect(materialsErrorKey(new ApiClientError('CONFLICT', 409))).toBe('materials.stale');
    expect(materialsErrorKey(new ApiClientError('FORBIDDEN', 403))).toBe('errors.FORBIDDEN');
    const problems = [{ problem: 'duplicate', row: 4, name: 'X' }];
    const error = new ApiClientError('IMPORT_INVALID', 422, {
      reason: 'MATERIALS_SHEET',
      problems,
    });
    expect(sheetProblemsOf(error)).toEqual(problems);
    expect(sheetProblemsOf(new ApiClientError('IMPORT_INVALID', 422, {}))).toBeNull();
  });
});
