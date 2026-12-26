import {
  CadMappingInputSchema,
  MAPPING_TARGETS,
  MAX_BUNDLE_WAYS,
  TEXT_ROLES,
  TEXT_ROLES_BY_KIND,
  isPointFeatureType,
  isSupportedProjectEpsg,
  mappingRuleKey,
  suggestBundleWays,
  suggestTextRoles,
  textRoleFitsTarget,
  type CabinetRole,
  type CadMappingInput,
  type CadMappingView,
  type Placement,
  type DrawingKind,
  type HandholeType,
  type ItemStatus,
  type MappingRule,
  type MappingTarget,
  type TextRole,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';
import { cleanWholeNumberInput } from '../../../shared/model/typed-input';

/**
 * The layer mapping on the phone (ADR-074 part 5-C1), the web's rules in a smaller form: what each
 * LAYER becomes, its cabinet role / status / kind, what its texts mean (ADR-041) and the bundle
 * ways of a route layer, and the source EPSG. Block and text rules are kept as saved (edited on the
 * web); before the first save they take the server's suggestions, as on the web. The placement is
 * kept as saved (part 5-C2).
 */

export interface LayerForm {
  target: MappingTarget;
  role: CabinetRole | '';
  status: ItemStatus;
  kind: string;
  roles: TextRole[];
  ways: string;
  aliases: Record<string, HandholeType>;
}

export interface MappingForm {
  epsg: string;
  layers: Record<string, LayerForm>;
}

const FEATURE_TARGETS: readonly string[] = MAPPING_TARGETS.filter(
  (target) => !['label', 'zone', 'connector_mark', 'background', 'ignore'].includes(target),
);
export const isFeatureTarget = (target: string): boolean => FEATURE_TARGETS.includes(target);

/** Targets a layer may take in a file of this kind: `zone` and `connector_mark` only in a Secondary. */
export function layerTargetsFor(kind: DrawingKind | null, current: MappingTarget): MappingTarget[] {
  return MAPPING_TARGETS.filter(
    (target) =>
      (target !== 'zone' && target !== 'connector_mark') ||
      kind === 'secondary' ||
      current === target,
  );
}

/** Roles to offer: the kind's roles that fit the target, plus any already chosen. */
export function roleOptionsFor(
  kind: DrawingKind | null,
  target: string,
  chosen: readonly TextRole[],
): TextRole[] {
  const allowed = kind === null ? [] : TEXT_ROLES_BY_KIND[kind];
  return TEXT_ROLES.filter(
    (role) => chosen.includes(role) || (allowed.includes(role) && textRoleFitsTarget(role, target)),
  );
}

export function targetLabelKey(target: MappingTarget): MessageKey {
  return isFeatureTarget(target)
    ? (`featureType.${target}` as MessageKey)
    : (`mapping.target.${target as 'label' | 'zone' | 'connector_mark' | 'background' | 'ignore'}` as MessageKey);
}

// ---------- EPSG ----------

export type EpsgParse = { ok: true; value: number } | { ok: false; error: MessageKey };

export function parseEpsg(text: string): EpsgParse {
  const trimmed = cleanWholeNumberInput(text);
  if (trimmed === '') return { ok: false, error: 'mapping.crs.epsgRequired' };
  if (!/^\d{1,6}$/.test(trimmed)) return { ok: false, error: 'mapping.crs.epsgUnsupported' };
  const value = Number(trimmed);
  return isSupportedProjectEpsg(value)
    ? { ok: true, value }
    : { ok: false, error: 'mapping.crs.epsgUnsupported' };
}

/** Saved mapping, else the detection's suggestion, else the project CRS when supported. */
export function initialEpsgText(view: CadMappingView): string {
  const first = [
    view.mapping?.crsEpsg ?? null,
    view.crsDetection?.suggestedEpsg ?? null,
    view.projectEpsg,
  ].find((value) => value !== null && isSupportedProjectEpsg(value));
  return first === undefined || first === null ? '' : String(first);
}

// ---------- the form ----------

const WAYS_TEXT = /^[1-9]\d{0,2}$/;

/** Ways as a number; null when empty or not a whole number 1…288. */
export function parseWays(text: string): number | null {
  const value = cleanWholeNumberInput(text);
  if (!WAYS_TEXT.test(value)) return null;
  const ways = Number(value);
  return ways <= MAX_BUNDLE_WAYS ? ways : null;
}

function suggestLayer(
  view: CadMappingView,
  kind: DrawingKind | null,
  layer: string,
  target: string,
): Pick<LayerForm, 'roles' | 'ways'> {
  const ways = target === 'route' ? suggestBundleWays(layer) : null;
  const roles =
    kind === null
      ? []
      : suggestTextRoles(
          kind,
          target,
          view.texts.filter((r) => r.layer === layer),
        );
  return { roles, ways: ways === null ? '' : String(ways) };
}

/**
 * Starting values: the saved layer rule, else the name-based suggestion with suggested text roles
 * and ways (nothing is stored until the user saves).
 */
export function initialForm(view: CadMappingView, kind: DrawingKind | null): MappingForm {
  const saved = new Map<string, Extract<MappingRule, { source: 'layer' }>>();
  for (const rule of view.mapping?.rules ?? [])
    if (rule.source === 'layer') saved.set(rule.layer, rule);
  const layers: Record<string, LayerForm> = {};
  for (const row of view.layers) {
    const rule = saved.get(row.name);
    if (rule) {
      layers[row.name] = {
        target: rule.target,
        role: rule.role ?? '',
        status: rule.status ?? 'new',
        kind: rule.kind ?? '',
        roles: [...(rule.textRoles ?? [])],
        ways: rule.ways === undefined ? '' : String(rule.ways),
        aliases: { ...rule.handholeTypeAliases },
      };
    } else {
      const target = row.suggestedTarget;
      const suggested =
        view.mapping === null
          ? suggestLayer(view, kind, row.name, target)
          : { roles: [], ways: '' };
      layers[row.name] = { target, role: '', status: 'new', kind: '', aliases: {}, ...suggested };
    }
  }
  return { epsg: initialEpsgText(view), layers };
}

/**
 * A new target for a layer: roles that no longer fit are dropped, ways only stay on a route, the
 * cabinet role only on a cabinet, kind and status only on a feature type.
 */
export function withTarget(layer: LayerForm, target: MappingTarget): LayerForm {
  return {
    ...layer,
    target,
    role: target === 'cabinet' ? layer.role : '',
    kind: isFeatureTarget(target) ? layer.kind : '',
    status: isFeatureTarget(target) ? layer.status : 'new',
    roles: layer.roles.filter((role) => textRoleFitsTarget(role, target)),
    ways: target === 'route' ? layer.ways : '',
  };
}

export const toggleRole = (roles: readonly TextRole[], role: TextRole): TextRole[] =>
  roles.includes(role) ? roles.filter((r) => r !== role) : [...roles, role];

/** Block and text rules sent unchanged: the saved ones, else the server's point suggestions. */
export function otherRules(view: CadMappingView): MappingRule[] {
  if (view.mapping !== null) return view.mapping.rules.filter((rule) => rule.source !== 'layer');
  const rules: MappingRule[] = [];
  for (const block of view.blocks) {
    if (block.suggestedTarget !== null && isPointFeatureType(block.suggestedTarget)) {
      rules.push({ source: 'block', block: block.name, target: block.suggestedTarget });
    }
  }
  for (const row of view.texts) {
    if (row.suggestedTarget !== null && isPointFeatureType(row.suggestedTarget)) {
      rules.push({
        source: 'text',
        layer: row.layer,
        text: row.text.trim(),
        target: row.suggestedTarget,
      });
    }
  }
  return rules;
}

function layerRule(name: string, layer: LayerForm): MappingRule {
  const feature = isFeatureTarget(layer.target);
  const kind = layer.kind.trim();
  const roles = TEXT_ROLES.filter(
    (role) => layer.roles.includes(role) && textRoleFitsTarget(role, layer.target),
  );
  const ways = layer.target === 'route' ? parseWays(layer.ways) : null;
  const aliases = roles.includes('handhole_type') ? layer.aliases : {};
  return {
    source: 'layer',
    layer: name,
    target: layer.target,
    ...(feature && kind ? { kind } : {}),
    ...(feature && layer.status === 'existing' ? { status: layer.status } : {}),
    ...(layer.target === 'cabinet' && layer.role ? { role: layer.role } : {}),
    ...(roles.length > 0 ? { textRoles: roles } : {}),
    ...(ways !== null ? { ways } : {}),
    ...(Object.keys(aliases).length > 0 ? { handholeTypeAliases: aliases } : {}),
  };
}

export type FormCheck =
  | { ok: true; input: CadMappingInput }
  | { ok: false; key: MessageKey; params?: Record<string, string> };

/** The PUT body, or why save stays off (the web's texts). */
export function buildInput(
  view: CadMappingView,
  form: MappingForm,
  kind: DrawingKind | null,
  /** The placement form's payload (5-C2); left out, the saved placement is kept. */
  placement?: Placement | null,
): FormCheck {
  const epsg = parseEpsg(form.epsg);
  if (!epsg.ok) return { ok: false, key: epsg.error };
  const names = view.layers.map((row) => row.name);
  const noRole = names.filter((n) => form.layers[n]?.target === 'cabinet' && !form.layers[n]?.role);
  if (noRole.length > 0) {
    return { ok: false, key: 'mapping.role.required', params: { names: noRole.join(', ') } };
  }
  const badWays = names.filter((n) => {
    const layer = form.layers[n];
    return layer?.target === 'route' && layer.ways.trim() !== '' && parseWays(layer.ways) === null;
  });
  if (badWays.length > 0) {
    return {
      ok: false,
      key: 'mapping.meaning.waysRequired',
      params: { names: badWays.join(', ') },
    };
  }
  const zoneInGeneral =
    kind !== 'secondary' && names.some((n) => form.layers[n]?.target === 'zone');
  if (zoneInGeneral) return { ok: false, key: 'mapping.error.ZONE_NOT_FOR_KIND' };
  const markInGeneral =
    kind !== 'secondary' && names.some((n) => form.layers[n]?.target === 'connector_mark');
  if (markInGeneral) return { ok: false, key: 'mapping.error.CONNECTOR_MARK_NOT_FOR_KIND' };
  const allowed = kind === null ? null : TEXT_ROLES_BY_KIND[kind];
  if (allowed && names.some((n) => form.layers[n]?.roles.some((role) => !allowed.includes(role)))) {
    return { ok: false, key: 'mapping.error.ROLE_NOT_FOR_KIND' };
  }

  const rules: MappingRule[] = [];
  for (const row of view.layers) {
    const layer = form.layers[row.name];
    if (layer) rules.push(layerRule(row.name, layer));
  }
  const seen = new Set<string>();
  const unique = [...rules, ...otherRules(view)].filter((rule) => {
    const key = mappingRuleKey(rule);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const parsed = CadMappingInputSchema.safeParse({
    rules: unique,
    crsEpsg: epsg.value,
    drawingUnit: view.mapping?.drawingUnit ?? 'm',
    version: view.mapping?.version ?? null,
    placement: placement === undefined ? (view.mapping?.placement ?? null) : placement,
  });
  return parsed.success
    ? { ok: true, input: parsed.data }
    : { ok: false, key: 'errors.VALIDATION_FAILED' };
}

/** Stable text of the form, to tell whether anything changed since it was read. */
export function formSignature(form: MappingForm): string {
  return JSON.stringify([
    form.epsg.trim(),
    Object.entries(form.layers)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, l]) => [
        name,
        l.target,
        l.role,
        l.status,
        l.kind.trim(),
        TEXT_ROLES.filter((r) => l.roles.includes(r)),
        l.ways.trim(),
      ]),
  ]);
}

/** Layers in the order the screen shows them: the most drawn first, empty layers last. */
export function sortedLayers(view: CadMappingView) {
  return [...view.layers].sort(
    (a, b) => b.entityTotal - a.entityTotal || a.name.localeCompare(b.name),
  );
}

// ---------- errors ----------

const CONFLICT_REASONS = [
  'VERSION_MISMATCH',
  'NOT_PROCESSED',
  'NO_MAPPING',
  'MAPPING_VERSION_MISMATCH',
  'REVISION_IN_PROGRESS',
  'NOT_CURRENT_VERSION',
] as const;
const KIND_REASONS = [
  'ROLE_NOT_FOR_KIND',
  'ZONE_NOT_FOR_KIND',
  'CONNECTOR_MARK_NOT_FOR_KIND',
] as const;

const reasonOf = (error: ApiError): unknown =>
  (error.details as { reason?: unknown } | undefined)?.reason;

/** A failed save / build in words; `reload` when the saved mapping moved on. */
export function mappingError(error: unknown): { key: MessageKey; reload: boolean } {
  if (!(error instanceof ApiError)) return { key: 'errors.INTERNAL', reload: false };
  const reason = reasonOf(error);
  if (error.code === 'CONFLICT') {
    const known = CONFLICT_REASONS.find((r) => r === reason);
    if (known) {
      return {
        key: `mapping.error.${known}`,
        reload: known === 'VERSION_MISMATCH' || known === 'MAPPING_VERSION_MISMATCH',
      };
    }
  }
  if (error.code === 'VALIDATION_FAILED') {
    const known = KIND_REASONS.find((r) => r === reason);
    if (known) return { key: `mapping.error.${known}`, reload: false };
  }
  return { key: `errors.${error.code}`, reload: false };
}
