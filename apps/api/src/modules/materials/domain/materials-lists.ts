import {
  BASE_MATERIALS,
  MATERIAL_KIND_INFO,
  effectiveMaterial,
  materialNameKey,
  type MaterialChoice,
  type MaterialEntry,
  type MaterialRow,
  type MaterialWarning,
} from '@ftth/shared';

/** One append-only row of the base list's changes (oldest = lowest seq). */
export interface BaseChange extends MaterialEntry {
  seq: number;
  key: string;
  active: boolean;
}

/** The latest choice of a name: its version and what it says (null = back to the rule). */
export interface ChoiceState {
  version: number;
  choice: MaterialChoice | null;
}

export type ChoiceMap = ReadonlyMap<string, ChoiceState>;

export interface ListedMaterial extends MaterialEntry {
  key: string;
}

const DEFAULT_KEYS: ReadonlySet<string> = new Set(
  BASE_MATERIALS.map((entry) => materialNameKey(entry.name)),
);

/** The latest change of each key (changes in any order). */
function latestByKey(changes: readonly BaseChange[]): Map<string, BaseChange> {
  const latest = new Map<string, BaseChange>();
  for (const change of changes) {
    const seen = latest.get(change.key);
    if (seen === undefined || change.seq > seen.seq) latest.set(change.key, change);
  }
  return latest;
}

/**
 * The base list in force: the system's list overlaid by the latest change of each key. A default
 * keeps its place (with its new name / unit when added again after being taken out); materials
 * added by the admin follow in the order they were last added.
 */
export function buildBaseList(changes: readonly BaseChange[]): ListedMaterial[] {
  const latest = latestByKey(changes);
  const list: ListedMaterial[] = [];
  const seenDefaults = new Set<string>();
  for (const entry of BASE_MATERIALS) {
    const key = materialNameKey(entry.name);
    if (seenDefaults.has(key)) continue;
    seenDefaults.add(key);
    const change = latest.get(key);
    if (change === undefined) list.push({ key, ...entry });
    else if (change.active) list.push({ key, name: change.name, unit: change.unit });
  }
  const additions = [...latest.values()]
    .filter((change) => change.active && !DEFAULT_KEYS.has(change.key))
    .sort((a, b) => a.seq - b.seq);
  for (const change of additions) {
    list.push({ key: change.key, name: change.name, unit: change.unit });
  }
  return list;
}

/** True when the base list in force holds `key`, given every change of that key. */
export function isInBaseList(key: string, changesOfKey: readonly BaseChange[]): boolean {
  const change = latestByKey(changesOfKey).get(key);
  if (change !== undefined) return change.active;
  return DEFAULT_KEYS.has(key);
}

/**
 * Rows of a list with the state of each material. `contractMains` (the works main groups of the
 * contract's BOQ) is null for the base list, which has no `no_works_group` warning.
 */
export function buildRows(
  entries: readonly ListedMaterial[],
  choices: ChoiceMap,
  contractMains: ReadonlySet<string> | null,
): MaterialRow[] {
  return entries.map((entry) => {
    const choice = choices.get(entry.key);
    const state = effectiveMaterial(entry.name, choice?.choice ?? null);
    let warning: MaterialWarning | null = null;
    if (state.kind === null) warning = 'unread';
    else if (contractMains !== null && (state.main === null || !contractMains.has(state.main))) {
      warning = 'no_works_group';
    }
    return {
      key: entry.key,
      name: entry.name,
      unit: entry.unit,
      state,
      warning,
      choiceVersion: choice?.version ?? 0,
    };
  });
}

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Works main groups of every contract BOQ and of the known kinds, sorted (for the picker). */
export function knownMains(boqMains: Iterable<string>): string[] {
  const all = new Set<string>(boqMains);
  for (const info of Object.values(MATERIAL_KIND_INFO)) {
    if (info.main !== null) all.add(info.main);
  }
  return [...all].sort(byName);
}
