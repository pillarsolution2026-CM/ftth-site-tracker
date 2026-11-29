import { compareExact, type TakeoffQuery, type TakeoffRow, type WorkType } from '@ftth/shared';

export const WORK_TYPES: readonly WorkType[] = ['civil', 'installation', 'planning'];

export function isWorkType(value: string): value is WorkType {
  return (WORK_TYPES as readonly string[]).includes(value);
}

export interface TakeoffFilters {
  workType: string;
  siteId: string;
  contractorId: string;
}

export const NO_FILTERS: TakeoffFilters = { workType: '', siteId: '', contractorId: '' };

/** Empty selections are left out so they never reach the query string. */
export function takeoffQuery(filters: TakeoffFilters): TakeoffQuery {
  return {
    ...(isWorkType(filters.workType) ? { workType: filters.workType } : {}),
    ...(filters.siteId ? { siteId: filters.siteId } : {}),
    ...(filters.contractorId ? { contractorId: filters.contractorId } : {}),
  };
}

/** Exact comparison with zero (never floats). */
export function isAboveWorkOrder(row: Pick<TakeoffRow, 'aboveWorkOrder'>): boolean {
  return compareExact(row.aboveWorkOrder, '0') > 0;
}

/** Quantities are shown exactly as the API sends them; a missing figure is a dash. */
export function textOrDash(value: string | null): string {
  return value ?? '—';
}

export function percentText(value: string | null): string {
  return value === null ? '—' : `${value}%`;
}
