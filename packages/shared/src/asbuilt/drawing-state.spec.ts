import { describe, expect, it } from 'vitest';
import {
  allCivil,
  allInstallations,
  approve,
  at,
  between,
  box,
  edit,
  element,
  id,
  line,
  record,
  secondary,
  source,
  tick,
  WHOLE,
} from './__fixtures__/drawing-scene.js';
import { DrawingStateSourceSchema, type DrawingStateSource } from './drawing-state.schemas.js';
import {
  buildDrawingState,
  canFinish,
  civilNotFinished,
  dataEditProblem,
  type ShownStage,
} from './drawing-state.js';
import { drawingLayersOf } from './drawing-layers.js';
import { takesTick } from './drawing-stages.js';

const drawn = (from: DrawingStateSource, name: string) => {
  const found = buildDrawingState(from).elements.get(id(name));
  if (!found) throw new Error(name);
  return found;
};
const path = (from: DrawingStateSource, name: string) => {
  const found = buildDrawingState(from).paths.get(id(name));
  if (!found) throw new Error(name);
  return found;
};
const cabinet = (from: DrawingStateSource) => {
  const found = buildDrawingState(from).cabinets.get('1-4');
  if (!found) throw new Error('cabinet');
  return found;
};
const open = (stage: ShownStage | null): string[] =>
  (stage?.steps ?? []).filter((s) => s.look === 'open').map((s) => s.step);

describe('the As-Built drawing of a cabinet', () => {
  it('the test scene is what the server sends', () => {
    const scene = secondary();
    allCivil(scene);
    allInstallations(scene);
    edit(scene, 'b1', 'cancel');
    expect(DrawingStateSourceSchema.parse(scene)).toEqual(scene);
  });

  it('takes a route as the design drew it, its doubled points and many vertices too', () => {
    // A flattened curve kept in millimetres repeats a point: the drawing is not an edit to refuse.
    const scene = secondary();
    const curve = Array.from({ length: 3000 }, (_, i): [number, number] => [i / 100, 40]);
    scene.elements.push(
      element('doubled', { ways: 7, geometry: line([0, 30], [50, 30], [50, 30], [90, 30]) }),
      element('curve', { ways: 7, geometry: { type: 'LineString', coordinates: curve } }),
    );
    approve(scene, 'doubled', { cancelled: true });
    record(scene, 'curve', 'seven', '10', between([5, 40], [15, 40]));
    expect(DrawingStateSourceSchema.safeParse(scene).error).toBeUndefined();
    expect(drawn(scene, 'curve').strongSpans).toEqual([{ fromM: 5, toM: 15, waiting: false }]);
    expect(drawn(scene, 'doubled').cancelled).toBe('yes');
  });

  it('with nothing recorded everything is faint and every step is open', () => {
    const state = buildDrawingState(secondary());
    expect([...state.elements.values()].some((e) => e.strong || e.waiting)).toBe(false);
    expect([...state.elements.values()].flatMap((e) => e.texts)).toEqual([]);
    expect(open(path(secondary(), 'b1').civil)).toEqual([
      'BUNDLE_LAYING',
      'BUNDLE_DIG',
      'SHARED_DIG',
      'CONNECTOR',
      'SINGLE_LAYING',
      'SINGLE_DIG',
      'END_CAPS',
    ]);
    // Only the last box of a bundle asks for its caps.
    expect(open(path(secondary(), 'b2').civil)).not.toContain('END_CAPS');
    expect(cabinet(secondary()).civil.ready).toBe(false);
  });

  it('the civil of the cabinet is finished by its ways and its base', () => {
    const scene = secondary();
    allCivil(scene);
    for (const name of ['b1', 'b2', 'b3']) {
      expect(path(scene, name).civil).toMatchObject({ finished: true, accepted: true });
      expect(open(path(scene, name).installation)).toEqual(['CABLE', 'BOX']);
    }
    expect(cabinet(scene)).toMatchObject({
      civil: { ready: true, finished: true, holding: [] },
      installation: { ready: false, finished: false },
    });
  });

  it('digging «المسار كله» of a bundle covers the stretch it shares', () => {
    const scene = secondary();
    record(scene, 'B', 'dig', '165', WHOLE);
    // Bundle A draws the shared 60 m: dug there, nothing of A laid.
    expect(drawn(scene, 'A').dugSpans).toEqual([{ fromM: 0, toM: 60, waiting: false }]);
    expect(open(path(scene, 'b1').civil)).not.toContain('SHARED_DIG');
    const left = path(scene, 'b3').civil?.steps.find((s) => s.step === 'BUNDLE_DIG');
    expect(left).toMatchObject({ look: 'open', left: '140.0' });
  });

  it('is «متكامل» when the cable is blown, the box installed and the cabinet ticked', () => {
    const scene = secondary();
    allCivil(scene);
    allInstallations(scene);
    expect(path(scene, 'b1').installation).toMatchObject({ finished: true, accepted: true });
    expect(cabinet(scene).installation).toEqual({ ready: true, finished: true, holding: [] });
  });

  it('installations are never finished before civil', () => {
    const scene = secondary();
    allInstallations(scene);
    expect(open(path(scene, 'b1').installation)).toEqual(['CIVIL']);
    expect(cabinet(scene).installation.ready).toBe(false);
  });

  it('a part fills only where it was marked, and parts add up', () => {
    const scene = secondary();
    record(scene, 'A', 'seven', '50', between([10, 0], [60, 0]));
    record(scene, 'A', 'seven', '90', between([50, 0], [140, 0]));
    expect(drawn(scene, 'A').strongSpans).toEqual([{ fromM: 10, toM: 140, waiting: false }]);
    const left = path(scene, 'b3').civil?.steps.find((s) => s.step === 'BUNDLE_LAYING');
    expect(left).toMatchObject({ look: 'open', left: '70.0' });
  });

  it('digging alone leaves the route faint, with its two ends marked', () => {
    const scene = secondary();
    record(scene, 'A', 'dig', '100', between([0, 0], [100, 0]));
    const a = drawn(scene, 'A');
    expect(a.strong).toBe(false);
    expect(a.dugSpans).toEqual([{ fromM: 0, toM: 100, waiting: false }]);
    expect(a.texts).toEqual([
      { atM: 50, above: ['0.35*0.70'], below: ['As Built 100 م'], plan: ['As Plan 210 م'] },
    ]);
  });

  it('writes the owner’s texts', () => {
    const scene = secondary();
    allCivil(scene);
    allInstallations(scene);
    expect(drawn(scene, 'A').texts).toEqual([
      {
        atM: 100,
        above: ['7 Way * 0.35*0.70'],
        below: ['As Built 210 م'],
        plan: ['As Plan 210 م'],
      },
    ]);
    expect(drawn(scene, 's1').texts).toEqual([
      { atM: 15, above: ['1 Way 31m* 0.35*0.70'], below: [], plan: ['As Plan 30 م'] },
    ]);
    expect(drawn(scene, 'b1').texts).toEqual([
      { atM: null, above: ['ABF 4 Core *495'], below: [], plan: ['As Plan 495 م'] },
    ]);
    expect(drawn(scene, 'cab').items.map((item) => item.main)).toEqual([
      'قاعدة كابينة',
      'كابينه',
      'ODF',
      'مقسم اشارة',
    ]);
  });

  it('each part of a route carries its own digging', () => {
    const scene = secondary();
    record(scene, 'A', 'seven', '186', WHOLE);
    record(scene, 'A', 'dig', '96', between([0, 0], [100, 0]));
    record(scene, 'A', 'micro', '90', between([100, 0], [200, 0]));
    expect(drawn(scene, 'A').texts).toEqual([
      { atM: 50, above: ['7 Way * 0.35*0.70'], below: ['96 م'], plan: [] },
      { atM: 150, above: ['7 Way * Micro Trench'], below: ['90 م'], plan: [] },
      { atM: 100, above: [], below: ['As Built 186 م'], plan: ['As Plan 210 م'] },
    ]);
  });

  it('another bundle type shows the new over the old', () => {
    const scene = secondary();
    record(scene, 'A', 'twelve', '210', WHOLE);
    record(scene, 'A', 'dig', '210', WHOLE);
    expect(drawn(scene, 'A').texts[0]).toMatchObject({
      above: ['12 Way * 0.35*0.70'],
      plan: ['As Plan 7 Way · 210 م'],
    });
  });

  it('pulling is written as such and needs no digging', () => {
    const scene = secondary();
    record(scene, 'A', 'seven', '210', WHOLE, {
      description: 'سحب حزمة مواسير سعة 7 انبوبة داخل المواسير الحالية',
    });
    expect(drawn(scene, 'A').texts[0]?.above).toEqual(['Pulling 7 Way']);
    expect(open(path(scene, 'b3').civil)).not.toContain('BUNDLE_DIG');
  });

  it('a trench shared with another route is a tick', () => {
    const scene = secondary();
    record(scene, 's3', 'single', '11', WHOLE);
    expect(open(path(scene, 'b3').civil)).toContain('SINGLE_DIG');
    tick(scene, 's3', 'civil', { finished: false, sharedDig: true });
    expect(open(path(scene, 'b3').civil)).not.toContain('SINGLE_DIG');
  });

  it('waiting work fills the drawing but never a certificate', () => {
    const scene = secondary();
    allCivil(scene);
    const laid = scene.work.find((w) => w.featureId === id('A'));
    if (laid) laid.status = 'pending';
    expect(drawn(scene, 'A')).toMatchObject({
      waiting: true,
      strongSpans: [{ fromM: 0, toM: 200, waiting: true }],
    });
    expect(path(scene, 'b3').civil).toMatchObject({ finished: true, accepted: false });
    expect(cabinet(scene).civil).toMatchObject({ ready: false, finished: true });
    expect(cabinet(scene).civil.holding).toContainEqual({
      elementId: id('A'),
      step: null,
      left: null,
    });
  });

  it('a line with no part marked is counted in the text, never placed', () => {
    const scene = secondary();
    record(scene, 'A', 'seven', '210', null);
    expect(drawn(scene, 'A')).toMatchObject({ strong: false, builtM: '210' });
    expect(open(path(scene, 'b3').civil)).toContain('BUNDLE_LAYING');
  });

  it('says when a marked point is off the route', () => {
    const scene = secondary();
    record(scene, 'A', 'seven', '20', between([0, 30], [20, 0]));
    expect(drawn(scene, 'A').offRoute).toBe(true);
  });

  it('a split work-order line needs every part of it (ADR-083)', () => {
    const scene = secondary();
    allCivil(scene);
    scene.splitItems.push({ workOrderItemId: id('item-box'), scopes: ['تركيب', 'لحام'] });
    record(scene, 'b1', 'blow', '495');
    record(scene, 'b1', 'box', '1', null, { scope: 'تركيب' });
    expect(open(path(scene, 'b1').installation)).toEqual(['BOX']);
    record(scene, 'b1', 'box', '1', null, { scope: 'لحام' });
    expect(open(path(scene, 'b1').installation)).toEqual([]);
  });

  it('a connector recorded on the bundle stands for its singles', () => {
    const scene = secondary();
    record(scene, 'B', 'connector', '1', WHOLE);
    expect(open(path(scene, 'b1').civil)).toContain('CONNECTOR');
    record(scene, 'B', 'connector', '1', WHOLE);
    expect(open(path(scene, 'b1').civil)).not.toContain('CONNECTOR');
    expect(open(path(scene, 'b2').civil)).not.toContain('CONNECTOR');
  });
});

describe('changes on the design', () => {
  it('a cancelled box stays visible, holds nothing and frees its way: two more caps', () => {
    const scene = secondary();
    allCivil(scene);
    approve(scene, 'b2', { cancelled: true });
    approve(scene, 's2', { cancelled: true });
    scene.work = scene.work.filter((w) => w.featureId !== id('s2'));
    expect(drawn(scene, 'b2')).toMatchObject({ cancelled: 'yes', strong: false, civil: null });
    const caps = path(scene, 'b1').civil?.steps.find((s) => s.step === 'END_CAPS');
    expect(caps).toMatchObject({ look: 'open', left: '2' });
    record(scene, 'B', 'caps', '2', WHOLE);
    expect(cabinet(scene).civil.ready).toBe(true);
  });

  it('a waiting cancel shows at once and holds the certificate until it is reviewed', () => {
    const scene = secondary();
    allCivil(scene);
    edit(scene, 'b2', 'cancel');
    expect(drawn(scene, 'b2')).toMatchObject({ cancelled: 'waiting', waiting: true });
    expect(cabinet(scene).civil.holding.map((h) => h.elementId)).toContain(id('b2'));
  });

  it('a رينج is civil only and keeps its way', () => {
    const scene = secondary();
    allCivil(scene);
    allInstallations(scene);
    scene.work = scene.work.filter((w) => w.featureId !== id('b2'));
    expect(cabinet(scene).installation.ready).toBe(false);
    approve(scene, 'b2', { convertedTo: 'ring' });
    expect(drawn(scene, 'b2')).toMatchObject({ type: 'ring', strong: true, installation: null });
    expect(cabinet(scene)).toMatchObject({
      civil: { ready: true },
      installation: { ready: true },
    });
  });

  it('a changed number and type show the old ones beside them', () => {
    const scene = secondary();
    scene.elements.push(
      element('room', { type: 'hhi', code: 'CH01', kind: 'HH-I', geometry: at(500, 500) }),
    );
    approve(scene, 'room', { changes: { code: 'CH07', kind: 'HH-II', status: 'existing' } });
    expect(drawn(scene, 'room')).toMatchObject({
      code: 'CH07',
      planCode: 'CH01',
      kind: 'HH-II',
      planKind: 'HH-I',
      status: 'existing',
      planStatus: 'new',
    });
    scene.numbers.push({ featureId: id('b1'), code: '1-4/9' });
    expect(drawn(scene, 'b1')).toMatchObject({ code: '1-4/9', planCode: '1-4/1' });
  });

  it('parts are placed again on the shape the route has now', () => {
    const scene = secondary();
    record(scene, 'A', 'seven', '40', between([0, 0], [40, 0]));
    approve(scene, 'A', {
      geometry: line([0, 0], [0, -1], [200, -1]),
      geometryVersion: 1,
    });
    const a = drawn(scene, 'A');
    expect(a.planGeometry).toEqual(line([0, 0], [200, 0]));
    expect(a.offRoute).toBe(false);
    expect(a.strongSpans).toEqual([{ fromM: 0, toM: 41, waiting: false }]);
  });

  it('a new box takes work at once; it counts for a certificate when the box is accepted', () => {
    const scene = secondary();
    allCivil(scene);
    scene.elements.push(
      { ...box('b9', '9', 141, 20), origin: 'added', pendingAdd: true },
      element('s9', {
        origin: 'added',
        pendingAdd: true,
        ways: 1,
        geometry: line([120, 0], [120, 20], [140, 20]),
      }),
    );
    record(scene, 's9', 'single', '40', WHOLE, { status: 'pending' });
    expect(path(scene, 'b9').bundleId).toBe(id('A'));
    expect(open(path(scene, 'b9').civil)).toEqual(['CONNECTOR', 'SINGLE_DIG']);
    expect(cabinet(scene).civil.ready).toBe(false);
  });

  it('work on an element the new design no longer has holds its cabinet', () => {
    const scene = secondary();
    allCivil(scene);
    scene.elements.push(element('old', { removed: true, geometry: line([0, 9], [50, 9]) }));
    record(scene, 'old', 'dig', '50', WHOLE);
    expect(cabinet(scene).civil.holding).toEqual([
      { elementId: id('old'), step: 'REMOVED_ELEMENT', left: null },
    ]);
    // The flag of the work itself is FEATURE_REMOVED, not «the civil is not finished».
    expect(civilNotFinished(buildDrawingState(scene), id('old'))).toBe(false);
  });
});

describe('the elements of a General', () => {
  const general = (): DrawingStateSource =>
    source('general', [
      element('g1', { cabinet: null, ways: 7, geometry: line([0, 0], [400, 0]), lengthM: '400' }),
      element('old', { cabinet: null, status: 'existing', geometry: line([0, 50], [90, 50]) }),
      element('room', { cabinet: null, type: 'hhi', code: 'CH01', geometry: at(400, 0) }),
      element('joint', { cabinet: null, type: 'joint', geometry: at(400, 2) }),
    ]);

  it('a route is finished by the supervisor’s tick, whatever its length', () => {
    const scene = general();
    expect(open(drawn(scene, 'g1').civil)).toEqual(['LAYING', 'TICK_CIVIL']);
    record(scene, 'g1', 'seven', '300', WHOLE);
    record(scene, 'g1', 'dig', '300', WHOLE);
    expect(open(drawn(scene, 'g1').civil)).toEqual(['TICK_CIVIL']);
    tick(scene, 'g1', 'civil');
    expect(drawn(scene, 'g1')).toMatchObject({
      builtM: '300',
      planM: '400',
      civil: { finished: true, accepted: true },
      installation: { finished: false },
    });
    expect(drawn(scene, 'g1').texts[0]).toMatchObject({
      below: ['As Built 300 م'],
      plan: ['As Plan 400 م'],
    });
    record(scene, 'g1', 'blow', '520', WHOLE);
    tick(scene, 'g1', 'installation');
    expect(drawn(scene, 'g1').installation).toMatchObject({ finished: true, accepted: true });
    expect(drawn(scene, 'g1').texts[0]?.above).toEqual(['7 Way * 0.35*0.70', 'ABF 4 Core *520']);
  });

  it('an existing route has no civil; a cable pulled in existing pipes neither', () => {
    const scene = general();
    expect(drawn(scene, 'old')).toMatchObject({ civil: null, strong: true });
    record(scene, 'g1', 'fibre', '520', WHOLE);
    expect(drawn(scene, 'g1')).toMatchObject({ civil: null, strong: true });
    expect(open(drawn(scene, 'g1').installation)).toEqual(['TICK_INSTALLATION']);
  });

  it('what is added to an existing cabinet or route is finished by the tick alone', () => {
    const scene = general();
    scene.elements.push(
      element('cab-old', {
        cabinet: null,
        type: 'cabinet',
        status: 'existing',
        geometry: at(0, 9),
      }),
    );
    expect(drawn(scene, 'cab-old')).toMatchObject({ civil: null, installation: null });
    record(scene, 'cab-old', 'splitter', '1');
    expect(drawn(scene, 'cab-old').civil).toBeNull();
    expect(open(drawn(scene, 'cab-old').installation)).toEqual(['TICK_INSTALLATION']);
    tick(scene, 'cab-old', 'installation');
    expect(drawn(scene, 'cab-old').installation).toMatchObject({ finished: true, accepted: true });
    record(scene, 'old', 'splice', '1');
    expect(open(drawn(scene, 'old').installation)).toEqual(['TICK_INSTALLATION']);
  });

  it('a room by its tick, a joint by its line', () => {
    const scene = general();
    record(scene, 'room', 'room', '1');
    expect(open(drawn(scene, 'room').civil)).toEqual(['TICK_CIVIL']);
    tick(scene, 'room', 'civil');
    expect(drawn(scene, 'room').civil).toMatchObject({ accepted: true });
    expect(open(drawn(scene, 'joint').installation)).toEqual(['WORK']);
    record(scene, 'joint', 'splice', '1');
    expect(drawn(scene, 'joint')).toMatchObject({ strong: true, installation: { accepted: true } });
  });

  it('a box or a joint that is there already waits for nothing', () => {
    const scene = general();
    for (const [name, type] of [
      ['box-old', 'box'],
      ['joint-old', 'joint'],
    ] as const) {
      scene.elements.push(
        element(name, { cabinet: null, type, status: 'existing', geometry: at(50, 9) }),
      );
      record(scene, name, 'fibre', '1');
      expect(drawn(scene, name).installation).toBeNull();
    }
  });

  it('only what `takesTick` names is ever asked for a tick', () => {
    const scene = general();
    for (const name of ['g1', 'room', 'joint', 'old']) {
      record(scene, name, 'splice', '1');
      const { type, civil, installation } = drawn(scene, name);
      for (const [stage, shown] of [
        ['civil', civil],
        ['installation', installation],
      ] as const) {
        const asked = (shown?.steps ?? []).some(({ step }) => step.startsWith('TICK_'));
        if (asked) expect(takesTick(type, stage)).toBe(true);
      }
    }
    expect(takesTick('box', 'installation')).toBe(false);
    expect(takesTick('cabinet', 'civil')).toBe(false);
  });

  it('a crossing and the concrete layer are written at their place', () => {
    const scene = general();
    record(scene, 'g1', 'concrete', '5', between([100, 0], [140, 0]));
    record(scene, 'g1', 'hdd', '20', between([200, 0], [220, 0]));
    expect(drawn(scene, 'g1').items.map(({ main, atM }) => [main, atM])).toEqual([
      ['طبقة خرسانية', 120],
      ['تخطيات', 210],
    ]);
  });
});

describe('what is asked before writing', () => {
  it('installations before civil are told, wherever on the way they are recorded', () => {
    const from = secondary();
    const open = buildDrawingState(from);
    for (const name of ['b1', 's1', 'cab']) expect(civilNotFinished(open, id(name))).toBe(true);
    allCivil(from);
    const done = buildDrawingState(from);
    for (const name of ['b1', 's1', 'cab']) expect(civilNotFinished(done, id(name))).toBe(false);
  });

  it('«خلص» waits for everything but itself', () => {
    const from = secondary();
    expect(canFinish(buildDrawingState(from), id('cab'), 'installation')).toBe(false);
    allCivil(from);
    record(from, 'cab', 'body', '1');
    record(from, 'cab', 'odf', '1');
    expect(canFinish(buildDrawingState(from), id('cab'), 'installation')).toBe(false);
    record(from, 'cab', 'splitter', '3');
    expect(canFinish(buildDrawingState(from), id('cab'), 'installation')).toBe(true);
    // A box is finished by its recorded lines: there is nothing to tick.
    allInstallations(from);
    expect(canFinish(buildDrawingState(from), id('b1'), 'installation')).toBe(false);
  });

  it('refuses to cancel what has work and to make a رينج of an installed box', () => {
    const from = secondary();
    const problem = (name: string, edit: Parameters<typeof dataEditProblem>[2]) =>
      dataEditProblem(buildDrawingState(from), id(name), edit);
    expect(problem('b1', { kind: 'cancel' })).toBeNull();
    expect(problem('b1', { kind: 'convert', convertTo: 'ring' })).toBeNull();
    expect(problem('b1', { kind: 'convert', convertTo: 'box' })).toBe('CONVERT_NOT_ALLOWED');
    expect(problem('A', { kind: 'convert', convertTo: 'ring' })).toBe('CONVERT_NOT_ALLOWED');
    record(from, 's1', 'single', '30', WHOLE);
    expect(problem('s1', { kind: 'cancel' })).toBe('ELEMENT_HAS_WORK');
    // The single is laid: civil only, so the box may still become a رينج.
    expect(problem('b1', { kind: 'convert', convertTo: 'ring' })).toBeNull();
    record(from, 's1', 'blow', '495', WHOLE, { status: 'pending' });
    expect(problem('b1', { kind: 'convert', convertTo: 'ring' })).toBe('BOX_HAS_INSTALLATIONS');
    approve(from, 'b2', { cancelled: true });
    expect(problem('b2', { kind: 'change' })).toBe('ELEMENT_CANCELLED');
    expect(problem('b2', { kind: 'restore' })).toBeNull();
  });

  it('the label a new element came with is already its code', () => {
    const from = secondary();
    from.elements.push({ ...box('b9', '14', 60, 60), origin: 'added' });
    approve(from, 'b9', { geometryVersion: 1, labelVersion: 1, label: '14', dataVersion: 0 });
    expect(drawn(from, 'b9').code).toBe('1-4/14');
    from.approved.pop();
    approve(from, 'b9', { geometryVersion: 1, labelVersion: 2, label: '15', dataVersion: 0 });
    expect(drawn(from, 'b9').code).toBe('15');
  });

  it('reads the layers a new element may be put on from the frozen mapping', () => {
    expect(
      drawingLayersOf([
        { source: 'layer', layer: '7WAY', target: 'route', ways: 7 },
        { source: 'layer', layer: 'BOX', target: 'box', status: 'existing' },
        { source: 'layer', layer: 'ZONE', target: 'zone' },
        { source: 'block', block: 'CAB', target: 'cabinet', role: 'sub' },
      ]),
    ).toEqual([
      { layer: '7WAY', type: 'route', ways: 7, kind: null, status: 'new' },
      { layer: 'BOX', type: 'box', ways: null, kind: null, status: 'existing' },
    ]);
  });
});
