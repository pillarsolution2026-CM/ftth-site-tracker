import { describe, expect, it } from 'vitest';
import { CROSS_CONNECTION_FIELDS, CROSS_CONNECTION_REASONS } from '@ftth/shared';
import { messages } from '@ftth/i18n';
import { cabinet, missing, SITE_A, SITE_B } from '../testing/fixtures';
import {
  cabinetId,
  fieldLabel,
  filterMissing,
  groupBySite,
  hasUpdateLink,
  reasonLabel,
  visibleGroups,
} from './cross-connection-model';

describe('cross-connection model', () => {
  it('has a label in every language for all fields and reasons', () => {
    for (const locale of ['ar', 'en', 'fr'] as const) {
      const tree = messages[locale].crossConnection as unknown as {
        field: Record<string, string>;
        reason: Record<string, string>;
      };
      for (const field of CROSS_CONNECTION_FIELDS) {
        expect(tree.field[field], `${locale} ${fieldLabel(field)}`).toBeTruthy();
      }
      for (const reason of CROSS_CONNECTION_REASONS) {
        expect(tree.reason[reason], `${locale} ${reasonLabel(reason)}`).toBeTruthy();
      }
    }
  });

  it('groups cabinets by site in the order sent', () => {
    const groups = groupBySite([
      cabinet({ cabinetKey: 'A' }),
      cabinet({ siteId: SITE_B, siteName: 'Site two', cabinetKey: 'B' }),
      cabinet({ cabinetKey: 'C' }),
    ]);
    expect(groups.map((g) => [g.siteId, g.cabinets.map((c) => c.cabinetKey)])).toEqual([
      [SITE_A, ['A', 'C']],
      [SITE_B, ['B']],
    ]);
  });

  it('makes the cabinet id from the site and the key', () => {
    expect(cabinetId({ siteId: 's', cabinetKey: 'k' })).toBe('s:k');
  });

  it('filters by reason and by text over cabinet, box and comment', () => {
    const c = cabinet({
      cabinetName: 'Cab North',
      missing: [
        missing({ boxName: 'Box 1', reason: 'returned', comment: 'Photo is BLURRED' }),
        missing({ boxName: null, field: 'cabinet_gps', reason: 'not_recorded' }),
        missing({ boxName: 'Box 22', reason: 'not_recorded' }),
      ],
    });
    expect(filterMissing(c, { query: '', reason: '' })).toHaveLength(3);
    expect(filterMissing(c, { query: '', reason: 'not_recorded' })).toHaveLength(2);
    expect(filterMissing(c, { query: 'blurred', reason: '' })).toHaveLength(1);
    expect(filterMissing(c, { query: 'box 22', reason: '' })).toHaveLength(1);
    // a cabinet-name match keeps all of its entries
    expect(filterMissing(c, { query: 'north', reason: '' })).toHaveLength(3);
    expect(filterMissing(c, { query: 'north', reason: 'returned' })).toHaveLength(1);
    expect(filterMissing(c, { query: 'nothing', reason: '' })).toHaveLength(0);
  });

  it('keeps every cabinet without a filter and only the matching ones with one', () => {
    const groups = groupBySite([
      cabinet({ cabinetKey: 'A', missing: [missing({ reason: 'rejected' })] }),
      cabinet({ cabinetKey: 'B' }),
    ]);
    expect(visibleGroups(groups, { query: '', reason: '' })[0]?.cabinets).toHaveLength(2);
    const filtered = visibleGroups(groups, { query: '', reason: 'rejected' });
    expect(filtered[0]?.cabinets.map((e) => e.cabinet.cabinetKey)).toEqual(['A']);
    expect(visibleGroups(groups, { query: '', reason: 'short' })).toEqual([]);
    const complete = groupBySite([cabinet({ cabinetName: 'North', missing: [] })]);
    expect(visibleGroups(complete, { query: 'north', reason: '' })).toHaveLength(1);
    expect(visibleGroups(complete, { query: 'north', reason: 'short' })).toEqual([]);
  });

  it('links to the recorded work only for pending, returned and rejected', () => {
    for (const reason of CROSS_CONNECTION_REASONS) {
      expect(hasUpdateLink(missing({ reason }))).toBe(
        reason === 'pending_review' || reason === 'returned' || reason === 'rejected',
      );
    }
  });
});
