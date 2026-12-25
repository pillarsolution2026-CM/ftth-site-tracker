/**
 * Cross-connection routes of the mock API: the cabinet list (ADR-068) and the values of one
 * cabinet's sheet (ADR-089), read only. TEST DATA: generic names and numbers. Answers are parsed
 * with the shared schemas, so the mock follows the contract. The Excel file is not mocked.
 */
import type { ServerResponse } from 'node:http';
import {
  CrossConnectionListResponseSchema,
  CrossConnectionSheetResponseSchema,
  type CrossConnectionBoxValues,
  type CrossConnectionMissing,
} from '@ftth/shared';
import type { Helpers } from './mock-design.ts';

export const CC_SITE_ID = '2c8fad5b-d9cb-469f-a165-70867728950e';
const CABINET_KEY = 'CAB-1';
const CABINET_NAME = 'CAB-1';
const SITE_NAME = 'موقع تجربة';
const BOX_COUNT = 13;
/** Boxes 1–3 are recorded and approved; the rest are not yet. */
const RECORDED = 3;

const EMPTY_CABLE = { cores: null, length: null, start: null, end: null };
const EMPTY_BUNDLE = { no: null, type: null, length: null, start: null, end: null };

function box(n: number): CrossConnectionBoxValues {
  const recorded = n <= RECORDED;
  const from = (n - 1) * 4 + 1;
  return {
    featureId: `cc-box-${String(n)}`,
    name: `Box ${String(n)} (${CABINET_KEY}/${String(n)})`,
    numberText: String(n),
    passiveOdfPort: Math.ceil(n / 8),
    odf1Cassette: 'ODF1/C1',
    odf1Port: Math.ceil(n / 8),
    lgxNo: Math.ceil(n / 8),
    lgxCapacity: '1:8',
    lgxPort: ((n - 1) % 8) + 1,
    odf2Cassette: recorded ? 'ODF2/C1' : null,
    odf2Port: recorded ? from : null,
    odf2Connection: recorded ? `${String(from)}-${String(from + 3)}` : null,
    type: recorded ? '8 core + splitter 1:4' : null,
    capacity: recorded ? 4 : null,
    address: recorded ? `شارع التجربة ${String(n)}، بجوار المدرسة الابتدائية` : null,
    lat: recorded ? 30.0444 + n / 10_000 : null,
    lng: recorded ? 31.2357 + n / 10_000 : null,
    cable: recorded ? { cores: 4, length: String(100 * n), start: null, end: null } : EMPTY_CABLE,
    bundle: recorded
      ? { no: 1, type: '1×12way 7/3.5', length: '275', start: '1000', end: '725' }
      : EMPTY_BUNDLE,
    tubeColour: recorded ? 'blue' : null,
  };
}

const missing: CrossConnectionMissing[] = [
  { boxName: null, field: 'cabinet_gps', reason: 'no_gps', comment: null, workDate: null },
  ...Array.from({ length: BOX_COUNT - RECORDED }, (_, i) => ({
    boxName: box(i + RECORDED + 1).name,
    field: 'box' as const,
    reason: 'not_recorded' as const,
    comment: null,
    workDate: null,
  })),
];

export function handleCrossConnection(
  res: ServerResponse,
  method: string,
  url: URL,
  [siteId, file]: (string | undefined)[],
  { send, sendError }: Helpers,
): void {
  if (method !== 'GET') return sendError(res, 405, 'METHOD_NOT_ALLOWED');
  if (siteId === undefined) {
    return send(
      res,
      200,
      CrossConnectionListResponseSchema.parse({
        cabinets: [
          {
            siteId: CC_SITE_ID,
            siteName: SITE_NAME,
            cabinetKey: CABINET_KEY,
            cabinetName: CABINET_NAME,
            boxCount: BOX_COUNT,
            missing,
          },
        ],
      }),
    );
  }
  const cabinet = url.searchParams.get('cabinet')?.trim().toUpperCase();
  if (siteId !== CC_SITE_ID || file !== 'sheet' || cabinet !== CABINET_KEY) {
    return sendError(res, 404, 'NOT_FOUND');
  }
  return send(
    res,
    200,
    CrossConnectionSheetResponseSchema.parse({
      siteId: CC_SITE_ID,
      siteName: SITE_NAME,
      cabinetKey: CABINET_KEY,
      cabinetName: CABINET_NAME,
      cabinet: {
        lat: null,
        lng: null,
        address: null,
        boxCount: BOX_COUNT,
        feeder: { cores: 144, length: '670', start: '4000', end: '3330' },
        feederBundle: { no: 1, type: '1×12way 7/3.5', length: '60', start: null, end: null },
        odf1Cassette: 'ODF1/C1',
        odf1Capacity: 144,
        connection: '1:144',
        lgx: '2 × 1:8',
        odf2Capacity: 144,
      },
      boxes: Array.from({ length: BOX_COUNT }, (_, i) => box(i + 1)),
      missingCount: missing.length,
    }),
  );
}
