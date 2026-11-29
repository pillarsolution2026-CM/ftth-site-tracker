import { describe, expect, it } from 'vitest';
import {
  TakeoffSheetsParamsSchema,
  TakeoffSheetsQuerySchema,
  takeoffSheetsFileName,
} from './takeoff-sheets.schemas.js';

describe('takeoff sheets contracts (ADR-063 part 5-B)', () => {
  it('accepts the two kinds only', () => {
    expect(TakeoffSheetsParamsSchema.parse({ kind: 'civil' }).kind).toBe('civil');
    expect(TakeoffSheetsParamsSchema.parse({ kind: 'installation' }).kind).toBe('installation');
    expect(TakeoffSheetsParamsSchema.safeParse({ kind: 'planning' }).success).toBe(false);
  });

  it('reads an optional version from the query string', () => {
    expect(TakeoffSheetsQuerySchema.parse({}).version).toBeUndefined();
    expect(TakeoffSheetsQuerySchema.parse({ version: '2' }).version).toBe(2);
    expect(TakeoffSheetsQuerySchema.safeParse({ version: '0' }).success).toBe(false);
  });

  it('names the file by certificate number, version and kind', () => {
    expect(takeoffSheetsFileName('civil', 7, 2)).toBe('certificate-7-v2-civil.xlsx');
    expect(takeoffSheetsFileName('installation', 7, 1)).toBe('certificate-7-v1-installations.xlsx');
  });
});
