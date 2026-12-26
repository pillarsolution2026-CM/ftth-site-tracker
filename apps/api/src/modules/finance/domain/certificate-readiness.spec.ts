import type { CertificateScope, DrawingStateSource } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import {
  BUNDLE_ID,
  boxId,
  CABINET,
  CABINET_ID,
  cabinetSource,
  installBox,
} from './certificate-drawing.fixture.js';
import {
  cabinetReadiness,
  elementReadiness,
  elementsToNumber,
  siteDrawingOf,
  unfinishedPicks,
} from './certificate-readiness.js';

const SITE = '00000000-0000-4000-8000-0000000000a1';
const OTHER_SITE = '00000000-0000-4000-8000-0000000000a2';

const scope = (more: Partial<CertificateScope> = {}): CertificateScope => ({
  siteIds: [SITE],
  cabinets: [{ siteId: SITE, cabinetName: CABINET, part: 'both' }],
  mainElements: [],
  addClientCuts: [],
  ...more,
});
/** The same drawing as a General: its elements stand alone. */
const asGeneral = (source: DrawingStateSource): DrawingStateSource => ({
  ...source,
  drawing: { ...source.drawing, kind: 'general' },
});

describe('what a certificate may take', () => {
  it('a cabinet when everything of it is recorded and accepted', () => {
    const source = cabinetSource(SITE, 2);
    installBox(source, 1);
    const left = cabinetReadiness([siteDrawingOf(source)], SITE, CABINET, 'installation');
    expect(left).toMatchObject({ ready: false, holdingCount: 2 });
    expect(left.holding).toEqual([
      expect.objectContaining({ featureId: boxId(2), featureType: 'box', step: 'CABLE' }),
      expect.objectContaining({ featureId: boxId(2), featureCode: '1-4/2', step: 'BOX' }),
    ]);

    installBox(source, 2, 'pending');
    expect(
      cabinetReadiness([siteDrawingOf(source)], SITE, CABINET, 'installation').holding,
    ).toEqual([expect.objectContaining({ featureId: boxId(2), step: null })]);

    for (const line of source.work) line.status = 'approved';
    expect(cabinetReadiness([siteDrawingOf(source)], SITE, CABINET, 'installation')).toEqual({
      ready: true,
      holding: [],
      holdingCount: 0,
    });
  });

  it('a cabinet over every Secondary of its own site only', () => {
    const [first, second, elsewhere] = [SITE, SITE, OTHER_SITE].map((site) =>
      cabinetSource(site, 1),
    ) as [DrawingStateSource, DrawingStateSource, DrawingStateSource];
    installBox(first, 1);
    const drawings = [first, second, elsewhere].map(siteDrawingOf);
    expect(cabinetReadiness(drawings, SITE, ' 1 - 4 ', 'installation').holdingCount).toBe(2);
    expect(cabinetReadiness(drawings.slice(0, 1), SITE, CABINET, 'installation').ready).toBe(true);
    // The existing network asks for no civil.
    expect(cabinetReadiness(drawings, SITE, CABINET, 'civil').ready).toBe(true);
  });

  it('shows at most fifty of what holds it, with the whole count', () => {
    const left = cabinetReadiness(
      [siteDrawingOf(cabinetSource(SITE, 40))],
      SITE,
      CABINET,
      'installation',
    );
    expect(left.holding).toHaveLength(50);
    expect(left.holdingCount).toBe(80);
  });

  it('a General element by itself, once its tick is accepted', () => {
    const source = asGeneral(cabinetSource(SITE, 1));
    const bundle = source.elements.find((element) => element.id === BUNDLE_ID);
    if (bundle) bundle.status = 'new';
    const ready = () => elementReadiness([siteDrawingOf(source)], BUNDLE_ID, 'civil');
    expect(ready().ready).toBe(false);
    // A stage it has nothing to do in holds nothing.
    expect(elementReadiness([siteDrawingOf(source)], CABINET_ID, 'civil').ready).toBe(true);
  });

  it('nothing that no drawing of the site has any more', () => {
    const notDrawn = { ready: false, holding: [], holdingCount: 0 };
    const source = cabinetSource(SITE, 1);
    installBox(source, 1);
    const drawings = [siteDrawingOf(source)];
    expect(cabinetReadiness(drawings, SITE, '9-9', 'civil')).toEqual(notDrawn);
    expect(cabinetReadiness(drawings, OTHER_SITE, CABINET, 'civil')).toEqual(notDrawn);
    // A cabinet of the General alone is taken as an element of it.
    const general = [siteDrawingOf(asGeneral(cabinetSource(SITE, 1)))];
    expect(cabinetReadiness(general, SITE, CABINET, 'civil')).toEqual(notDrawn);
    expect(elementReadiness(drawings, BUNDLE_ID, 'civil')).toEqual(notDrawn);
    const old = scope({ cabinets: [{ siteId: SITE, cabinetName: '9-9', part: 'civil' }] });
    expect(unfinishedPicks(old, drawings)).toEqual([
      expect.objectContaining({ cabinetName: '9-9', stage: 'civil', holdingCount: 0 }),
    ]);
  });

  it('tells the picks that are not finished, stage by stage', () => {
    const source = cabinetSource(SITE, 1);
    const drawings = [siteDrawingOf(source)];
    expect(unfinishedPicks(scope(), drawings)).toEqual([
      expect.objectContaining({
        stage: 'installation',
        siteId: SITE,
        cabinetName: CABINET,
        featureId: null,
        holdingCount: 2,
      }),
    ]);
    expect(
      unfinishedPicks(
        scope({ cabinets: [{ siteId: SITE, cabinetName: CABINET, part: 'civil' }] }),
        drawings,
      ),
    ).toEqual([]);
  });
});

describe('what a certificate numbers', () => {
  it('the live boxes and رينج of its cabinets, boxes first', () => {
    const source = cabinetSource(SITE, 4);
    const state = (featureId: string, more: object) => ({
      featureId,
      featureType: 'box' as const,
      added: false,
      geometry: { type: 'Point' as const, coordinates: [0, 0] as [number, number] },
      lengthM: null,
      label: null,
      geometryVersion: 0,
      labelVersion: 0,
      dataVersion: 1,
      cancelled: false,
      convertedTo: null,
      changes: null,
      layer: null,
      cabinet: null,
      ...more,
    });
    source.approved.push(
      state(boxId(1), { convertedTo: 'ring' }),
      state(boxId(2), { cancelled: true }),
    );
    source.numbers.push({ featureId: boxId(4), code: '1-4/3' });
    const drawings = [siteDrawingOf(source)];
    expect(
      elementsToNumber(scope(), drawings).map(({ featureId, kind, planCode, code, issued }) => [
        featureId,
        kind,
        planCode,
        code,
        issued,
      ]),
    ).toEqual([
      [boxId(3), 'box', '1-4/3', '1-4/3', false],
      [boxId(4), 'box', '1-4/4', '1-4/3', true],
      [boxId(1), 'ring', '1-4/1', '1-4/1', false],
    ]);
    expect(elementsToNumber(scope({ cabinets: [] }), drawings)).toEqual([]);
  });
});
