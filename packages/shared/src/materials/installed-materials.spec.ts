import { describe, expect, it } from 'vitest';
import {
  cableMismatch,
  detailProblem,
  drumLength,
  drumMismatch,
  materialDetailRule,
  MaterialDetailsSchema,
  missingPatchCords,
  SaveUpdateMaterialsRequestSchema,
  sumQuantities,
} from './installed-materials.js';

const none = MaterialDetailsSchema.parse({});
const cable = (quantity: string, drumStart: string | null = null, drumEnd: string | null = null) =>
  ({ kind: 'abf', quantity, details: { drumStart, drumEnd } }) as const;

describe('exact quantities', () => {
  it('sums without floats', () => {
    expect(sumQuantities(['0.1', '0.2'])).toBe('0.3');
    expect(sumQuantities([])).toBe('0');
    expect(sumQuantities(['99999999999999.9999', '0.0001'])).toBe('100000000000000');
  });
  it('takes the drum difference in both directions', () => {
    expect(drumLength('1', '312.5')).toBe('311.5');
    expect(drumLength('4000', '3688')).toBe('312');
  });
});

describe('checks', () => {
  it('compares the drum only when entered, exactly', () => {
    expect(drumMismatch(cable('312'))).toBeNull();
    expect(drumMismatch(cable('312.0', '4000', '3688'))).toBeNull();
    expect(drumMismatch(cable('312.0001', '4000', '3688'))).toBe('312');
  });
  it('compares all blown cable with all blowing, no tolerance', () => {
    expect(cableMismatch([cable('100'), cable('50.5')], ['150.50'])).toBeNull();
    expect(cableMismatch([cable('100')], ['100.0001'])).toEqual({
      materials: '100',
      works: '100.0001',
    });
    expect(cableMismatch([cable('1')], [])).toEqual({ materials: '1', works: '0' });
    expect(cableMismatch([], ['100'])).toBeNull();
  });
  it('asks for one patch cord per LGX and per box; more is fine', () => {
    expect(missingPatchCords({ splitters: '5', boxes: 31, recorded: '36' }).missing).toBe('0');
    expect(missingPatchCords({ splitters: '5', boxes: 31, recorded: '41' })).toEqual({
      minimum: '36',
      missing: '0',
    });
    expect(missingPatchCords({ splitters: '3', boxes: 22, recorded: '20' })).toEqual({
      minimum: '25',
      missing: '5',
    });
  });
});

describe('details', () => {
  it('asks for what each kind needs', () => {
    expect(materialDetailRule('bundle', true).required).toEqual(['bundleNo']);
    expect(materialDetailRule('bundle', false).required).toEqual([]);
    expect(materialDetailRule('box', true).required).toEqual(['bundleNo', 'tubeColour']);
    expect(materialDetailRule('odf', true)).toEqual({ allowed: [], required: [] });
    expect(detailProblem(materialDetailRule('box', true), { ...none, bundleNo: 1 })).toEqual({
      key: 'tubeColour',
      problem: 'required',
    });
    expect(detailProblem(materialDetailRule('odf', true), { ...none, address: 'x' })).toEqual({
      key: 'address',
      problem: 'not_allowed',
    });
  });
  it('refuses half a drum reading, a zero quantity and a repeated line', () => {
    expect(MaterialDetailsSchema.safeParse({ drumStart: '1' }).success).toBe(false);
    const line = {
      id: '7f1c2c3e-5b1a-4a57-9d0e-0d6f4d1f0a01',
      name: 'ABF 4',
      quantity: '1',
      details: {},
    };
    const fits = (lines: unknown[]) =>
      SaveUpdateMaterialsRequestSchema.safeParse({ expectedVersion: 0, lines }).success;
    expect(fits([line])).toBe(true);
    expect(fits([line, line])).toBe(false);
    expect(fits([{ ...line, quantity: '0.0' }])).toBe(false);
  });
});
