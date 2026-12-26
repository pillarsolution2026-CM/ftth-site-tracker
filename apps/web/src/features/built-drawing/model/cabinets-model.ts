import type { MessageKey } from '@ftth/i18n';
import type { CabinetDrawing, CabinetStage, DrawingState } from '@ftth/shared';

/**
 * The cabinets of a Secondary with the state of each stage (ADR-097): ready (nothing left, all
 * accepted), finished and waiting for review, or N left, and what holds it.
 */
export interface CabinetStageRow {
  state: 'ready' | 'waiting' | 'left';
  /** `cabinets.left` carries the count. */
  count: number;
  key: MessageKey;
  icon: '✓' | '⏳' | '○';
  holding: CabinetStage['holding'];
}

export interface CabinetRow {
  key: string;
  name: string;
  elementId: string | null;
  civil: CabinetStageRow;
  installation: CabinetStageRow;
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

const rowOf = (cabinet: CabinetDrawing): CabinetRow => ({
  key: cabinet.key,
  name: cabinet.name,
  elementId: cabinet.elementId,
  civil: stageRow(cabinet.civil),
  installation: stageRow(cabinet.installation),
});

/** Cabinets in name order (digits as numbers: «1-4» before «1-10»). */
export function cabinetRows(state: DrawingState): CabinetRow[] {
  return [...state.cabinets.values()]
    .map(rowOf)
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}
