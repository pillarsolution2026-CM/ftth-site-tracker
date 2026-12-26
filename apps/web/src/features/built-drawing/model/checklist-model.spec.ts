import { describe, expect, it } from 'vitest';
import { buildDrawingState } from '@ftth/shared';
import { allCivil, id, record, secondary } from '../testing/drawing-fixtures';
import { stageRows, stageState } from './checklist-model';
import { panelOf } from './panel-model';

describe('the checklist «المتبقي»', () => {
  it('marks done, waiting and open steps with ✓ ⏳ ○ and a status word', () => {
    const from = secondary();
    allCivil(from);
    // The bundle of box 1 is laid but the last stretch waits for review.
    (from.work.find((line) => line.description === 'seven') as { status: string }).status =
      'pending';
    const state = buildDrawingState(from);
    const path = state.paths.get(id('b3'));
    const rows = stageRows(path?.civil ?? null);
    const laying = rows.find((row) => row.step === 'BUNDLE_LAYING');
    expect(laying).toMatchObject({
      look: 'waiting',
      icon: '⏳',
      statusKey: 'builtDrawing.check.doneWaiting',
    });
    expect(rows.find((row) => row.step === 'CONNECTOR')).toMatchObject({ look: 'done', icon: '✓' });
  });

  it('counts what is left in metres for laying and digging and in pieces for caps', () => {
    const from = secondary();
    record(from, 'A', 'seven', '110', { kind: 'between', from: [0, 0], to: [110, 0] });
    const state = buildDrawingState(from);
    const rows = stageRows(state.paths.get(id('b3'))?.civil ?? null);
    const laying = rows.find((row) => row.step === 'BUNDLE_LAYING');
    expect(laying?.left).toEqual({ key: 'builtDrawing.check.leftMetres', value: '90.0' });
    expect(laying?.icon).toBe('○');
    const caps = rows.find((row) => row.step === 'END_CAPS');
    expect(caps?.left?.key).toBe('builtDrawing.check.leftCount');
    // A step with nothing countable says only its word.
    expect(rows.find((row) => row.step === 'CONNECTOR')?.left).toBeNull();
  });

  it('is empty for an element with nothing to do in the stage', () => {
    expect(stageRows(null)).toEqual([]);
  });

  it('tells a whole stage: open, finished waiting, or finished and accepted', () => {
    const from = secondary();
    allCivil(from);
    const state = buildDrawingState(from);
    const civil = panelOf(state, id('b3'))?.civil;
    expect(civil && stageState(civil)).toBe('done');
    const open = panelOf(state, id('b3'))?.installation;
    expect(open && stageState(open)).toBe('open');
  });
});
