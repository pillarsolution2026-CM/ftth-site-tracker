import { describe, expect, it } from 'vitest';
import {
  CadMappingInputSchema,
  suggestBlockTarget,
  suggestLayerTarget,
  suggestTextTarget,
} from '../cad/cad-mapping.schemas.js';
import { CadJobSchema } from '../cad/cad-job.schemas.js';
import { isSupportedProjectEpsg } from '../cad/crs-detection.schemas.js';
import { drawingUnitFromInsUnits, METRES_PER_UNIT } from '../cad/drawing-units.js';
import { hasPermission } from '../auth/permissions.js';
import {
  DesignRevisionCountsSchema,
  PublishDesignRevisionRequestSchema,
  ReviewTextLinkRequestSchema,
  tileSignaturePayload,
} from './design-revision.schemas.js';
import { classifyLinkText, TEXT_LINK_TARGETS } from './text-link.js';

const baseMapping = { crsEpsg: 32636, drawingUnit: 'm', version: null } as const;

describe('CadMappingInputSchema', () => {
  it('accepts layer, block and text rules', () => {
    const parsed = CadMappingInputSchema.parse({
      ...baseMapping,
      rules: [
        { source: 'layer', layer: 'N_DUC_CBL', target: 'route' },
        { source: 'block', block: 'sub', target: 'box' },
        { source: 'text', layer: 'RRR', text: ' NEW-HHI ', target: 'hhi' },
      ],
    });
    expect(parsed.rules[2]).toMatchObject({ text: 'NEW-HHI' });
  });

  it('requires a drawing unit (no default, ADR-018)', () => {
    const input = { crsEpsg: 32636, version: null, rules: [] };
    expect(CadMappingInputSchema.safeParse(input).success).toBe(false);
  });

  it('rejects a route target on a block or text rule', () => {
    for (const rule of [
      { source: 'block', block: 'sub', target: 'route' },
      { source: 'text', layer: 'RRR', text: 'x', target: 'route' },
    ]) {
      expect(CadMappingInputSchema.safeParse({ ...baseMapping, rules: [rule] }).success).toBe(
        false,
      );
    }
  });

  it('rejects duplicate rules (text compared case-insensitively)', () => {
    const result = CadMappingInputSchema.safeParse({
      ...baseMapping,
      rules: [
        { source: 'text', layer: 'RRR', text: 'NEW-HHI', target: 'hhi' },
        { source: 'text', layer: 'RRR', text: 'new-hhi', target: 'box' },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('accepts only WGS 84 / UTM EPSG codes', () => {
    expect(isSupportedProjectEpsg(32636)).toBe(true);
    expect(isSupportedProjectEpsg(32738)).toBe(true);
    expect(isSupportedProjectEpsg(4326)).toBe(false);
    expect(isSupportedProjectEpsg(3857)).toBe(false);
    expect(
      CadMappingInputSchema.safeParse({ ...baseMapping, crsEpsg: 4326, rules: [] }).success,
    ).toBe(false);
  });
});

describe('suggestions (plan examples)', () => {
  it.each([
    ['N_DUC_CBL', 'route'],
    ['sub', 'box'],
    ['jont 144', 'joint'],
    ['CAP F36', 'label'],
    ['N-CABLE-TXT', 'label'],
    ['building', 'background'],
    ['tx', 'background'],
  ])('layer %s → %s', (name, target) => {
    expect(suggestLayerTarget(name).target).toBe(target);
  });

  it('suggests the connector marks of a Secondary only (ADR-097)', () => {
    expect(suggestLayerTarget('Duct Connector', 'secondary').target).toBe('connector_mark');
    expect(suggestLayerTarget('Bundle End', 'secondary').target).toBe('connector_mark');
    expect(suggestLayerTarget('Duct Connector', 'general').target).toBe('background');
    expect(suggestLayerTarget('Duct Connector').target).toBe('background');
  });

  it('suggests blocks and texts', () => {
    expect(suggestBlockTarget('sub')).toBe('box');
    expect(suggestBlockTarget('JONT 144')).toBe('joint');
    expect(suggestBlockTarget('144')).toBeNull();
    expect(suggestTextTarget('NEW-HHI')).toBe('hhi');
    expect(suggestTextTarget('HHI 5')).toBeNull();
  });
});

describe('text link patterns', () => {
  it.each([
    ['F 36 C', 'cable'],
    ['F144C', 'cable'],
    ['1X2Way16/12', 'duct'],
    ['150.0M', 'length'],
    ['85 m', 'length'],
    ['1-1', 'box_id'],
    ['3 - 3', 'box_id'],
    ['12B', 'box_bpu'],
    ['4 U', 'box_bpu'],
    ['NEW-HHI', 'other'],
    ['F 36 C extra', 'other'],
  ])('%s → %s', (text, kind) => {
    expect(classifyLinkText(text)).toBe(kind);
  });

  it('links cable/duct/length to routes and box ids to boxes', () => {
    expect(TEXT_LINK_TARGETS.length).toEqual(['route']);
    expect(TEXT_LINK_TARGETS.box_id).toEqual(['box']);
  });
});

describe('drawing units', () => {
  it('maps $INSUNITS codes without guessing', () => {
    expect(drawingUnitFromInsUnits(1)).toBe('in');
    expect(drawingUnitFromInsUnits(6)).toBe('m');
    expect(drawingUnitFromInsUnits(0)).toBeNull();
    expect(drawingUnitFromInsUnits(3)).toBeNull();
    expect(drawingUnitFromInsUnits(null)).toBeNull();
    expect(METRES_PER_UNIT.in).toBe('0.0254');
  });
});

describe('revision requests', () => {
  it('publish acknowledgement defaults to false', () => {
    expect(PublishDesignRevisionRequestSchema.parse({})).toEqual({ acknowledgeOpenItems: false });
  });

  it('review actions', () => {
    expect(ReviewTextLinkRequestSchema.safeParse({ action: 'reject' }).success).toBe(true);
    expect(ReviewTextLinkRequestSchema.safeParse({ action: 'guess' }).success).toBe(false);
  });

  it('build-revision job is part of the job union', () => {
    const job = CadJobSchema.parse({
      id: '00000000-0000-4000-8000-000000000001',
      type: 'cad.build_revision',
      revisionId: '00000000-0000-4000-8000-000000000002',
      projectId: '00000000-0000-4000-8000-000000000003',
      cadFileId: '00000000-0000-4000-8000-000000000004',
      attempt: 1,
      enqueuedAt: '2026-10-28T10:00:00.000Z',
    });
    expect(job.type).toBe('cad.build_revision');
  });

  it('tile signature payload is stable', () => {
    expect(tileSignaturePayload('design_features', 'p', 'r', 10)).toBe('design_features|p|r|10');
  });

  it('design permissions: pm writes, qc reads, supervisor only via sync (ADR-054), contractor nothing', () => {
    expect(hasPermission(['pm'], 'design:write')).toBe(true);
    expect(hasPermission(['qc'], 'design:read')).toBe(true);
    expect(hasPermission(['supervisor'], 'design:read')).toBe(false);
    expect(hasPermission(['supervisor'], 'design:write')).toBe(false);
    expect(hasPermission(['contractor'], 'design:read')).toBe(false);
  });
});

describe('cabinets, rings and rule attributes (ADR-033/034)', () => {
  const parse = (rule: Record<string, unknown>) =>
    CadMappingInputSchema.safeParse({ ...baseMapping, rules: [rule] }).success;

  it('accepts kind, status and a cabinet role', () => {
    expect(parse({ source: 'layer', layer: 'SUB', target: 'cabinet', role: 'sub' })).toBe(true);
    expect(parse({ source: 'block', block: 'Main Cab', target: 'cabinet', role: 'main' })).toBe(
      true,
    );
    expect(parse({ source: 'layer', layer: 'D4', target: 'route', kind: '4 way' })).toBe(true);
    expect(parse({ source: 'layer', layer: 'HH', target: 'hhi', status: 'existing' })).toBe(true);
    expect(parse({ source: 'layer', layer: 'R', target: 'ring' })).toBe(true);
  });

  it('rejects a cabinet without role, a role elsewhere and attributes on non-features', () => {
    expect(parse({ source: 'layer', layer: 'SUB', target: 'cabinet' })).toBe(false);
    expect(parse({ source: 'layer', layer: 'B', target: 'box', role: 'main' })).toBe(false);
    expect(parse({ source: 'layer', layer: 'L', target: 'label', kind: 'x' })).toBe(false);
    expect(parse({ source: 'layer', layer: 'H', target: 'hhi', status: 'old' })).toBe(false);
  });

  it('lets rings and cabinets receive unreadable or other texts like every type', () => {
    expect(TEXT_LINK_TARGETS.other).toContain('cabinet');
    expect(TEXT_LINK_TARGETS.unreadable).toContain('ring');
  });
});

describe('revision counts stored before cabinets and rings', () => {
  it('reads the missing new types as 0 instead of rejecting the counts', () => {
    const old = { features: { route: 1, box: 2, hhi: 1, joint: 0, mh: 0 }, routeLengthM: '12.5' };
    expect(DesignRevisionCountsSchema.parse(old).features).toEqual({
      ...old.features,
      cabinet: 0,
      ring: 0,
    });
    expect(
      DesignRevisionCountsSchema.safeParse({ features: { route: 1 }, routeLengthM: '1' }).success,
    ).toBe(false);
  });
});
