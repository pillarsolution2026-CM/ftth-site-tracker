import { describe, expect, it } from 'vitest';
import { CABINET, ROUTE, makeBundle } from '../testing/fixtures';
import {
  boundsOf,
  fitBounds,
  mapFeatures,
  matchesSearch,
  pan,
  pickAt,
  toScreen,
  toWorld,
  zoomAt,
} from './map-model';
import { bundleHasNoSites, groupBySite } from './drawing-picker';

const bundle = makeBundle();

describe('the element map', () => {
  const features = mapFeatures(bundle.features, []);
  const bounds = boundsOf(features);
  if (!bounds) throw new Error('bounds');
  const vp = fitBounds(bounds, 600, 400);

  it('draws the approved As-Built geometry over the design', () => {
    const moved = mapFeatures(bundle.features, [
      {
        featureId: CABINET,
        featureType: 'cabinet',
        added: false,
        geometry: { type: 'Point', coordinates: [500060, 3300060] },
        lengthM: null,
        label: null,
        geometryVersion: 1,
        labelVersion: 0,
      },
    ]);
    const cab = moved.find((f) => f.id === CABINET);
    expect(cab?.geometry).toEqual({ type: 'Point', coordinates: [500060, 3300060] });
    expect(cab?.design).toEqual({ type: 'Point', coordinates: [500050, 3300050] });
    expect(moved.find((f) => f.id === ROUTE)?.design).toBeNull();
  });

  it('converts between metres of the project CRS and pixels, both ways', () => {
    const { sx, sy } = toScreen(vp, 500050, 3300050);
    const back = toWorld(vp, sx, sy);
    expect(back.x).toBeCloseTo(500050, 6);
    expect(back.y).toBeCloseTo(3300050, 6);
  });

  it('picks within the tap tolerance, points before routes, nothing far away', () => {
    const at = toScreen(vp, 500050, 3300050);
    expect(pickAt(features, vp, at.sx + 5, at.sy + 5)?.id).toBe(CABINET);
    const onRoute = toScreen(vp, 500020, 3300000);
    expect(pickAt(features, vp, onRoute.sx, onRoute.sy + 8)?.id).toBe(ROUTE);
    expect(pickAt(features, vp, 5, 5, 4)).toBeNull();
  });

  it('keeps the point under the pointer fixed when zooming', () => {
    const before = toWorld(vp, 100, 100);
    const zoomed = zoomAt(vp, 2, 100, 100);
    const after = toWorld(zoomed, 100, 100);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    expect(zoomed.metresPerPixel).toBeCloseTo(vp.metresPerPixel / 2, 9);
    expect(pan(vp, 10, 0).centerX).toBeLessThan(vp.centerX);
  });

  it('searches by code or type name', () => {
    expect(matchesSearch({ code: 'CAB-1', type: 'cabinet' }, 'Cabinet', 'cab')).toBe(true);
    expect(matchesSearch({ code: 'R-100', type: 'route' }, 'Route', 'cabinet')).toBe(false);
    expect(matchesSearch({ code: null, type: 'route' }, 'Route', '')).toBe(true);
  });
});

describe('the drawing picker', () => {
  it('sorts sites by name with the no-site group last, General first then Secondary n', () => {
    const groups = groupBySite(bundle.drawings);
    expect(groups.map((g) => g.name)).toEqual(['Alpha site', 'Beta site', null]);
    expect(groups[0]?.drawings.map((d) => d.kind)).toEqual(['general', 'secondary']);
  });

  it('knows a supervisor with no sites', () => {
    expect(bundleHasNoSites({ scope: { kind: 'sites', siteIds: [] }, drawings: [] })).toBe(true);
    expect(bundleHasNoSites({ scope: { kind: 'project' }, drawings: [] })).toBe(false);
  });
});
