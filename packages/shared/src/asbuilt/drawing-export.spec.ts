import { describe, expect, it } from 'vitest';
import type { MappingRule } from '../cad/cad-mapping.schemas.js';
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
  WHOLE,
} from './__fixtures__/drawing-scene.js';
import { buildAsBuiltExport, buildCertificateExport } from './drawing-export.js';
import { DrawingExportModelSchema, type DrawingExportModel } from './drawing-export.schemas.js';
import type { DrawingElement, DrawingStateSource } from './drawing-state.schemas.js';

const MAPPING: MappingRule[] = [
  { source: 'layer', layer: 'DUCT 7', target: 'route', ways: 7 },
  { source: 'layer', layer: 'SINGLE', target: 'route', ways: 1 },
  { source: 'layer', layer: 'BOX', target: 'box' },
  { source: 'layer', layer: 'CABINA', target: 'cabinet', role: 'new' },
  { source: 'layer', layer: 'CONN', target: 'connector_mark' },
  { source: 'layer', layer: 'TEXT', target: 'label' },
  { source: 'layer', layer: 'ROADS', target: 'background' },
  { source: 'block', block: 'BOX-B', target: 'box' },
] as MappingRule[];

const layerOf = ({ type, ways }: DrawingElement): string =>
  type === 'route' ? (ways === 1 ? 'SINGLE' : 'DUCT 7') : type === 'cabinet' ? 'CABINA' : 'BOX';

/** The cabinet as the drawing has it: handles named after the elements, texts by their role. */
function drawn(from: DrawingStateSource = secondary()): DrawingStateSource {
  const names = new Map(
    ['cab', 'A', 'B', 's1', 's2', 's3', 'b1', 'b2', 'b3', 'far', 'c2'].map((name) => [
      id(name),
      name,
    ]),
  );
  return {
    ...from,
    elements: from.elements.map((base) => {
      const name = names.get(base.id) ?? '?';
      const roles: DrawingElement['textRoles'] =
        base.type === 'box'
          ? {
              box_cabinet: [`${name}-cab`],
              box_number: [`${name}-no`],
              box_cable_type: [`${name}-type`],
              box_cable_length: [`${name}-len`],
            }
          : base.type === 'cabinet'
            ? { cabinet_info: [`${name}-info`] }
            : (base.ways ?? 0) > 1
              ? { bundle_label: [`${name}-label`], bundle_spare: [`${name}-sp`] }
              : {};
      return {
        ...base,
        layer: layerOf(base),
        spares: base.id === id('A') ? 6 : base.id === id('B') ? 5 : null,
        handles: [`${name}`],
        textRoles: roles,
        textHandles: Object.values(roles).flat(),
      };
    }),
  };
}

const finished = (): DrawingStateSource => {
  const from = drawn();
  allCivil(from);
  allInstallations(from);
  return from;
};
const certificate = (from: DrawingStateSource, part: 'civil' | 'installation' | 'both' = 'both') =>
  buildCertificateExport(from, MAPPING, {
    cabinets: [{ cabinetName: '1-4', part }],
    elements: [],
  }) as DrawingExportModel;

const textsOf = (model: DrawingExportModel, name: string) =>
  model.texts.filter((text) => text.elementId === id(name)).map((text) => text.lines);
const placesOf = (model: DrawingExportModel, name: string) =>
  model.texts.filter((text) => text.elementId === id(name)).map((text) => text.replaces);
const marksOf = (model: DrawingExportModel) =>
  model.marks.map(({ kind, at: place, look, layer }) => [kind, place, look, layer]);

describe('the drawing of a certificate', () => {
  it('is a model the worker accepts', () => {
    expect(DrawingExportModelSchema.parse(certificate(finished()))).toEqual(
      certificate(finished()),
    );
  });

  it('takes corrected texts, elements with no layer and very long names', () => {
    const from = finished();
    const corrected = `FIX-${id('b1')}`;
    from.elements = from.elements.map((base) =>
      base.id === id('b1')
        ? { ...base, layer: '', handles: [corrected], code: `1-4/${'9'.repeat(400)}` }
        : base,
    );
    const model = certificate(from);
    expect(DrawingExportModelSchema.safeParse(model).error).toBeUndefined();
  });

  it('has the executed values alone, in the places of the design', () => {
    const model = certificate(finished());
    // Bundle: type and digging, then the length.
    expect(textsOf(model, 'B')).toEqual([['7 Way * 0.35*0.70', '165m']]);
    expect(placesOf(model, 'B')).toEqual([['B-label']]);
    // The box carries its single and its cable where the design wrote the planned cable.
    expect(textsOf(model, 'b1')).toEqual([['1 Way 31m* 0.35*0.70', 'ABF 4 Core *495']]);
    expect(placesOf(model, 'b1')).toEqual([['b1-type', 'b1-len']]);
    expect(textsOf(model, 's1')).toEqual([]);
    const all = model.texts.flatMap((text) => text.lines).join('|');
    expect(all).not.toMatch(/As (Plan|Built)/);
    // Latin and digits only: the client's fonts may have no Arabic.
    expect(all).not.toMatch(/[\u0600-\u06ff]/);
  });

  it('keeps the drawing itself: symbols, spare texts, cabinet names and unchanged numbers', () => {
    const model = certificate(finished());
    expect(model.keep).toEqual(
      expect.arrayContaining(['cab', 'cab-info', 'A', 'B', 's1', 'b1', 'b1-cab', 'b1-no', 'A-sp']),
    );
    expect([model.lines, model.symbols, model.faint, model.counts]).toEqual([[], [], [], []]);
    expect(model.clearLayers).toEqual(['DUCT 7', 'SINGLE', 'BOX', 'CABINA', 'CONN', 'TEXT']);
    // The marks of the design go with their layer; a dot stands where each single leaves.
    expect(marksOf(model)).toEqual([
      ['connector', [60, 100], 'strong', 'CONN'],
      ['connector', [60, 40], 'strong', 'CONN'],
      ['connector', [200, 0], 'strong', 'CONN'],
    ]);
  });

  it('civil only: boxes and cabinet faint, no fibre', () => {
    const from = drawn();
    allCivil(from);
    const model = certificate(from, 'civil');
    expect(model.faint).toEqual(['cab', 'b1', 'b2', 'b3']);
    expect(textsOf(model, 'b1')).toEqual([['1 Way 31m* 0.35*0.70']]);
    expect(model.remove).toEqual(expect.arrayContaining(['b1-type', 'b1-len']));
    expect(model.texts.flatMap((text) => text.lines).join()).not.toContain('ABF');
  });

  it('an existing cabinet is there even in a civil certificate', () => {
    const from = drawn();
    allCivil(from);
    const cab = from.elements.find((base) => base.id === id('cab')) as DrawingElement;
    cab.status = 'existing';
    expect(certificate(from, 'civil').faint).toEqual(['b1', 'b2', 'b3']);
  });

  it('writes each digging on its own part, and the totals where the design had its label', () => {
    const from = drawn();
    record(from, 'A', 'seven', '210', WHOLE);
    record(from, 'A', 'dig', '80', between([0, 0], [80, 0]));
    record(from, 'A', 'micro', '120', between([80, 0], [200, 0]));
    const model = certificate(from);
    expect(textsOf(model, 'A')).toEqual([
      ['7 Way * 0.35*0.70', '80m'],
      ['7 Way * Micro Trench', '120m'],
      ['7 Way', '210m'],
    ]);
    expect(placesOf(model, 'A')).toEqual([[], [], ['A-label']]);
    expect(model.texts[0]).toMatchObject({ at: [40, 0], angleRad: 0, beside: false });
  });

  it('gives the new number to the number text alone', () => {
    const from = finished();
    from.numbers.push(
      { featureId: id('b3'), code: '1-4/1' },
      { featureId: id('b1'), code: '1-4/1' },
    );
    const model = certificate(from);
    expect(textsOf(model, 'b3')[0]).toEqual(['1']);
    expect(placesOf(model, 'b3')[0]).toEqual(['b3-no']);
    expect(model.keep).toContain('b3-cab');
    // The same number as the design: its own text stays.
    expect(textsOf(model, 'b1')).toHaveLength(1);
  });

  it('without text roles the box is written again whole', () => {
    const from = finished();
    const b1 = from.elements.find((base) => base.id === id('b1')) as DrawingElement;
    delete b1.textRoles;
    const model = certificate(from);
    expect(textsOf(model, 'b1')).toEqual([['1-4/1', '1 Way 31m* 0.35*0.70', 'ABF 4 Core *495']]);
    expect(placesOf(model, 'b1')).toEqual([['b1-cab', 'b1-no', 'b1-type', 'b1-len']]);
  });

  it('a cancelled box, its single and other cabinets are not in it; the spares are counted again', () => {
    const from = drawn(
      ((scene) => ({
        ...scene,
        elements: [
          ...scene.elements,
          element('far', { type: 'box', code: '1-5/1', cabinet: '1-5', geometry: at(500, 0) }),
        ],
      }))(secondary()),
    );
    allCivil(from);
    approve(from, 'b2', { cancelled: true });
    approve(from, 's2', { cancelled: true });
    const model = certificate(from);
    for (const gone of ['b2', 's2', 'far']) {
      expect(model.remove).toContain(gone);
      expect(model.keep).not.toContain(gone);
    }
    // Two boxes were on B: one way more is spare.
    expect(model.counts).toEqual([{ handle: 'B-sp', was: 5, now: 6 }]);
    expect(model.marks.map((mark) => mark.elementId)).not.toContain(id('s2'));
  });

  describe('a spare text the reading hung on the single at the end of the bundle', () => {
    /** «SP5» of B stands by the connector of s2, so the drawing's reading has it on s2. */
    const hungOnSingle = (): DrawingStateSource => {
      const from = drawn();
      from.elements = from.elements.map((base) =>
        base.id === id('B')
          ? {
              ...base,
              spares: null,
              textRoles: { bundle_label: ['B-label'] },
              textHandles: ['B-label'],
            }
          : base.id === id('s2')
            ? { ...base, spares: 5, textRoles: { bundle_spare: ['B-sp'] }, textHandles: ['B-sp'] }
            : base,
      );
      return from;
    };

    it('still counts the ways of the bundle, never those of the single', () => {
      const from = hungOnSingle();
      allCivil(from);
      const model = certificate(from);
      expect(model.counts).toEqual([]);
      expect(model.keep).toContain('B-sp');
      expect(buildAsBuiltExport(from, MAPPING).counts).toEqual([]);
    });

    it('stays, counted again, when that single is cancelled with its box', () => {
      const from = hungOnSingle();
      allCivil(from);
      approve(from, 'b2', { cancelled: true });
      approve(from, 's2', { cancelled: true });
      const model = certificate(from);
      expect(model.counts).toEqual([{ handle: 'B-sp', was: 5, now: 6 }]);
      expect(model.keep).toContain('B-sp');
      expect(model.remove).not.toContain('B-sp');
      expect(model.remove).toContain('s2');
      const whole = buildAsBuiltExport(from, MAPPING);
      expect(whole.counts).toEqual([{ handle: 'B-sp', was: 5, now: 6 }]);
      expect(whole.faint).not.toContain('B-sp');
    });

    it('does not change with a box that moved away from its single', () => {
      const from = hungOnSingle();
      approve(from, 'b2', { geometry: at(95, 90), geometryVersion: 1 });
      expect(buildAsBuiltExport(from, MAPPING).counts).toEqual([]);
    });

    it('leaves two texts of one route as they are: nothing says which one changed', () => {
      const from = hungOnSingle();
      const s2 = from.elements.find((base) => base.id === id('s2')) as DrawingElement;
      s2.textRoles = { bundle_spare: ['B-sp', 'other-sp'] };
      s2.textHandles = ['B-sp', 'other-sp'];
      allCivil(from);
      approve(from, 'b2', { cancelled: true });
      approve(from, 's2', { cancelled: true });
      expect(certificate(from).counts).toEqual([]);
      expect(certificate(from).keep).toEqual(expect.arrayContaining(['B-sp', 'other-sp']));
    });
  });

  it('a moved box is copied to its new place with its texts, an added one like the others', () => {
    const from = drawn();
    from.elements.push(box('new', '4', 60, 45), {
      ...element('sn', { ways: 1, layer: 'SINGLE', geometry: line([60, 50], [60, 45]) }),
      origin: 'added',
    });
    const added = from.elements.at(-2) as DrawingElement;
    Object.assign(added, { origin: 'added', layer: 'BOX' });
    approve(from, 'b2', { geometry: at(85, 45), geometryVersion: 1 });
    const model = certificate(from);
    const symbols = model.symbols.map(({ elementId, copyOf, at: place, look }) => [
      elementId,
      copyOf?.handles,
      copyOf?.at,
      place,
      look,
    ]);
    expect(symbols).toEqual([
      [id('b2'), ['b2'], [81, 40], [85, 45], 'strong'],
      [id('new'), ['b1'], [91, 100], [60, 45], 'strong'],
    ]);
    expect(model.remove).toEqual(
      expect.arrayContaining(['b2', 'b2-cab', 'b2-no', 'b2-type', 'b2-len']),
    );
    expect(textsOf(model, 'b2')[0]?.[0]).toBe('1-4/2');
    expect(model.texts.find((text) => text.elementId === id('new'))).toMatchObject({
      lines: ['1-4/4'],
      replaces: [],
      like: 'b1-cab',
      beside: true,
    });
    expect(model.lines).toEqual([
      expect.objectContaining({ elementId: id('sn'), layer: 'SINGLE', like: 's1', look: 'strong' }),
    ]);
  });

  it('a رينج is the T end of its single with a number of its own', () => {
    const from = finished();
    approve(from, 'b2', { convertedTo: 'ring' });
    from.numbers.push({ featureId: id('b2'), code: 'R1' });
    const model = certificate(from);
    expect(model.remove).toContain('b2');
    expect(model.symbols).toEqual([]);
    expect(model.marks.find((mark) => mark.kind === 'ring')).toMatchObject({
      elementId: id('b2'),
      layer: 'SINGLE',
      like: 's2',
      at: [81, 40],
      angleRad: 0,
      look: 'strong',
    });
    expect(textsOf(model, 'b2')[0]).toEqual(['R1']);
  });

  it('takes what is accepted only', () => {
    const from = finished();
    record(from, 'b1', 'blow', '99', null, { status: 'pending' });
    edit(from, 'b3', 'move', { geometry: at(0, 0) });
    expect(certificate(from)).toEqual(certificate(finished()));
  });

  it('a General gives the elements picked; nothing picked on a drawing is no drawing', () => {
    const general = source('general', [
      element('g1', { layer: 'CABLE', kind: '144', cabinet: null, handles: ['g1'] }),
      element('g2', { layer: 'CABLE', cabinet: null, handles: ['g2'], textHandles: ['g2-t'] }),
    ]);
    record(general, 'g1', 'dig', '30', WHOLE);
    const picked = buildCertificateExport(general, [], {
      cabinets: [],
      elements: [{ featureId: id('g1'), part: 'civil' }],
    });
    expect(picked).toMatchObject({ keep: ['g1'], remove: ['g2', 'g2-t'] });
    expect(
      buildCertificateExport(general, [], {
        cabinets: [{ cabinetName: '1-4', part: 'both' }],
        elements: [],
      }),
    ).toBeNull();
  });
});

describe('the As-Built drawing as a file', () => {
  it('with nothing recorded is the whole design, faint', () => {
    const model = buildAsBuiltExport(drawn(), MAPPING);
    expect(model.clearLayers).toEqual([]);
    expect(model.remove).toEqual([]);
    expect(model.faint).toEqual(expect.arrayContaining(['A', 'A-label', 'b1', 'b1-no', 'cab']));
    expect([model.lines, model.symbols, model.marks, model.texts]).toEqual([[], [], [], []]);
    expect(model.stats).toEqual({ designFeatures: 9, editedFeatures: 0, addedFeatures: 0 });
  });

  it('fills with the executed parts; a route executed whole is the original itself', () => {
    const from = drawn();
    record(from, 'A', 'seven', '41', between([0, 0], [40, 0]));
    record(from, 'B', 'seven', '165', WHOLE);
    record(from, 'b1', 'box', '1');
    const model = buildAsBuiltExport(from, MAPPING);
    expect(model.lines).toEqual([
      expect.objectContaining({
        elementId: id('A'),
        like: 'A',
        points: [
          [0, 0],
          [40, 0],
        ],
        look: 'strong',
      }),
    ]);
    expect(model.faint).toContain('A');
    expect(model.faint).not.toContain('B');
    expect(model.faint).not.toContain('b1');
    expect(textsOf(model, 'A')).toEqual([['7 Way', 'As Built 41m', 'As Plan 210m']]);
    expect(placesOf(model, 'A')).toEqual([['A-label']]);
  });

  it('marks what was cancelled and shows a moved box at both places', () => {
    const from = drawn();
    approve(from, 'b2', { cancelled: true });
    approve(from, 's2', { cancelled: true });
    approve(from, 'b3', { geometry: at(210, 20), geometryVersion: 1 });
    const model = buildAsBuiltExport(from, MAPPING);
    expect(marksOf(model)).toEqual(
      expect.arrayContaining([
        ['cancelled', [81, 40], 'cancelled', 'ASBUILT_CANCELLED'],
        ['cancelled', [70, 40], 'cancelled', 'ASBUILT_CANCELLED'],
      ]),
    );
    expect(model.lines).toEqual([
      expect.objectContaining({
        elementId: id('s2'),
        layer: 'ASBUILT_CANCELLED',
        look: 'cancelled',
      }),
    ]);
    // Its own texts stay, faint.
    expect(model.faint).toEqual(expect.arrayContaining(['b2', 'b2-no']));
    expect(textsOf(model, 'b2')).toEqual([]);
    expect(model.symbols.map(({ at: place, look, layer }) => [place, look, layer])).toEqual([
      [[200, 11], 'plan', 'ASBUILT_PLAN'],
      [[210, 20], 'faint', 'BOX'],
    ]);
    expect(model.remove).toEqual(expect.arrayContaining(['b3', 'b3-no']));
    expect(model.stats).toMatchObject({ editedFeatures: 3 });
  });

  it('leaves out what is still in review', () => {
    const from = drawn();
    record(from, 'A', 'seven', '41', between([0, 0], [40, 0]), { status: 'pending' });
    edit(from, 'b1', 'cancel');
    from.elements.push({ ...box('late', '9', 5, 5), origin: 'added', pendingAdd: true });
    expect(buildAsBuiltExport(from, MAPPING)).toEqual(buildAsBuiltExport(drawn(), MAPPING));
  });
});
