import { describe, expect, it } from 'vitest';
import { UpdateLineSchema } from './execution.schemas.js';
import { OP_REJECTION_CODES, SyncOpSchema, SyncPushRequestSchema } from './sync.schemas.js';

const UPDATE = '55555555-5555-4555-8555-555555555555';
const ITEM = '66666666-6666-4666-8666-666666666666';
const OP = '77777777-7777-4777-8777-777777777777';
const MATERIAL = '88888888-8888-4888-8888-888888888888';

const correction = (payload: Record<string, unknown> = {}) => ({
  kind: 'execution_line.correct',
  clientOpId: OP,
  capturedAt: '2026-12-01T10:00:00+02:00',
  payload: { updateId: UPDATE, lineNo: 2, quantity: '12.5', expectedDecisionCount: 1, ...payload },
});

describe('correction of a returned line from the phone (ADR-071)', () => {
  it('is a sync op with the same request as the web, defaults filled', () => {
    const op = SyncOpSchema.parse(correction());
    expect(op).toMatchObject({
      kind: 'execution_line.correct',
      payload: {
        updateId: UPDATE,
        lineNo: 2,
        quantity: '12.5',
        dimensions: null,
        note: null,
        materials: null,
        expectedDecisionCount: 1,
      },
    });
    expect(SyncPushRequestSchema.safeParse({ deviceId: UPDATE, ops: [correction()] }).success).toBe(
      true,
    );
  });

  it('refuses a zero quantity, a line 0, a correction of a never-decided line and unknown keys', () => {
    expect(SyncOpSchema.safeParse(correction({ quantity: '0' })).success).toBe(false);
    expect(SyncOpSchema.safeParse(correction({ lineNo: 0 })).success).toBe(false);
    expect(SyncOpSchema.safeParse(correction({ expectedDecisionCount: 0 })).success).toBe(false);
    expect(SyncOpSchema.safeParse(correction({ extra: true })).success).toBe(false);
  });

  it('carries the materials as they should be: an id keeps one, null adds one', () => {
    const op = SyncOpSchema.parse(
      correction({
        materials: [
          { id: MATERIAL, name: 'كابل ABF 24', quantity: '12.5' },
          { id: null, name: 'بوكس 8', quantity: '1', details: { bundleNo: 3, tubeColour: 'أزرق' } },
        ],
      }),
    );
    expect(op.kind === 'execution_line.correct' && op.payload.materials?.length).toBe(2);
  });

  it('has a refusal code for every reason the correction can be refused', () => {
    for (const code of [
      'LINE_NOT_FOUND',
      'NOT_OWN_LINE',
      'LINE_NOT_RETURNED',
      'DECISION_CHANGED',
      'QUANTITY_NOT_VOLUME',
      'MATERIAL_NOT_FOUND',
      'DIMENSIONS_REQUIRED',
      'CONTRACTOR_QUANTITY_EXCEEDED',
      'CABLE_MISMATCH',
    ]) {
      expect(OP_REJECTION_CODES).toContain(code);
    }
  });
});

describe('a pulled line with its review (ADR-071)', () => {
  const line = { workOrderItemId: ITEM, quantity: '10', role: 'work', performer: { kind: 'self' } };

  it('reads an older line without review', () => {
    expect(UpdateLineSchema.parse(line).review).toBeUndefined();
  });

  it('reads the status, the quantity in force, the counts, the reason and the materials', () => {
    const parsed = UpdateLineSchema.parse({
      ...line,
      review: {
        lineNo: 1,
        status: 'returned',
        quantity: '10',
        decisionCount: 1,
        correctionCount: 0,
        reason: 'الكمية أكبر من الطبيعة',
        materials: [
          {
            id: MATERIAL,
            name: 'كابل ABF 24',
            unit: 'م',
            kind: 'abf',
            main: 'أعمال الدفع الهوائي',
            quantity: '10',
            details: {
              drumStart: null,
              drumEnd: null,
              bundleNo: null,
              tubeColour: null,
              address: null,
            },
          },
        ],
      },
    });
    expect(parsed.review?.status).toBe('returned');
    expect(parsed.review?.materials[0]?.id).toBe(MATERIAL);
  });
});
