import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  type MaterialKind,
  type MaterialSpecs,
  type OdfPortRange,
} from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import {
  buildCrossConnection,
  sheetValues,
  type BoxFact,
  type CabinetFacts,
  type LineFact,
  type MaterialFact,
} from './cross-connection.js';

const material = (
  kind: MaterialKind,
  specs: MaterialSpecs,
  quantity = '1',
  extra: Partial<MaterialFact> = {},
): MaterialFact => ({
  kind,
  specs,
  quantity,
  drumStart: null,
  drumEnd: null,
  bundleNo: null,
  tubeColour: null,
  address: null,
  ...extra,
});

let clock = 0;
const line = (
  main: string,
  materials: MaterialFact[] = [],
  extra: Partial<LineFact> = {},
): LineFact => {
  clock += 1;
  const stamp = String(clock).padStart(2, '0');
  return {
    main,
    status: 'approved',
    workDate: `2026-11-${stamp}`,
    receivedAt: `2026-11-${stamp}T10:00:00.000Z`,
    decidedAt: `2026-12-01T10:${stamp}:00.000Z`,
    comment: null,
    gps: { lat: 30.1, lng: 31.2 },
    materials,
    recordsPorts: main === BOX_MAIN_GROUP,
    installsBox: main === BOX_MAIN_GROUP,
    odfPorts: [],
    ...extra,
  };
};

const BOX_MATERIAL = material('box', { capacity: '8', splitter: '4' }, '1', {
  bundleNo: 1,
  tubeColour: 'blue',
});
const CABLE4 = material('abf', { cores: '4' }, '300');

const box = (n: number | string | null, lines: LineFact[]): BoxFact => ({
  featureId: `box-${String(n)}`,
  name: `Box ${String(n)}`,
  number: n === null ? null : String(n),
  lines,
});
/** TEST DATA: 4 ports a box, 3 boxes a cassette, in box order (the pattern of the owner's file). */
const portsOf = (n: number): OdfPortRange[] => {
  const from = ((n - 1) % 3) * 4 + 1;
  return [{ odf: 2, cassette: Math.ceil(n / 3), from, to: from + 3 }];
};
const fullBox = (n: number): BoxFact =>
  box(n, [
    line(BOX_MAIN_GROUP, [BOX_MATERIAL], { odfPorts: portsOf(n) }),
    line(BLOWING_MAIN_GROUP, [CABLE4]),
  ]);

const facts = (boxes: BoxFact[], extra: Partial<CabinetFacts> = {}): CabinetFacts => ({
  siteId: 's1',
  siteName: 'Site 1',
  cabinetKey: 'CAB1',
  cabinetName: 'Cab 1',
  boxes,
  cabinetLines: [
    line('كابينه', [], {}),
    line('مقسم اشارة', [material('cabinet_splitter', { splitter: '8' }, '3')]),
    line('ODF', [material('odf', { cores: '12' }), material('odf', { cores: '144' })]),
  ],
  elementLines: [
    line('بنادل', [material('bundle', { ways: '12', size: '7/3.5' }, '275', { bundleNo: 1 })]),
  ],
  routes: [
    {
      featureId: 'r1',
      lines: [
        line(BLOWING_MAIN_GROUP, [
          material('abf', { cores: '12' }, '950', { drumStart: '4000', drumEnd: '3050' }),
        ]),
        line('بنادل', [material('bundle', { ways: '24', size: '7/3.5' }, '900', { bundleNo: 7 })]),
      ],
    },
  ],
  ...extra,
});

const reasons = (sheet: ReturnType<typeof buildCrossConnection>) =>
  sheet.missing.map((m) => `${m.boxName ?? '-'}:${m.field}:${m.reason}`);

describe('buildCrossConnection', () => {
  it('matches the sequence table: 20 boxes, 3 LGX 1:8, 4-core cables', () => {
    const sheet = buildCrossConnection(
      facts(Array.from({ length: 20 }, (_, i) => fullBox(20 - i))),
    );
    expect(sheet.boxes.map((b) => b.number)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    const row = (n: number) => sheet.boxes[n - 1];
    expect(row(1)).toMatchObject({
      lgxNo: 1,
      lgxPort: 1,
      passiveOdfPort: 1,
      odf1Cassette: 'ODF1/C1',
      odf1Port: 1,
      lgxCapacity: '1:8',
      odf2Cassette: 'ODF2/C1',
      odf2Port: 1,
      odf2Connection: '1-4',
      type: '8 core + splitter 1:4',
      capacity: 4,
    });
    expect(row(3)).toMatchObject({ odf2Cassette: 'ODF2/C1', odf2Port: 9, odf2Connection: '9-12' });
    expect(row(4)).toMatchObject({ odf2Cassette: 'ODF2/C2', odf2Port: 1 });
    expect(row(8)).toMatchObject({ lgxNo: 1, lgxPort: 8, odf1Port: 1 });
    expect(row(9)).toMatchObject({ lgxNo: 2, lgxPort: 1, odf1Port: 2 });
    expect(row(17)).toMatchObject({ lgxNo: 3, lgxPort: 1, odf1Port: 3 });
    expect(row(20)).toMatchObject({ odf2Cassette: 'ODF2/C7', odf2Port: 5, odf2Connection: '5-8' });
    expect(row(1)?.cable).toEqual({ cores: 4, length: '300', start: null, end: null });
    expect(row(1)?.bundle).toMatchObject({ no: 1, type: '1×12way 7/3.5', length: '275' });
    expect(row(1)?.tubeColour).toBe('blue');
    expect(sheet.cabinet).toMatchObject({
      boxCount: 20,
      lgx: '3 × 1:8',
      odf1Cassette: 'ODF1/C1',
      odf1Capacity: 12,
      odf2Capacity: 144,
      connection: '1:12',
      feeder: { cores: 12, length: '950', start: '4000', end: '3050' },
      feederBundle: { no: 7, type: '1×24way 7/3.5', length: '900' },
      lat: 30.1,
      lng: 31.2,
    });
    expect(sheet.missing).toEqual([]);
  });

  it('reports pending, returned with the reviewer comment, and rejected', () => {
    const pending = box(1, [line(BOX_MAIN_GROUP, [], { status: 'pending' })]);
    const returned = box(2, [
      line(BOX_MAIN_GROUP, [], { status: 'returned', comment: 'wrong box' }),
      line(BOX_MAIN_GROUP, [], { status: 'pending' }),
      line(BOX_MAIN_GROUP, [], { status: 'returned', comment: 'wrong box' }),
    ]);
    const rejected = box(3, [line(BOX_MAIN_GROUP, [], { status: 'rejected', comment: 'no' })]);
    const sheet = buildCrossConnection(facts([pending, returned, rejected]));
    const of = (name: string, field: string) =>
      sheet.missing.find((m) => m.boxName === name && m.field === field);
    expect(of('Box 1', 'box')).toMatchObject({ reason: 'pending_review', comment: null });
    expect(of('Box 1', 'box')?.workDate).toMatch(/^2026-11-/);
    expect(of('Box 2', 'box')).toMatchObject({ reason: 'returned', comment: 'wrong box' });
    expect(of('Box 3', 'box_gps')).toMatchObject({ reason: 'rejected', comment: 'no' });
    expect(of('Box 3', 'box_cable')).toMatchObject({ reason: 'not_recorded', workDate: null });
  });

  it('reads the reason from the latest line, not from an older approved one without materials', () => {
    const later = box(1, [
      line(BOX_MAIN_GROUP),
      line(BOX_MAIN_GROUP, [], { status: 'returned', comment: 'add the box' }),
    ]);
    const earlier = box(2, [
      line(BOX_MAIN_GROUP, [], { status: 'rejected', comment: 'old' }),
      line(BOX_MAIN_GROUP),
    ]);
    const sheet = buildCrossConnection(facts([later, earlier]));
    const of = (name: string) => sheet.missing.find((m) => m.boxName === name && m.field === 'box');
    expect(of('Box 1')).toMatchObject({ reason: 'returned', comment: 'add the box' });
    // The latest line installs the box, approved, with no box material (ADR-088).
    expect(of('Box 2')).toMatchObject({ reason: 'no_box_material', comment: null });
  });

  it('uses the last approved line for GPS and reports a missing fix', () => {
    const older = line(BOX_MAIN_GROUP, [BOX_MATERIAL], {
      decidedAt: '2026-12-01T09:00:00.000Z',
      gps: { lat: 1, lng: 2 },
    });
    const newer = line(BOX_MAIN_GROUP, [BOX_MATERIAL], {
      decidedAt: '2026-12-01T11:00:00.000Z',
      gps: { lat: 3, lng: 4 },
    });
    const noFix = line(BOX_MAIN_GROUP, [BOX_MATERIAL], { gps: null });
    const sheet = buildCrossConnection(
      facts([
        box(1, [newer, older]),
        box(2, [older, noFix, { ...older, decidedAt: '2026-12-01T08:00:00.000Z' }]),
      ]),
    );
    expect(sheet.boxes[0]).toMatchObject({ lat: 3, lng: 4 });
    expect(sheet.boxes[1]).toMatchObject({ lat: null });
    expect(sheet.missing.find((m) => m.boxName === 'Box 2' && m.field === 'box_gps')?.reason).toBe(
      'no_gps',
    );
  });

  it('orders by number, unnumbered last, and flags bad and duplicate numbers', () => {
    const sheet = buildCrossConnection(
      facts([box(null, []), box('x', []), box(2, []), box(2, []), box(1, [])]),
    );
    expect(sheet.boxes.map((b) => b.number)).toEqual([1, 2, 2, null, null]);
    expect(reasons(sheet).filter((r) => r.includes('box_number'))).toEqual([
      'Box 2:box_number:duplicate_number',
      'Box 2:box_number:duplicate_number',
      'Box null:box_number:bad_number',
      'Box x:box_number:bad_number',
    ]);
    const bad = sheet.boxes.filter((b) => b.number === null || b.number === 2);
    expect(bad.every((b) => b.lgxNo === null && b.odf2Port === null)).toBe(true);
    expect(sheet.boxes[0]?.lgxNo).toBe(1);
  });

  it('writes the ports the supervisor recorded, whatever the cable cores (ADR-085)', () => {
    const eight = material('abf', { cores: '8' }, '100');
    const first = box(1, [
      line(BOX_MAIN_GROUP, [BOX_MATERIAL], {
        odfPorts: [{ odf: 2, cassette: 1, from: 1, to: 8 }],
      }),
      line(BLOWING_MAIN_GROUP, [eight]),
    ]);
    const second = box(2, [
      line(BOX_MAIN_GROUP, [BOX_MATERIAL], {
        odfPorts: [
          { odf: 2, cassette: 2, from: 1, to: 4 },
          { odf: 2, cassette: 1, from: 9, to: 12 },
        ],
      }),
      line(BLOWING_MAIN_GROUP, [CABLE4]),
    ]);
    const sheet = buildCrossConnection(facts([first, second]));
    expect(sheet.boxes[0]).toMatchObject({
      odf2Cassette: 'ODF2/C1',
      odf2Port: 1,
      odf2Connection: '1-8',
    });
    expect(sheet.boxes[1]).toMatchObject({
      odf2Cassette: 'ODF2/C1 + ODF2/C2',
      odf2Port: 9,
      odf2Connection: '9-12 + 1-4',
    });
    expect(sheet.missing).toEqual([]);
  });

  it('reports missing ports with the state of the line that records them', () => {
    const none = box(1, [line(BOX_MAIN_GROUP, [BOX_MATERIAL])]);
    const split = box(2, [
      line(BOX_MAIN_GROUP, [BOX_MATERIAL], { recordsPorts: false }),
      line(BOX_MAIN_GROUP, [], { status: 'pending' }),
    ]);
    const installOnly = box(3, [line(BOX_MAIN_GROUP, [BOX_MATERIAL], { recordsPorts: false })]);
    const sheet = buildCrossConnection(facts([none, split, installOnly]));
    const of = (name: string) =>
      sheet.missing.find((m) => m.boxName === name && m.field === 'box_ports')?.reason;
    expect(of('Box 1')).toBe('not_recorded');
    expect(of('Box 2')).toBe('pending_review');
    expect(of('Box 3')).toBe('not_recorded');
    expect(sheet.boxes.every((b) => b.odf2Cassette === null)).toBe(true);
  });

  // ADR-088 (user test item 6): «لم يُسجَّل» is kept for a box whose installation is not recorded.
  it('says when the installation of a box is approved without its box material', () => {
    const bare = box(1, [line(BOX_MAIN_GROUP, [])]);
    const spliceOnly = box(2, [line(BOX_MAIN_GROUP, [], { installsBox: false })]);
    const fixing = box(3, [
      line(BOX_MAIN_GROUP, []),
      line(BOX_MAIN_GROUP, [BOX_MATERIAL], { status: 'pending' }),
    ]);
    const refused = box(4, [line(BOX_MAIN_GROUP, [], { status: 'rejected' })]);
    const nothing = box(5, []);
    const sheet = buildCrossConnection(facts([bare, spliceOnly, fixing, refused, nothing]));
    const of = (name: string) =>
      sheet.missing.find((m) => m.boxName === name && m.field === 'box')?.reason;
    expect(of('Box 1')).toBe('no_box_material');
    expect(of('Box 2')).toBe('not_recorded');
    expect(of('Box 3')).toBe('pending_review');
    expect(of('Box 4')).toBe('rejected');
    expect(of('Box 5')).toBe('not_recorded');
    expect(sheet.boxes[0]).toMatchObject({ type: null, capacity: null });
  });

  it('gives no value when two approved lines of a box record different ports', () => {
    const twice = box(1, [
      line(BOX_MAIN_GROUP, [BOX_MATERIAL], { odfPorts: portsOf(1) }),
      line(BOX_MAIN_GROUP, [], { odfPorts: portsOf(2) }),
      line(BOX_MAIN_GROUP, [], { odfPorts: portsOf(3), status: 'pending' }),
    ]);
    const same = box(2, [
      line(BOX_MAIN_GROUP, [BOX_MATERIAL], { odfPorts: portsOf(2) }),
      line(BOX_MAIN_GROUP, [], { odfPorts: portsOf(2) }),
    ]);
    const sheet = buildCrossConnection(facts([twice, same]));
    expect(sheet.boxes[0]?.odf2Cassette).toBeNull();
    expect(reasons(sheet)).toContain('Box 1:box_ports:unclear');
    expect(sheet.boxes[1]?.odf2Connection).toBe('5-8');
  });

  it('clears the ports two boxes share, on both boxes', () => {
    const clash = (n: number, from: number, to: number) =>
      box(n, [
        line(BOX_MAIN_GROUP, [BOX_MATERIAL], { odfPorts: [{ odf: 2, cassette: 1, from, to }] }),
        line(BLOWING_MAIN_GROUP, [CABLE4]),
      ]);
    const sheet = buildCrossConnection(facts([clash(1, 1, 8), clash(2, 5, 12), fullBox(4)]));
    expect(sheet.boxes.slice(0, 2).every((b) => b.odf2Cassette === null)).toBe(true);
    expect(reasons(sheet)).toEqual(['Box 1:box_ports:clash', 'Box 2:box_ports:clash']);
    expect(sheet.boxes[2]?.odf2Cassette).toBe('ODF2/C2');
  });

  it('flags an ODF2 cassette beyond the recorded ODF2 and keeps the ports', () => {
    const far = box(1, [
      line(BOX_MAIN_GROUP, [BOX_MATERIAL], {
        odfPorts: [{ odf: 2, cassette: 13, from: 1, to: 4 }],
      }),
      line(BLOWING_MAIN_GROUP, [CABLE4]),
    ]);
    const last = box(2, [
      line(BOX_MAIN_GROUP, [BOX_MATERIAL], {
        odfPorts: [{ odf: 2, cassette: 12, from: 9, to: 12 }],
      }),
      line(BLOWING_MAIN_GROUP, [CABLE4]),
    ]);
    const sheet = buildCrossConnection(facts([far, last]));
    expect(sheet.cabinet.odf2Capacity).toBe(144);
    expect(reasons(sheet)).toEqual(['Box 1:box_ports:over_capacity']);
    expect(sheet.boxes[0]?.odf2Cassette).toBe('ODF2/C13');
  });

  it('reports different LGX outputs, and too few outputs with the ports it can serve', () => {
    const mixed = buildCrossConnection(
      facts([fullBox(1)], {
        cabinetLines: [
          line('مقسم اشارة', [
            material('cabinet_splitter', { splitter: '8' }),
            material('cabinet_splitter', { splitter: '4' }),
          ]),
        ],
      }),
    );
    expect(reasons(mixed)).toContain('-:lgx:mixed');
    expect(mixed.boxes[0]?.lgxNo).toBeNull();
    expect(mixed.cabinet.lgx).toBeNull();

    const short = buildCrossConnection(
      facts(
        Array.from({ length: 10 }, (_, i) => fullBox(i + 1)),
        {
          cabinetLines: [line('مقسم اشارة', [material('cabinet_splitter', { splitter: '8' })])],
        },
      ),
    );
    expect(reasons(short)).toContain('-:lgx:short');
    expect(short.boxes[7]?.lgxNo).toBe(1);
    expect(short.boxes[8]?.lgxNo).toBeNull();
    expect(short.boxes[8]?.odf2Port).toBe(9);
  });

  it('decides ODF1 and ODF2 from the feeder cores', () => {
    const only = (odf: MaterialFact[], route = facts([]).routes) =>
      buildCrossConnection(facts([], { cabinetLines: [line('ODF', odf)], routes: route }));
    const odfOnly = (sheet: ReturnType<typeof buildCrossConnection>) =>
      reasons(sheet).filter((r) => r.includes(':odf'));
    const one = only([material('odf', { cores: '12' })]);
    expect(one.cabinet).toMatchObject({ odf1Capacity: 12, odf2Capacity: null });
    expect(odfOnly(one)).toEqual(['-:odf2:not_recorded']);
    const twoSame = only([material('odf', { cores: '12' }, '2')]);
    expect(odfOnly(twoSame)).toEqual(['-:odf1:unclear', '-:odf2:unclear']);
    const two12 = only([material('odf', { cores: '12' }), material('odf', { cores: '12' })]);
    expect(odfOnly(two12)).toEqual(['-:odf1:unclear', '-:odf2:unclear']);
    const three = only([
      material('odf', { cores: '12' }),
      material('odf', { cores: '24' }),
      material('odf', { cores: '144' }),
    ]);
    expect(odfOnly(three)).toEqual(['-:odf1:unclear', '-:odf2:unclear']);
    // ADR-087 (user test item 5): without the feeder's cores the ODFs wait for the feeder; one
    // ODF recorded is not «different values».
    const noFeeder = only([material('odf', { cores: '12' })], []);
    expect(reasons(noFeeder)).toEqual(
      expect.arrayContaining([
        '-:feeder_cable:no_route',
        '-:feeder_bundle:no_route',
        '-:odf1:needs_feeder',
        '-:odf2:needs_feeder',
      ]),
    );
    expect(noFeeder.cabinet).toMatchObject({ odf1Capacity: null, odf2Capacity: null });
    const feederNotBlown = only(
      [material('odf', { cores: '12' }), material('odf', { cores: '144' })],
      [{ featureId: 'feeder', lines: [] }],
    );
    expect(reasons(feederNotBlown)).toEqual(
      expect.arrayContaining([
        '-:feeder_cable:not_recorded',
        '-:odf1:needs_feeder',
        '-:odf2:needs_feeder',
      ]),
    );
    // Values that are unclear on their own stay «unclear», feeder or not.
    const threeNoFeeder = only(
      [
        material('odf', { cores: '12' }),
        material('odf', { cores: '24' }),
        material('odf', { cores: '144' }),
      ],
      [],
    );
    expect(odfOnly(threeNoFeeder)).toEqual(['-:odf1:unclear', '-:odf2:unclear']);
    const nothing = buildCrossConnection(facts([], { cabinetLines: [] }));
    expect(reasons(nothing)).toEqual([
      '-:cabinet_gps:not_recorded',
      '-:odf1:not_recorded',
      '-:odf2:not_recorded',
      '-:lgx:not_recorded',
    ]);
  });

  it('reports several feeder routes and different feeder cable cores', () => {
    const route = (cores: string) => ({
      featureId: cores,
      lines: [line(BLOWING_MAIN_GROUP, [material('abf', { cores })])],
    });
    const several = buildCrossConnection(facts([], { routes: [route('12'), route('24')] }));
    expect(reasons(several)).toContain('-:feeder_cable:several_routes');
    expect(reasons(several)).toContain('-:feeder_bundle:several_routes');
    const unclear = buildCrossConnection(
      facts([], {
        routes: [
          {
            featureId: 'r',
            lines: [
              line(BLOWING_MAIN_GROUP, [
                material('abf', { cores: '12' }),
                material('abf', { cores: '24' }),
              ]),
            ],
          },
        ],
      }),
    );
    expect(reasons(unclear)).toContain('-:feeder_cable:unclear');
    expect(unclear.cabinet.feeder.cores).toBeNull();
  });

  it('sums lengths exactly and gives start / end only for a single record', () => {
    const two = box(1, [
      line(BOX_MAIN_GROUP, [BOX_MATERIAL]),
      line(BLOWING_MAIN_GROUP, [
        material('abf', { cores: '4' }, '100.1', { drumStart: '0', drumEnd: '100.1' }),
        material('abf', { cores: '4' }, '200.2', { drumStart: '5', drumEnd: '205.2' }),
      ]),
    ]);
    expect(buildCrossConnection(facts([two])).boxes[0]?.cable).toEqual({
      cores: 4,
      length: '300.3',
      start: null,
      end: null,
    });
  });

  it('reads the box type, a splitter recorded on a box without one, and unclear boxes', () => {
    const none = material('box', { capacity: '24', splitter: '0' }, '1', {
      bundleNo: 1,
      tubeColour: 'red',
      address: 'Street 1',
    });
    const plain = buildCrossConnection(facts([box(1, [line(BOX_MAIN_GROUP, [none])])]));
    expect(plain.boxes[0]).toMatchObject({ type: '24 core', capacity: null, address: 'Street 1' });
    const withSplitter = buildCrossConnection(
      facts([
        box(1, [
          line(BOX_MAIN_GROUP, [none]),
          line('مقسم اشارة', [material('box_splitter', { splitter: '4' })]),
        ]),
      ]),
    );
    expect(withSplitter.boxes[0]).toMatchObject({ type: '24 core + splitter 1:4', capacity: 4 });
    const different = buildCrossConnection(
      facts([box(1, [line(BOX_MAIN_GROUP, [none, BOX_MATERIAL])])]),
    );
    expect(different.boxes[0]?.type).toBeNull();
    expect(reasons(different)).toContain('Box 1:box:unclear');
  });

  it('reports the bundle of a box: no number, no colour, not recorded, different types', () => {
    const noNumber = material('box', { capacity: '8', splitter: '4' }, '1', { tubeColour: 'red' });
    const noColour = material('box', { capacity: '8', splitter: '4' }, '1', { bundleNo: 1 });
    const missingBundle = material('box', { capacity: '8', splitter: '4' }, '1', {
      bundleNo: 9,
      tubeColour: 'red',
    });
    const sheet = buildCrossConnection(
      facts([
        box(1, [line(BOX_MAIN_GROUP, [noNumber])]),
        box(2, [line(BOX_MAIN_GROUP, [noColour])]),
        box(3, [line(BOX_MAIN_GROUP, [missingBundle])]),
      ]),
    );
    expect(reasons(sheet).filter((r) => r.includes('box_bundle'))).toEqual([
      'Box 1:box_bundle:no_bundle_number',
      'Box 2:box_bundle:no_tube_colour',
      'Box 3:box_bundle:bundle_not_recorded',
    ]);
    const mixed = buildCrossConnection(
      facts([fullBox(1)], {
        elementLines: [
          line('بنادل', [
            material('bundle', { ways: '12', size: '7/3.5' }, '10', { bundleNo: 1 }),
            material('single_microduct', { size: '3.5' }, '10', { bundleNo: 1 }),
          ]),
        ],
      }),
    );
    expect(reasons(mixed)).toContain('Box 1:box_bundle:unclear');
    const single = buildCrossConnection(
      facts([fullBox(1)], {
        elementLines: [
          line('بنادل', [
            material('single_microduct', { size: '3.5' }, '40', {
              bundleNo: 1,
              drumStart: '0',
              drumEnd: '40',
            }),
          ]),
        ],
      }),
    );
    expect(single.boxes[0]?.bundle).toMatchObject({
      type: '1way 3.5',
      length: '40',
      start: '0',
      end: '40',
    });
  });

  it('never reports missing for optional values (address, drum start and end)', () => {
    const sheet = buildCrossConnection(facts([fullBox(1)]));
    expect(sheet.boxes[0]?.address).toBeNull();
    expect(sheet.missing).toEqual([]);
  });

  it('puts cabinet entries first, then boxes in row order', () => {
    const sheet = buildCrossConnection(facts([box(2, []), box(1, [])], { cabinetLines: [] }));
    const names = sheet.missing.map((m) => m.boxName);
    expect(names.indexOf('Box 1')).toBeGreaterThan(names.lastIndexOf(null));
    expect(names.indexOf('Box 2')).toBeGreaterThan(names.lastIndexOf('Box 1') - 1);
  });
});

describe('sheetValues (ADR-089)', () => {
  it('gives the web page the cells the system fills, as the Excel file writes them', () => {
    const sheet = buildCrossConnection(facts([fullBox(2), fullBox(1), box('7a', [])]));
    const values = sheetValues(sheet);
    expect(values).toMatchObject({
      siteId: 's1',
      siteName: 'Site 1',
      cabinetKey: 'CAB1',
      cabinetName: 'Cab 1',
      missingCount: sheet.missing.length,
    });
    expect(values.cabinet).toEqual({
      lat: 30.1,
      lng: 31.2,
      address: null,
      boxCount: 3,
      feeder: { cores: 12, length: '950', start: '4000', end: '3050' },
      feederBundle: { no: 7, type: '1×24way 7/3.5', length: '900', start: null, end: null },
      odf1Cassette: 'ODF1/C1',
      odf1Capacity: 12,
      connection: '1:12',
      lgx: '3 × 1:8',
      odf2Capacity: 144,
    });
    expect(values.boxes.map((b) => b.name)).toEqual(sheet.boxes.map((b) => b.name));
    expect(values.boxes[0]).toEqual({
      featureId: 'box-1',
      name: 'Box 1',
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
      address: null,
      lat: 30.1,
      lng: 31.2,
      cable: { cores: 4, length: '300', start: null, end: null },
      bundle: { no: 1, type: '1×12way 7/3.5', length: '275', start: null, end: null },
      tubeColour: 'blue',
    });
    // A number the drawing does not read as a positive integer is shown as written.
    expect(values.boxes.find((b) => b.featureId === 'box-7a')?.numberText).toBe('7a');
  });
});
