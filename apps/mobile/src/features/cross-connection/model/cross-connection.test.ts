import { ApiError } from '../../auth/api/api-client';
import {
  BOX_GROUPS,
  CABINET_GROUPS,
  codeText,
  crossConnectionErrorKey,
  findCabinet,
  groupBySite,
  mayReadCrossConnection,
} from './cross-connection';
import { LIST, P1, SITE_A, SITE_B, boxValues, sheetValues } from './test-fixtures';

const member = (role: 'admin' | 'pm' | 'qc' | 'supervisor' | 'contractor') => ({
  isAdmin: false,
  memberships: [{ projectId: P1, projectName: 'P', role, zoneIds: [], siteIds: [] }],
});

const values = <T>(
  groups: readonly { columns: readonly { value: (row: T) => string | null }[] }[],
  row: T,
) => groups.flatMap((group) => group.columns.map((column) => column.value(row)));

describe('cross-connection on the phone (user test item 8)', () => {
  it('is read by admin, PM, QC and the site supervisor, never a contractor', () => {
    expect(mayReadCrossConnection({ isAdmin: true, memberships: [] }, P1)).toBe(true);
    for (const role of ['admin', 'pm', 'qc', 'supervisor'] as const) {
      expect(mayReadCrossConnection(member(role), P1)).toBe(true);
    }
    expect(mayReadCrossConnection(member('contractor'), P1)).toBe(false);
    expect(mayReadCrossConnection(member('pm'), SITE_A)).toBe(false);
  });

  it('groups the cabinets by site and finds the one opened', () => {
    expect(groupBySite(LIST.cabinets).map((g) => [g.siteName, g.cabinets.length])).toEqual([
      ['Site one', 1],
      ['Site two', 1],
    ]);
    expect(findCabinet(LIST, SITE_B, 'CAB-2')?.cabinetName).toBe('CAB-2');
    expect(findCabinet(LIST, SITE_B, 'CAB 1/x')).toBeNull();
  });

  it('isolates a code left-to-right for an Arabic sentence', () => {
    expect(codeText('1-4')).toBe('\u20661-4\u2069');
  });

  it('says why a read failed', () => {
    expect(crossConnectionErrorKey(new ApiError('NOT_FOUND', 404))).toBe('errors.NOT_FOUND');
    expect(crossConnectionErrorKey(new TypeError('Network request failed'))).toBe('errors.NETWORK');
  });

  it('shows the same cabinet values as the web page (ADR-089)', () => {
    expect(values(CABINET_GROUPS, sheetValues().cabinet)).toEqual([
      '30.100000',
      '31.200000',
      null,
      '2',
      '12',
      '950',
      '4000',
      '3050',
      null,
      null,
      null,
      null,
      null,
      'ODF1/C1',
      '12',
      '1:12',
      '3 × 1:8',
      '144',
    ]);
  });

  it('splits a box into three views with codes and numbers left-to-right', () => {
    const box = boxValues();
    expect(values(BOX_GROUPS.ports, box)).toEqual([
      '1',
      'ODF1/C1',
      '1',
      '1',
      '1:8',
      '1',
      'ODF2/C1',
      '1',
      '1-4',
    ]);
    expect(values(BOX_GROUPS.box, box)).toEqual([
      '1',
      '8 core + splitter 1:4',
      '4',
      'Street one',
      '30.044420',
      '31.235712',
    ]);
    expect(values(BOX_GROUPS.cable, box)).toEqual([
      '4',
      '300',
      null,
      null,
      '1',
      '1×12way 7/3.5',
      'blue',
      '275',
      null,
      null,
    ]);
    const words = BOX_GROUPS.cable
      .flatMap((g) => g.columns)
      .filter((c) => !c.ltr)
      .map((c) => c.key);
    expect(words).toEqual(['colour']);
  });
});
