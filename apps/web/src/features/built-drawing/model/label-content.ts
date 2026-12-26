import type { MessageKey } from '@ftth/i18n';
import type { ElementDrawing, SceneLabel, ShownItem } from '@ftth/shared';

/**
 * What the text block of one element says on the drawing (ADR-097): its name, the type and digging
 * size above, «As Built» below, «As Plan» muted, the recorded items, then the state as a chip with
 * its word and a mark (never colour alone). Pure: the canvas overlay only prints it.
 */
export type ChipKind =
  'complete' | 'civil' | 'open' | 'waiting' | 'cancelled' | 'cancelWaiting' | 'removed';

export interface LabelChip {
  kind: ChipKind;
  key: MessageKey;
  /** Drawn before the word: the mark that goes with the colour. */
  icon: string;
}

export interface LabelItem {
  key: string;
  text: string;
  waiting: boolean;
}

export interface LabelBlock {
  elementId: string;
  title: string | null;
  above: readonly string[];
  below: readonly string[];
  plan: readonly string[];
  items: readonly LabelItem[];
  chips: readonly LabelChip[];
}

const CHIP: Record<ChipKind, LabelChip> = {
  complete: { kind: 'complete', key: 'builtDrawing.badge.complete', icon: '✓' },
  civil: { kind: 'civil', key: 'builtDrawing.badge.civil', icon: '✓' },
  open: { kind: 'open', key: 'builtDrawing.badge.open', icon: '○' },
  waiting: { kind: 'waiting', key: 'builtDrawing.badge.waiting', icon: '⏳' },
  cancelled: { kind: 'cancelled', key: 'builtDrawing.badge.cancelled', icon: '✕' },
  cancelWaiting: { kind: 'cancelWaiting', key: 'builtDrawing.badge.cancelWaiting', icon: '✕⏳' },
  removed: { kind: 'removed', key: 'builtDrawing.badge.removed', icon: '!' },
};

/** «Sub group  quantity unit»: the work line as the drawing writes it. */
export function itemText(item: ShownItem): string {
  return [item.sub ?? item.main, `${item.quantity}${item.unit === '' ? '' : ` ${item.unit}`}`]
    .filter((part) => part !== '')
    .join(' ');
}

export function chipsOf(label: SceneLabel, element: ElementDrawing | undefined): LabelChip[] {
  const out: LabelChip[] = [];
  if (label.cancelled === 'yes') return [CHIP.cancelled];
  if (label.cancelled === 'waiting') return [CHIP.cancelWaiting];
  if (element?.removed) out.push(CHIP.removed);
  if (label.badge !== null) out.push(CHIP[label.badge.state]);
  // Something of it waits for review: the word says so beside the state.
  if (label.waiting || (label.badge !== null && !label.badge.accepted)) out.push(CHIP.waiting);
  return out;
}

export function labelBlock(
  label: SceneLabel,
  element: ElementDrawing | undefined,
  /** The words of the original drawing's names stay as the drawing writes them. */
  planTitleText: (planTitle: string) => string = (title) => `As Plan ${title}`,
): LabelBlock {
  const plan = [...label.plan];
  if (label.planTitle !== null && label.cancelled === 'no')
    plan.unshift(planTitleText(label.planTitle));
  return {
    elementId: label.elementId,
    title: label.title,
    above: label.above,
    below: label.below,
    plan,
    items: label.items.map((item) => ({
      key: item.key,
      text: itemText(item),
      waiting: item.waiting,
    })),
    chips: chipsOf(label, element),
  };
}

const CHAR_PX = 7.4;
const LINE_PX = 17;
const CHIP_PX = 26;
const MAX_WIDTH_PX = 260;

/** Size of the block on screen, for placing it before it is drawn. */
export function blockSize(block: LabelBlock, wordWidth: (key: MessageKey) => number = () => 80) {
  const lines = [
    ...(block.title === null ? [] : [block.title]),
    ...block.above,
    ...block.below,
    ...block.plan,
    ...block.items.map((item) => `${item.waiting ? '⏳ ' : ''}${item.text}`),
  ];
  const chip = block.chips.reduce((sum, c) => Math.max(sum, wordWidth(c.key) + 28), 0);
  const widest = Math.max(chip, ...lines.map((line) => line.length * CHAR_PX + 12), 40);
  return {
    width: Math.min(MAX_WIDTH_PX, Math.ceil(widest)),
    height: lines.length * LINE_PX + block.chips.length * CHIP_PX + 8,
  };
}

/** A label is shown from this zoom: a block on a street is unreadable when the whole site fits. */
export const LABEL_MAX_METRES_PER_PIXEL = 1.5;

/** Bigger first when blocks compete for room: what says most about the element. */
export function labelPriority(block: LabelBlock): number {
  return (
    (block.title !== null ? 2 : 0) +
    (block.chips.length > 0 ? 1 : 0) +
    block.items.length * 0.1 +
    (block.above.length + block.below.length) * 0.05
  );
}

/** A label with nothing to say (a bare shape, no text) is not drawn. */
export const isEmptyBlock = (block: LabelBlock): boolean =>
  block.title === null &&
  block.above.length === 0 &&
  block.below.length === 0 &&
  block.plan.length === 0 &&
  block.items.length === 0 &&
  block.chips.length === 0;
