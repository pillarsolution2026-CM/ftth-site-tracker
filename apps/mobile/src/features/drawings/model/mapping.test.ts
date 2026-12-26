import { ApiError } from '../../auth/api/api-client';
import {
  buildInput,
  formSignature,
  initialForm,
  layerTargetsFor,
  mappingError,
  otherRules,
  parseEpsg,
  parseWays,
  roleOptionsFor,
  withTarget,
} from './mapping';
import { mappingView, savedMapping } from './drawings-fixtures';

describe('mapping model (ADR-074 part 5-C1)', () => {
  it('starts from the suggestion before the first save, with suggested ways', () => {
    const form = initialForm(mappingView(), 'general');
    expect(form.epsg).toBe('32636');
    expect(form.layers['ROUTE-12W']?.target).toBe('route');
    expect(form.layers['ROUTE-12W']?.ways).toBe('12');
  });

  it('starts from the saved rules once saved', () => {
    const form = initialForm(mappingView({ mapping: savedMapping() }), 'general');
    expect(form.layers['ROUTE-12W']).toMatchObject({ target: 'route', ways: '12' });
    expect(otherRules(mappingView({ mapping: savedMapping() }))).toEqual([
      { source: 'block', block: 'HH', target: 'mh' },
    ]);
  });

  it('drops what no longer fits a new target', () => {
    const layer = {
      target: 'route' as const,
      role: '' as const,
      status: 'existing' as const,
      kind: '12w',
      roles: ['bundle_label' as const],
      ways: '12',
      aliases: {},
    };
    expect(withTarget(layer, 'ignore')).toMatchObject({
      roles: [],
      ways: '',
      kind: '',
      status: 'new',
    });
    expect(withTarget(layer, 'label').roles).toEqual(['bundle_label']);
  });

  it('checks EPSG, ways, cabinet role and kind before saving', () => {
    const view = mappingView();
    const form = initialForm(view, 'general');
    const cabLayer = form.layers.CAB;
    if (!cabLayer) throw new Error('fixture');
    expect(parseEpsg('4326').ok).toBe(false);
    expect(parseEpsg('').ok).toBe(false);
    expect(parseWays('300')).toBeNull();
    // Typed on an iPhone with the Arabic keyboard (owner trial 2026-12-07).
    expect(parseWays('٢٤')).toBe(24);
    expect(parseWays('\u200E24\u200E')).toBe(24);
    expect(parseEpsg('٣٢٦٣٦')).toEqual({ ok: true, value: 32636 });
    expect(parseEpsg('\u206632636\u2069')).toEqual({ ok: true, value: 32636 });
    expect(buildInput(view, { ...form, epsg: '999' }, 'general')).toMatchObject({ ok: false });
    const cab = {
      ...form,
      layers: { ...form.layers, CAB: withTarget(cabLayer, 'cabinet') },
    };
    expect(buildInput(view, cab, 'general')).toMatchObject({
      ok: false,
      key: 'mapping.role.required',
    });
    const zone = { ...form, layers: { ...form.layers, CAB: withTarget(cabLayer, 'zone') } };
    const mark = {
      ...form,
      layers: { ...form.layers, CAB: withTarget(cabLayer, 'connector_mark') },
    };
    expect(buildInput(view, mark, 'general')).toMatchObject({
      ok: false,
      key: 'mapping.error.CONNECTOR_MARK_NOT_FOR_KIND',
    });
    expect(buildInput(view, zone, 'general')).toMatchObject({
      ok: false,
      key: 'mapping.error.ZONE_NOT_FOR_KIND',
    });
    const ok = buildInput(view, form, 'general');
    expect(ok.ok).toBe(true);
    expect(layerTargetsFor('general', 'route')).not.toContain('zone');
    expect(layerTargetsFor('general', 'route')).not.toContain('connector_mark');
    expect(layerTargetsFor('secondary', 'route')).toContain('connector_mark');
    expect(layerTargetsFor('secondary', 'route')).toContain('zone');
    expect(roleOptionsFor('general', 'hhi', [])).toEqual(['handhole_type', 'handhole_number']);
  });

  it('keeps the saved version, unit and placement', () => {
    const view = mappingView({ mapping: savedMapping({ drawingUnit: 'mm' }) });
    const result = buildInput(view, initialForm(view, 'general'), 'general');
    expect(result).toMatchObject({
      ok: true,
      input: { version: 3, drawingUnit: 'mm', placement: null },
    });
    const form = initialForm(view, 'general');
    expect(formSignature(form)).toBe(formSignature(initialForm(view, 'general')));
  });

  it('words save and build refusals', () => {
    const conflict = (reason: string) => new ApiError('CONFLICT', 409, 'x', { reason });
    expect(mappingError(conflict('VERSION_MISMATCH'))).toEqual({
      key: 'mapping.error.VERSION_MISMATCH',
      reload: true,
    });
    expect(mappingError(conflict('REVISION_IN_PROGRESS')).reload).toBe(false);
    expect(
      mappingError(new ApiError('VALIDATION_FAILED', 422, 'x', { reason: 'ROLE_NOT_FOR_KIND' }))
        .key,
    ).toBe('mapping.error.ROLE_NOT_FOR_KIND');
    expect(mappingError(new Error('x')).key).toBe('errors.INTERNAL');
  });
});
