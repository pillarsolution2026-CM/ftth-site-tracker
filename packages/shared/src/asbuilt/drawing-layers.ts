import type { MappingRule } from '../cad/cad-mapping.schemas.js';
import { FeatureTypeSchema, type FeatureType } from '../design/feature-types.js';
import type { DrawingLayer } from './drawing-state.schemas.js';

/**
 * The layers of a drawing that draw a network element, with what the frozen mapping of its revision
 * says of them (ADR-097): a new element put on one gets that type, ways and state. The first rule
 * of a layer and type counts, as in the drawing itself.
 */
export function drawingLayersOf(rules: readonly MappingRule[]): DrawingLayer[] {
  const out = new Map<string, DrawingLayer>();
  for (const rule of rules) {
    if (rule.source !== 'layer') continue;
    const type = FeatureTypeSchema.safeParse(rule.target);
    if (!type.success || out.has(`${rule.layer}|${type.data}`)) continue;
    out.set(`${rule.layer}|${type.data}`, {
      layer: rule.layer,
      type: type.data,
      ways: type.data === 'route' ? (rule.ways ?? null) : null,
      kind: rule.kind ?? null,
      status: rule.status ?? 'new',
    });
  }
  return [...out.values()];
}

export function layerOf(
  layers: readonly DrawingLayer[],
  layer: string,
  type: FeatureType,
): DrawingLayer | null {
  return layers.find((known) => known.layer === layer && known.type === type) ?? null;
}
