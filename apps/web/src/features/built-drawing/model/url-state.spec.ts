import { describe, expect, it } from 'vitest';
import {
  drawingsOfSite,
  initialSelection,
  parseDrawingParam,
  parseTab,
  sitesOf,
  withQuery,
  type DrawingItem,
} from './url-state';

const item = (n: number, more: Partial<DrawingItem>): DrawingItem => ({
  drawingId: `00000000-0000-4000-8000-00000000000${n}`,
  siteId: '00000000-0000-4000-8000-0000000000a1',
  siteName: 'Site',
  kind: 'secondary',
  ordinal: 1,
  revisionId: `00000000-0000-4000-8000-00000000001${n}`,
  revNo: 1,
  cadFileId: `00000000-0000-4000-8000-00000000002${n}`,
  ...more,
});

describe('the address of the As-Built page', () => {
  it('keeps the drawing tab as the default and ignores an unknown tab', () => {
    expect(parseTab(undefined)).toBe('drawing');
    expect(parseTab('edits')).toBe('edits');
    expect(parseTab('nonsense')).toBe('drawing');
  });

  it('reads a drawing id only when it is one', () => {
    expect(parseDrawingParam('00000000-0000-4000-8000-000000000001')).not.toBeNull();
    expect(parseDrawingParam('x')).toBeNull();
    expect(parseDrawingParam(null)).toBeNull();
  });

  it('changes one key of the query and leaves the others', () => {
    expect(withQuery('?tab=edits', { drawing: 'd1' })).toBe('?tab=edits&drawing=d1');
    expect(withQuery('?tab=edits&drawing=d1', { tab: null })).toBe('?drawing=d1');
    expect(withQuery('?tab=edits', { tab: null })).toBe('');
  });
});

describe('the pickers', () => {
  const items = [
    item(1, { kind: 'secondary', ordinal: 2 }),
    item(2, { kind: 'general', ordinal: 1 }),
    item(3, { kind: 'secondary', ordinal: 1 }),
    item(4, { kind: 'secondary', ordinal: 1, revNo: 2 }),
    item(5, { siteId: null, siteName: null }),
  ];

  it('lists the sites, one entry for drawings without a site', () => {
    expect(sitesOf(items).map((site) => site.name)).toEqual(['Site', null]);
  });

  it('orders a site’s drawings: General, then Secondaries by number, newest revision first', () => {
    const order = drawingsOfSite(items, '00000000-0000-4000-8000-0000000000a1').map((d) =>
      d.drawingId.slice(-1),
    );
    expect(order).toEqual(['2', '4', '3', '1']);
  });

  it('starts on the drawing the address names, else the first of the first site', () => {
    expect(initialSelection(items, (items[0] as DrawingItem).drawingId).drawing?.drawingId).toBe(
      (items[0] as DrawingItem).drawingId,
    );
    expect(initialSelection(items, null).drawing?.kind).toBe('general');
    expect(initialSelection([], null)).toEqual({ siteKey: null, drawing: null });
  });
});
