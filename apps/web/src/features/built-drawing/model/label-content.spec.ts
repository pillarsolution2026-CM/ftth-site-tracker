import { describe, expect, it } from 'vitest';
import { buildDrawingScene, buildDrawingState, type SceneLabel } from '@ftth/shared';
import { allCivil, approve, id, record, secondary } from '../testing/drawing-fixtures';
import { blockSize, chipsOf, isEmptyBlock, itemText, labelBlock } from './label-content';

function labelsOf(from = secondary()) {
  const state = buildDrawingState(from);
  const scene = buildDrawingScene(from, state);
  const of = (name: string) => scene.labels.filter((label) => label.elementId === id(name));
  return { state, scene, of };
}

describe('the text block of an element', () => {
  it('says the number, the cable, the plan and «متكامل» for a finished box', () => {
    const from = secondary();
    allCivil(from);
    record(from, 'b1', 'blow', '495');
    record(from, 'b1', 'box', '1');
    const { state, of } = labelsOf(from);
    const [label] = of('b1') as [SceneLabel];
    const block = labelBlock(label, state.elements.get(id('b1')));
    expect(block.title).toBe('1-4/1');
    expect(block.above).toEqual(['ABF 4 Core *495']);
    expect(block.plan).toEqual(['As Plan 495 م']);
    expect(block.items.map((item) => item.text)).toEqual(['BOX 1 عدد']);
    expect(block.chips.map((chip) => chip.kind)).toEqual(['complete']);
  });

  it('puts the state in a chip with its word and a mark, never colour alone', () => {
    const from = secondary();
    allCivil(from);
    const { state, of } = labelsOf(from);
    const [label] = of('b3') as [SceneLabel];
    const chips = chipsOf(label, state.elements.get(id('b3')));
    expect(chips.map((chip) => [chip.kind, chip.key, chip.icon])).toEqual([
      ['civil', 'builtDrawing.badge.civil', '✓'],
    ]);
  });

  it('says «المدني لم يكتمل» for a box whose way is not finished', () => {
    const from = secondary();
    allCivil(from);
    approve(from, 'b2', { cancelled: true });
    record(from, 'b1', 'blow', '495');
    record(from, 'b1', 'box', '1');
    const { state, of } = labelsOf(from);
    const [label] = of('b1') as [SceneLabel];
    const chips = chipsOf(label, state.elements.get(id('b1')));
    // Everything recorded is accepted: work is left, and nothing waits for a review.
    expect(chips.map((chip) => chip.kind)).toEqual(['open']);
  });

  it('adds «بانتظار المراجعة» to it once something of the way waits', () => {
    const from = secondary();
    record(from, 'b1', 'box', '1', null, { status: 'pending' });
    const { state, of } = labelsOf(from);
    const [label] = of('b1') as [SceneLabel];
    const chips = chipsOf(label, state.elements.get(id('b1')));
    expect(chips.map((chip) => chip.kind)).toEqual(['open', 'waiting']);
  });

  it('shows a cancelled element by its name and a ✕ chip only', () => {
    const from = secondary();
    approve(from, 'b2', { cancelled: true });
    const { state, of } = labelsOf(from);
    const [label] = of('b2') as [SceneLabel];
    const block = labelBlock(label, state.elements.get(id('b2')));
    expect(block.title).toBe('1-4/2');
    expect(block.chips.map((chip) => [chip.kind, chip.icon])).toEqual([['cancelled', '✕']]);
    expect(block.plan).toEqual([]);
  });

  it('writes a recorded item as its sub group, quantity and unit', () => {
    expect(
      itemText({
        key: 'k',
        main: 'طبات',
        sub: null,
        materials: [],
        quantity: '12',
        unit: 'عدد',
        waiting: false,
        atM: null,
      }),
    ).toBe('طبات 12 عدد');
    expect(
      itemText({
        key: 'k',
        main: 'حفر',
        sub: 'ميكرو ترنش',
        materials: [],
        quantity: '3',
        unit: '',
        waiting: true,
        atM: 4,
      }),
    ).toBe('ميكرو ترنش 3');
  });

  it('has a size from its lines and chips, capped in width', () => {
    const wide = { ...labelBlock(minimal(), undefined), title: 'x'.repeat(200) };
    expect(blockSize(wide).width).toBe(260);
    const small = labelBlock(minimal(), undefined);
    expect(blockSize(small).height).toBeGreaterThan(0);
  });

  it('drops a block with nothing to say, and keeps one with a name', () => {
    const named = labelBlock(
      { ...minimal(), title: '1-4/1', badge: { state: 'complete', accepted: true } },
      undefined,
    );
    expect(isEmptyBlock(labelBlock(minimal(), undefined))).toBe(true);
    expect(isEmptyBlock(named)).toBe(false);
  });
});

function minimal(): SceneLabel {
  return {
    elementId: id('b1'),
    at: [0, 0],
    along: [],
    title: null,
    planTitle: null,
    above: [],
    below: [],
    plan: [],
    items: [],
    badge: null,
    waiting: false,
    cancelled: 'no',
  };
}
