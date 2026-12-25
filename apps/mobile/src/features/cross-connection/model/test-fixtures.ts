import type {
  CrossConnectionBoxValues,
  CrossConnectionListResponse,
  CrossConnectionSheetResponse,
} from '@ftth/shared';
import type { CrossConnectionApi } from '../api/cross-connection-api';

/** TEST DATA: generic ids, names and numbers. */
export const P1 = '11111111-1111-4111-8111-111111111111';
export const SITE_A = '22222222-2222-4222-8222-222222222222';
export const SITE_B = '33333333-3333-4333-8333-333333333333';

export const LIST: CrossConnectionListResponse = {
  cabinets: [
    {
      siteId: SITE_A,
      siteName: 'Site one',
      cabinetKey: 'CAB 1/x',
      cabinetName: 'CAB-1',
      boxCount: 2,
      missing: [
        { boxName: null, field: 'cabinet_gps', reason: 'no_gps', comment: null, workDate: null },
        {
          boxName: 'Box 2 (CAB-1/2)',
          field: 'box',
          reason: 'returned',
          comment: 'wrong capacity',
          workDate: '2026-12-20',
        },
      ],
    },
    {
      siteId: SITE_B,
      siteName: 'Site two',
      cabinetKey: 'CAB-2',
      cabinetName: 'CAB-2',
      boxCount: 5,
      missing: [],
    },
  ],
};

const EMPTY_CABLE = { cores: null, length: null, start: null, end: null };
const EMPTY_BUNDLE = { no: null, type: null, length: null, start: null, end: null };

export const boxValues = (
  patch: Partial<CrossConnectionBoxValues> = {},
): CrossConnectionBoxValues => ({
  featureId: 'f-1',
  name: 'Box 1 (CAB-1/1)',
  numberText: '1',
  passiveOdfPort: 1,
  odf1Cassette: 'ODF1/C1',
  odf1Port: 1,
  lgxNo: 1,
  lgxCapacity: '1:8',
  lgxPort: 1,
  odf2Cassette: 'ODF2/C1',
  odf2Port: 1,
  odf2Connection: '1-4',
  type: '8 core + splitter 1:4',
  capacity: 4,
  address: 'Street one',
  lat: 30.0444196,
  lng: 31.2357116,
  cable: { cores: 4, length: '300', start: null, end: null },
  bundle: { no: 1, type: '1×12way 7/3.5', length: '275', start: null, end: null },
  tubeColour: 'blue',
  ...patch,
});

export const sheetValues = (
  patch: Partial<CrossConnectionSheetResponse> = {},
): CrossConnectionSheetResponse => ({
  siteId: SITE_A,
  siteName: 'Site one',
  cabinetKey: 'CAB 1/x',
  cabinetName: 'CAB-1',
  cabinet: {
    lat: 30.1,
    lng: 31.2,
    address: null,
    boxCount: 2,
    feeder: { cores: 12, length: '950', start: '4000', end: '3050' },
    feederBundle: { ...EMPTY_BUNDLE },
    odf1Cassette: 'ODF1/C1',
    odf1Capacity: 12,
    connection: '1:12',
    lgx: '3 × 1:8',
    odf2Capacity: 144,
  },
  boxes: [
    boxValues(),
    boxValues({
      featureId: 'f-2',
      name: 'Box 2 (CAB-1/2)',
      numberText: '2',
      odf2Cassette: null,
      odf2Port: null,
      odf2Connection: null,
      type: null,
      capacity: null,
      address: null,
      lat: null,
      lng: null,
      cable: { ...EMPTY_CABLE },
      bundle: { ...EMPTY_BUNDLE },
      tubeColour: null,
    }),
  ],
  missingCount: 2,
  ...patch,
});

export function fakeCrossConnectionApi(
  patch: Partial<CrossConnectionApi> = {},
): CrossConnectionApi {
  return {
    list: jest.fn(async () => LIST),
    sheet: jest.fn(async () => sheetValues()),
    ...patch,
  };
}
