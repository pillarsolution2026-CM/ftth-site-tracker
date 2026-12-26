import { describe, expect, it } from 'vitest';
import { SetElementStatePayloadSchema } from './element-state.schemas.js';
import { LinePartSchema, takesPart } from './line-part.schemas.js';
import { RecordUpdatePayloadSchema } from './execution.schemas.js';
import { SyncChangesQuerySchema, SyncPushRequestSchema } from './sync.schemas.js';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const point: [number, number] = [330000, 3340000];

describe('the part of a route a line was done on (ADR-097)', () => {
  it('is the whole route, two different points, or one place', () => {
    const read = (part: unknown) => LinePartSchema.safeParse(part).success;
    expect(read({ kind: 'whole' })).toBe(true);
    expect(read({ kind: 'between', from: point, to: [330010, 3340000] })).toBe(true);
    expect(read({ kind: 'point', at: point })).toBe(true);
    expect(read({ kind: 'between', from: point, to: point })).toBe(false);
    expect(read({ kind: 'between', from: point })).toBe(false);
    expect(read({ kind: 'point', at: [Number.NaN, 1] })).toBe(false);
    expect(read({ kind: 'whole', from: point })).toBe(false);
  });

  it('belongs to a route only', () => {
    expect(takesPart('route')).toBe(true);
    expect(takesPart('box')).toBe(false);
    expect(takesPart(null)).toBe(false);
  });

  const payload = (part: unknown, featureId: string | null = uuid(1)) => ({
    featureId,
    drawingId: featureId === null ? uuid(5) : null,
    designRevisionId: uuid(2),
    workType: featureId === null ? 'planning' : 'civil',
    lines: [
      {
        workOrderItemId: uuid(3),
        role: 'work',
        quantity: '80',
        performer: { kind: 'self' },
        ...(part === undefined ? {} : { part }),
      },
    ],
    label: null,
    note: null,
    gps: null,
    photos: [
      {
        photoId: uuid(4),
        requirementKey: 'general',
        sha256: 'a'.repeat(64),
        sizeBytes: 1000,
        contentType: 'image/jpeg',
        takenAt: '2026-12-26T10:00:00Z',
        gps: null,
      },
    ],
    acknowledgedWarnings: [],
  });

  it('is absent from an older phone, and never on work with no element', () => {
    expect(RecordUpdatePayloadSchema.safeParse(payload(undefined)).success).toBe(true);
    expect(RecordUpdatePayloadSchema.safeParse(payload(null)).success).toBe(true);
    expect(RecordUpdatePayloadSchema.safeParse(payload({ kind: 'whole' })).success).toBe(true);
    expect(RecordUpdatePayloadSchema.safeParse(payload(null, null)).success).toBe(true);
    expect(RecordUpdatePayloadSchema.safeParse(payload({ kind: 'whole' }, null)).success).toBe(
      false,
    );
  });
});

describe('«خلص» (ADR-097)', () => {
  const tick = { featureId: uuid(1), designRevisionId: uuid(2), stage: 'civil', finished: true };

  it('takes the shared digging on the civil stage only', () => {
    expect(SetElementStatePayloadSchema.parse(tick).sharedDig).toBe(false);
    expect(SetElementStatePayloadSchema.safeParse({ ...tick, sharedDig: true }).success).toBe(true);
    expect(
      SetElementStatePayloadSchema.safeParse({ ...tick, stage: 'installation', sharedDig: true })
        .success,
    ).toBe(false);
    expect(SetElementStatePayloadSchema.safeParse({ ...tick, stage: 'planning' }).success).toBe(
      false,
    );
  });

  it('is an operation of the outbox like any other', () => {
    const request = {
      deviceId: uuid(9),
      ops: [
        {
          kind: 'element_state.set',
          clientOpId: uuid(8),
          capturedAt: '2026-12-26T10:00:00Z',
          payload: tick,
        },
      ],
    };
    expect(SyncPushRequestSchema.safeParse(request).success).toBe(true);
  });

  it('an older phone asks for the old pull without saying so', () => {
    expect(SyncChangesQuerySchema.parse({}).asBuilt).toBe('1');
    expect(SyncChangesQuerySchema.parse({ asBuilt: '2' }).asBuilt).toBe('2');
    expect(SyncChangesQuerySchema.safeParse({ asBuilt: '3' }).success).toBe(false);
  });
});
