import type { MessageKey } from '@ftth/i18n';
import type {
  CabinetDrawing,
  CabinetStage,
  DrawingState,
  ElementDrawing,
  StageStep,
} from '@ftth/shared';
import { itemText } from '../../cad/model/built-scene';

/**
 * What the sheet of a picked element says besides its checklist (ADR-097, part 4): its state
 * badges, the texts the drawing writes for it, the work recorded on it, and for a cabinet its two
 * stages with what holds each. The web's `panel-model` and `cabinets-model`, the same decisions.
 */

export interface PanelBadge {
  key: MessageKey;
  icon: string;
}

export function panelBadges(element: ElementDrawing): PanelBadge[] {
  const out: PanelBadge[] = [];
  if (element.cancelled === 'yes') out.push({ key: 'builtDrawing.badge.cancelled', icon: '✕' });
  if (element.cancelled === 'waiting') {
    out.push({ key: 'builtDrawing.badge.cancelWaiting', icon: '⏳' });
  }
  if (element.removed) out.push({ key: 'builtDrawing.badge.removed', icon: '!' });
  if (element.waiting) out.push({ key: 'builtDrawing.badge.waiting', icon: '⏳' });
  if (element.unsent) out.push({ key: 'builtDrawing.badge.unsent', icon: '↑' });
  if (element.added) out.push({ key: 'builtDrawing.badge.added', icon: '+' });
  if (element.planGeometry !== null) out.push({ key: 'builtDrawing.badge.moved', icon: '↔' });
  if (element.offRoute) out.push({ key: 'builtDrawing.badge.offRoute', icon: '!' });
  return out;
}

export interface PanelFacts {
  badges: PanelBadge[];
  /** The texts over the line, under it, and the design's, as the drawing writes them. */
  above: string[];
  below: string[];
  plan: string[];
  /** The work recorded on the element, each with its review state. */
  items: { key: string; text: string; waiting: boolean }[];
  /** Executed and designed length of a route, metres as text. */
  builtM: string | null;
  planM: string | null;
}

export function factsOf(state: DrawingState, elementId: string): PanelFacts | null {
  const element = state.elements.get(elementId);
  if (element === undefined) return null;
  return {
    badges: panelBadges(element),
    above: element.texts.flatMap((text) => text.above),
    below: element.texts.flatMap((text) => text.below),
    plan: element.texts.flatMap((text) => text.plan),
    items: [
      ...element.items.map((item) => ({
        key: item.key,
        text: itemText(item),
        waiting: item.waiting,
      })),
      ...state.work.of(elementId).map(({ line }) => ({
        key: line.key,
        text: line.group?.sub ?? line.group?.main ?? line.description,
        waiting: line.status !== 'approved',
      })),
    ].filter((item, index, all) => all.findIndex((other) => other.key === item.key) === index),
    builtM: element.builtM,
    planM: element.planM,
  };
}

export interface CabinetStageRow {
  state: 'ready' | 'waiting' | 'left';
  /** `builtDrawing.cabinets.left` carries the count. */
  count: number;
  key: MessageKey;
  icon: '✓' | '⏳' | '○';
  holding: CabinetStage['holding'];
}

export function stageRow(stage: CabinetStage): CabinetStageRow {
  if (stage.ready) {
    return { state: 'ready', count: 0, key: 'builtDrawing.cabinets.ready', icon: '✓', holding: [] };
  }
  if (stage.finished) {
    return {
      state: 'waiting',
      count: 0,
      key: 'builtDrawing.cabinets.waiting',
      icon: '⏳',
      holding: stage.holding,
    };
  }
  return {
    state: 'left',
    count: stage.holding.length,
    key: 'builtDrawing.cabinets.left',
    icon: '○',
    holding: stage.holding,
  };
}

export interface CabinetRows {
  name: string;
  civil: CabinetStageRow;
  installation: CabinetStageRow;
}

const rowsOf = (cabinet: CabinetDrawing): CabinetRows => ({
  name: cabinet.name,
  civil: stageRow(cabinet.civil),
  installation: stageRow(cabinet.installation),
});

/** The cabinet whose symbol this element is (Secondary only); null for any other element. */
export function cabinetOf(state: DrawingState, elementId: string): CabinetRows | null {
  for (const cabinet of state.cabinets.values()) {
    if (cabinet.elementId === elementId) return rowsOf(cabinet);
  }
  return null;
}

export const stepKey = (step: StageStep): MessageKey =>
  `builtDrawing.check.step.${step}` as MessageKey;
