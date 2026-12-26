import { describe, expect, it } from 'vitest';
import { buildDrawingState } from '@ftth/shared';
import { allCivil, allInstallations, approve, id, secondary } from '../testing/drawing-fixtures';
import { cabinetRows } from './cabinets-model';

describe('the cabinets of the drawing', () => {
  it('counts what is left of civil and installations and names what holds it', () => {
    const from = secondary();
    allCivil(from);
    // A cancelled box leaves its single and two more caps open.
    approve(from, 'b2', { cancelled: true });
    const [row] = cabinetRows(buildDrawingState(from));
    expect(row).toMatchObject({ key: '1-4', name: '1-4', elementId: id('cab') });
    expect(row?.civil.state).toBe('left');
    expect(row?.civil.count).toBe(row?.civil.holding.length);
    expect(row?.civil.holding.map((hold) => hold.step)).toContain('END_CAPS');
    expect(row?.installation.holding.some((hold) => hold.elementId === id('cab'))).toBe(true);
  });

  it('is ready when nothing is left and all is accepted, and waiting when something waits', () => {
    const from = secondary();
    allCivil(from);
    allInstallations(from);
    from.ticks.push({
      featureId: id('cab'),
      stage: 'civil',
      finished: true,
      sharedDig: false,
      byName: 'x',
      at: '2026-12-26T09:00:00.000Z',
    });
    let [row] = cabinetRows(buildDrawingState(from));
    expect(row?.civil.state).toBe('ready');
    expect(row?.installation.state).toBe('ready');
    (from.work[0] as { status: string }).status = 'pending';
    [row] = cabinetRows(buildDrawingState(from));
    expect(row?.civil.state).toBe('waiting');
    expect(row?.civil.icon).toBe('⏳');
    expect(row?.civil.holding[0]?.step).toBeNull();
  });

  it('has none in a General', () => {
    const from = { ...secondary(), drawing: { ...secondary().drawing, kind: 'general' as const } };
    expect(cabinetRows(buildDrawingState(from))).toEqual([]);
  });
});
