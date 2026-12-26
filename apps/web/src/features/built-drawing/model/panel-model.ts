import type { MessageKey } from '@ftth/i18n';
import type {
  DrawingState,
  ElementDrawing,
  ItemStatus,
  RecordedWork,
  ShownStage,
} from '@ftth/shared';

/**
 * What the side panel of a selected element says (ADR-097): the values as built with the design's
 * beside them where they differ, the state badges, the recorded work and the checklist. It is the
 * accessible text of what the canvas draws.
 */
export interface PanelValue {
  field: 'code' | 'kind' | 'status' | 'length';
  labelKey: MessageKey;
  /** As built (in force). */
  built: string | null;
  /** The design's, only when it differs. */
  plan: string | null;
  /** `status` is told in words: the key of each. */
  builtKey?: MessageKey;
  planKey?: MessageKey;
  /** Metres: printed with the metre sign, left-to-right. */
  metres?: boolean;
}

export interface PanelBadge {
  key: MessageKey;
  icon: string;
}

export interface PanelItem {
  key: string;
  /** Sub group, else the line's description. */
  text: string;
  quantity: string;
  unit: string;
  waiting: boolean;
}

export interface PanelModel {
  id: string;
  element: ElementDrawing;
  values: PanelValue[];
  badges: PanelBadge[];
  items: PanelItem[];
  /** The checklist is the way from the cabinet to this box or ring, not the element's own stages. */
  isPath: boolean;
  civil: ShownStage | null;
  installation: ShownStage | null;
}

const STATUS_KEY: Record<ItemStatus, MessageKey> = {
  new: 'elementChange.statusNew',
  existing: 'elementChange.statusExisting',
};

/** The value rows: shown when there is a built value or a design one to compare with. */
export function panelValues(element: ElementDrawing): PanelValue[] {
  const out: PanelValue[] = [];
  if (element.code !== null || element.planCode !== null) {
    out.push({
      field: 'code',
      labelKey: 'elementChange.code',
      built: element.code,
      plan: element.planCode,
    });
  }
  if (element.kind !== null || element.planKind !== null) {
    out.push({
      field: 'kind',
      labelKey: 'elementChange.kind',
      built: element.kind,
      plan: element.planKind,
    });
  }
  if (element.planStatus !== null) {
    out.push({
      field: 'status',
      labelKey: 'elementChange.status',
      built: null,
      plan: null,
      builtKey: STATUS_KEY[element.status],
      planKey: STATUS_KEY[element.planStatus],
    });
  }
  if (element.type === 'route' && (element.builtM !== null || element.planM !== null)) {
    out.push({
      field: 'length',
      labelKey: 'builtDrawing.panel.asBuilt',
      built: element.builtM,
      // The design's length is shown beside the built one only when something is built.
      plan: element.planM,
      metres: true,
    });
  }
  return out;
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

export function panelItems(state: DrawingState, id: string): PanelItem[] {
  return state.work.of(id).map(({ line }) => ({
    key: line.key,
    text: itemName(line),
    quantity: line.quantity,
    unit: line.unit,
    waiting: line.status !== 'approved',
  }));
}

const itemName = (line: RecordedWork): string =>
  line.group?.sub ?? line.group?.main ?? line.description;

export function panelOf(state: DrawingState, id: string): PanelModel | null {
  const element = state.elements.get(id);
  if (element === undefined) return null;
  // A box or a ring is told by its way from the cabinet; the rest by their own stages.
  const path = state.paths.get(id);
  return {
    id,
    element,
    values: panelValues(element),
    badges: panelBadges(element),
    items: panelItems(state, id),
    isPath: path !== undefined,
    civil: path === undefined ? element.civil : path.civil,
    installation: path === undefined ? element.installation : path.installation,
  };
}

/** Elements the checklist names besides the selected one (the bundle, the single, a shared stretch). */
export function stepElementIds(model: PanelModel): string[] {
  const ids = new Set<string>([model.id]);
  for (const stage of [model.civil, model.installation]) {
    for (const step of stage?.steps ?? []) ids.add(step.elementId);
  }
  return [...ids];
}
