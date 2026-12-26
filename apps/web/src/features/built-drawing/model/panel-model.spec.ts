import type { ElementDrawing } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import { buildDrawingState } from '@ftth/shared';
import { allCivil, approve, id, record, secondary, tick } from '../testing/drawing-fixtures';
import { namesOf, routeEndsOf } from './element-names';
import { panelBadges, panelOf, stepElementIds, type PanelModel } from './panel-model';

describe('the panel of a box', () => {
  it('uses the way from its cabinet, with civil open and the recorded work', () => {
    const from = secondary();
    allCivil(from);
    // A cancelled box leaves its single and two more caps open.
    approve(from, 'b2', { cancelled: true });
    record(from, 'b1', 'blow', '495');
    record(from, 'b1', 'box', '1');
    const state = buildDrawingState(from);
    const model = panelOf(state, id('b1'));
    expect(model?.isPath).toBe(true);
    expect(model?.civil?.finished).toBe(false);
    expect(model?.civil?.steps.find((step) => step.step === 'END_CAPS')).toMatchObject({
      look: 'open',
      left: '2',
    });
    expect(model?.installation?.steps.map((step) => [step.step, step.look])).toEqual([
      ['CIVIL', 'open'],
      ['CABLE', 'done'],
      ['BOX', 'done'],
    ]);
    expect(model?.items.map((item) => [item.text, item.quantity, item.unit])).toEqual([
      ['لحد 12 فرعة', '495', 'م.ط'],
      ['BOX', '1', 'عدد'],
    ]);
  });

  it('is finished when the civil and the installations are all done', () => {
    const from = secondary();
    allCivil(from);
    record(from, 'b3', 'blow', '215');
    record(from, 'b3', 'box', '1');
    const model = panelOf(buildDrawingState(from), id('b3'));
    expect(model?.civil?.finished).toBe(true);
    expect(model?.installation?.finished).toBe(true);
    expect(model?.installation?.accepted).toBe(true);
  });

  it('tells a cancelled element by a badge with a mark and its word', () => {
    const from = secondary();
    approve(from, 'b2', { cancelled: true });
    const model = panelOf(buildDrawingState(from), id('b2'));
    expect(model?.badges).toEqual([{ key: 'builtDrawing.badge.cancelled', icon: '✕' }]);
    expect(model?.isPath).toBe(false);
  });

  it('shows a changed number beside the design one, and waiting as a badge', () => {
    const from = secondary();
    approve(from, 'b3', { changes: { code: '1-4/9', status: 'existing' } });
    record(from, 'b3', 'box', '1', null, { status: 'pending' });
    const state = buildDrawingState(from);
    const model = panelOf(state, id('b3'));
    const code = model?.values.find((value) => value.field === 'code');
    expect(code).toMatchObject({ built: '1-4/9', plan: '1-4/3' });
    expect(model?.values.find((value) => value.field === 'status')).toMatchObject({
      builtKey: 'elementChange.statusExisting',
      planKey: 'elementChange.statusNew',
    });
    expect(panelBadges(state.elements.get(id('b3')) as ElementDrawing).map((b) => b.key)).toContain(
      'builtDrawing.badge.waiting',
    );
  });

  it('shows a route with its built length beside the design one', () => {
    const from = secondary();
    record(from, 'A', 'seven', '218');
    const model = panelOf(buildDrawingState(from), id('A'));
    expect(model?.isPath).toBe(false);
    expect(model?.values.find((value) => value.field === 'length')).toMatchObject({
      built: '218',
      plan: '210',
      metres: true,
    });
    expect(model?.civil?.steps.map((step) => step.step)).toContain('BUNDLE_LAYING');
  });

  it('is the cabinet’s own stages: base is civil, body ODF and splitters are installations', () => {
    const from = secondary();
    record(from, 'cab', 'base', '1');
    tick(from, 'cab', 'installation', { finished: false });
    const model = panelOf(buildDrawingState(from), id('cab'));
    expect(model?.civil?.steps.map((step) => step.step)).toEqual(['CABINET_BASE']);
    expect(model?.installation?.steps.map((step) => step.step)).toEqual([
      'CIVIL',
      'CABINET_BODY',
      'CABINET_ODF',
      'CABINET_SPLITTER',
      'TICK_INSTALLATION',
    ]);
  });

  it('has nothing for an unknown element', () => {
    expect(panelOf(buildDrawingState(secondary()), 'nope')).toBeNull();
  });
});

describe('the names of the elements', () => {
  it('names a route by the codes at its ends and a box by its number', () => {
    const from = secondary();
    const state = buildDrawingState(from);
    expect(routeEndsOf(state, id('A'))).toEqual({ fromCode: null, toCode: null });
    expect(routeEndsOf(state, id('s1'))).toEqual({ fromCode: null, toCode: '1-4/1' });
    expect(routeEndsOf(state, id('b1'))).toBeNull();
    const names = namesOf('en', from, state, [id('b1'), id('s1')]);
    expect(names[id('b1')]).toContain('1-4/1');
    expect(names[id('s1')]).toContain('1-4/1');
    expect(Object.keys(names)).toHaveLength(2);
  });

  it('lists the elements the steps are on', () => {
    const from = secondary();
    const model = panelOf(buildDrawingState(from), id('b1'));
    const ids = stepElementIds(model as PanelModel);
    expect(ids).toContain(id('b1'));
    expect(ids).toContain(id('B'));
    expect(ids).toContain(id('s1'));
  });
});
