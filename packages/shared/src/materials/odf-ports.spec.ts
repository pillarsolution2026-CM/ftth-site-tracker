import { describe, expect, it } from 'vitest';
import { CorrectReturnedLineRequestSchema } from '../execution/line-review.schemas.js';
import { RecordUpdatePayloadSchema } from '../execution/execution.schemas.js';
import { BOX_MAIN_GROUP } from './installed-materials.js';
import {
  draftsOfOdfPorts,
  firstSharedPort,
  formatOdfPorts,
  odfPortsKey,
  OdfPortsSchema,
  readOdfPortDrafts,
  recordsOdfPorts,
  type OdfPortDraft,
} from './odf-ports.js';

const row = (odf: string, cassette: string, from: string, to: string): OdfPortDraft => ({
  odf,
  cassette,
  from,
  to,
});

describe('ADR-085: which line records the ODF ports', () => {
  const box = { featureType: 'box', main: BOX_MAIN_GROUP };

  it('asks them on a box line given whole or on its «لحام البوكس» part', () => {
    expect(recordsOdfPorts({ ...box, scope: null })).toBe(true);
    expect(recordsOdfPorts({ ...box, scope: 'لحام البوكس' })).toBe(true);
    expect(recordsOdfPorts({ ...box, scope: '  لحام  البوكس ' })).toBe(true);
  });

  it('never on another part, another group or another element', () => {
    expect(recordsOdfPorts({ ...box, scope: 'تركيب البوكس' })).toBe(false);
    expect(recordsOdfPorts({ ...box, scope: 'تركيب الخوصة' })).toBe(false);
    expect(recordsOdfPorts({ featureType: 'box', main: 'BLOWING', scope: null })).toBe(false);
    expect(recordsOdfPorts({ featureType: 'cabinet', main: BOX_MAIN_GROUP, scope: null })).toBe(
      false,
    );
    expect(recordsOdfPorts({ featureType: null, main: BOX_MAIN_GROUP, scope: null })).toBe(false);
  });
});

describe('ADR-085: the typed rows', () => {
  it('reads whole numbers, Arabic digits too, and skips blank rows', () => {
    expect(
      readOdfPortDrafts([row('2', '١', '١', '٨'), row('', '', '', ''), row(' 2 ', '2', '1', '4')]),
    ).toEqual({
      ranges: [
        { odf: 2, cassette: 1, from: 1, to: 8 },
        { odf: 2, cassette: 2, from: 1, to: 4 },
      ],
    });
    expect(readOdfPortDrafts([row('', '', '', '')])).toEqual({ ranges: [] });
    expect(readOdfPortDrafts([])).toEqual({ ranges: [] });
  });

  it('names the first row with a problem', () => {
    expect(readOdfPortDrafts([row('2', '1', '1', '')])).toEqual({
      problem: 'ODF_PORTS_INCOMPLETE',
      row: 0,
    });
    expect(readOdfPortDrafts([row('2', '1', '1', '8'), row('2', 'x', '1', '4')])).toEqual({
      problem: 'ODF_PORTS_NOT_NUMBER',
      row: 1,
    });
    expect(readOdfPortDrafts([row('0', '1', '1', '4')])).toMatchObject({
      problem: 'ODF_PORTS_NOT_NUMBER',
    });
    expect(readOdfPortDrafts([row('2', '1', '1.5', '4')])).toMatchObject({
      problem: 'ODF_PORTS_NOT_NUMBER',
    });
    expect(readOdfPortDrafts([row('2', '1', '9', '13')])).toMatchObject({
      problem: 'ODF_PORTS_OUT_OF_CASSETTE',
    });
    expect(readOdfPortDrafts([row('2', '1', '0', '4')])).toMatchObject({
      problem: 'ODF_PORTS_OUT_OF_CASSETTE',
    });
    expect(readOdfPortDrafts([row('2', '1', '8', '1')])).toMatchObject({
      problem: 'ODF_PORTS_ORDER',
    });
    expect(readOdfPortDrafts([row('2', '1', '1', '8'), row('2', '1', '8', '12')])).toEqual({
      problem: 'ODF_PORTS_OVERLAP',
      row: 1,
    });
  });

  it('gives the editor rows back from recorded ports, one blank row for none', () => {
    expect(draftsOfOdfPorts([])).toEqual([row('', '', '', '')]);
    expect(draftsOfOdfPorts([{ odf: 2, cassette: 3, from: 9, to: 12 }])).toEqual([
      row('2', '3', '9', '12'),
    ]);
  });
});

describe('ADR-085: ports of a line', () => {
  it('refuses two ranges of one line sharing a port, and ports beyond a cassette', () => {
    expect(OdfPortsSchema.safeParse([{ odf: 2, cassette: 1, from: 1, to: 8 }]).success).toBe(true);
    expect(
      OdfPortsSchema.safeParse([
        { odf: 2, cassette: 1, from: 1, to: 8 },
        { odf: 2, cassette: 1, from: 8, to: 12 },
      ]).success,
    ).toBe(false);
    expect(OdfPortsSchema.safeParse([{ odf: 2, cassette: 1, from: 9, to: 13 }]).success).toBe(
      false,
    );
    expect(OdfPortsSchema.safeParse([{ odf: 2, cassette: 1, from: 8, to: 1 }]).success).toBe(false);
  });

  it('finds the first port two boxes share, on the same ODF and cassette only', () => {
    const box1 = [{ odf: 2, cassette: 1, from: 1, to: 8 }];
    expect(firstSharedPort([{ odf: 2, cassette: 1, from: 5, to: 12 }], box1)).toEqual({
      odf: 2,
      cassette: 1,
      port: 5,
    });
    expect(firstSharedPort([{ odf: 2, cassette: 1, from: 9, to: 12 }], box1)).toBeNull();
    expect(firstSharedPort([{ odf: 2, cassette: 2, from: 1, to: 8 }], box1)).toBeNull();
    expect(firstSharedPort([{ odf: 3, cassette: 1, from: 1, to: 8 }], box1)).toBeNull();
  });

  it('writes and compares them', () => {
    const ranges = [
      { odf: 2, cassette: 1, from: 9, to: 12 },
      { odf: 2, cassette: 2, from: 1, to: 4 },
    ];
    expect(formatOdfPorts(ranges)).toBe('ODF2/C1 9-12 + ODF2/C2 1-4');
    expect(formatOdfPorts([{ odf: 2, cassette: 1, from: 5, to: 5 }])).toBe('ODF2/C1 5');
    expect(odfPortsKey(ranges)).toBe(odfPortsKey([...ranges].reverse()));
  });

  it('travels on a work line only, and on a correction (null keeps them)', () => {
    const base = {
      featureId: '7d9f2b1e-1c2a-4f3b-9a8d-0e1f2a3b4c5d',
      designRevisionId: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
      workType: 'installation',
      gps: null,
      label: null,
      note: null,
      photos: [
        {
          photoId: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
          requirementKey: 'general',
          sha256: 'a'.repeat(64),
          sizeBytes: 1000,
          contentType: 'image/jpeg',
          takenAt: '2026-12-24T08:00:00Z',
          gps: null,
        },
      ],
      acknowledgedWarnings: [],
    };
    const ports = [{ odf: 2, cassette: 1, from: 1, to: 8 }];
    const item = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e';
    const work = {
      workOrderItemId: item,
      quantity: '1',
      role: 'work',
      performer: { kind: 'self' },
    };
    expect(RecordUpdatePayloadSchema.safeParse({ ...base, lines: [work] }).success).toBe(true);
    expect(
      RecordUpdatePayloadSchema.safeParse({ ...base, lines: [{ ...work, odfPorts: ports }] })
        .success,
    ).toBe(true);
    expect(
      RecordUpdatePayloadSchema.safeParse({
        ...base,
        lines: [{ workOrderItemId: item, quantity: '1', role: 'material', odfPorts: ports }],
      }).success,
    ).toBe(false);
    const correction = CorrectReturnedLineRequestSchema.parse({
      quantity: '1',
      expectedDecisionCount: 1,
    });
    expect(correction.odfPorts).toBeNull();
    expect(
      CorrectReturnedLineRequestSchema.parse({
        quantity: '1',
        expectedDecisionCount: 1,
        odfPorts: [],
      }).odfPorts,
    ).toEqual([]);
  });
});
