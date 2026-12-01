import type { CrossConnectionListResponse, CrossConnectionMissing } from '@ftth/shared';

/** Test data of the cross-connection page: generic names only. */
export const PROJECT = '0f8fad5b-d9cb-469f-a165-70867728950a';
export const SITE_A = '0f8fad5b-d9cb-469f-a165-70867728950b';
export const SITE_B = '0f8fad5b-d9cb-469f-a165-70867728951b';

export const missing = (patch: Partial<CrossConnectionMissing> = {}): CrossConnectionMissing => ({
  boxName: 'Box 9',
  field: 'box_gps',
  reason: 'not_recorded',
  comment: null,
  workDate: null,
  ...patch,
});

type Cabinet = CrossConnectionListResponse['cabinets'][number];

export const cabinet = (patch: Partial<Cabinet> = {}): Cabinet => ({
  siteId: SITE_A,
  siteName: 'Site one',
  cabinetKey: 'CAB-1',
  cabinetName: 'CAB-1',
  boxCount: 12,
  missing: [],
  ...patch,
});
