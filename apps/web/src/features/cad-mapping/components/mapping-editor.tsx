'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  MAPPING_TEXT_ROWS_LIMIT,
  type CadMappingInput,
  type CadMappingView,
  type DrawingKind,
  type PlacementDrawing,
} from '@ftth/shared';
import { ltr, type MessageKey } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { GeneralCabinetsState } from '../hooks/use-general-cabinets';
import { useMappingForm } from '../hooks/use-mapping-form';
import { solveState } from '../model/placement-form';
import { DRAFT_LABEL, placementPreview, type DrawingExtents } from '../model/placement-preview';
import { CrsPanel } from './crs-panel';
import type { DrawingGeometryState } from '../hooks/use-drawing-geometry';
import { MappingStep } from './mapping-step';
import { MappingStepper } from './mapping-stepper';
import { PlacementMap } from './placement-map';
import { PlacementPanel } from './placement-panel';
import type { DraftPoint } from './point-pairs';
import { BlockRulesTable, LayerRulesTable, TextRulesTable } from './rules-tables';

export interface MappingEditorProps {
  view: CadMappingView;
  /** The file's drawing kind (General / Secondary): decides the text roles and the zone target. */
  drawingKind?: DrawingKind | null;
  /** Items and route lines in drawing units for placing the drawing (ADR-035); null while loading. */
  drawing: PlacementDrawing | null;
  /** The CAD file's extents in drawing units: «وصّلني للرسمة» on the preview map. */
  extents?: DrawingExtents | null;
  /** The whole drawing (drawing view file): map background, «اختار من الرسمة», KMZ pairs. */
  geometry?: DrawingGeometryState | null;
  /** `cad_files:write` */
  canWrite: boolean;
  /** `design:write` */
  canBuild: boolean;
  saving: boolean;
  building: boolean;
  errorKey: MessageKey | null;
  offerReload: boolean;
  /** Resolves with the saved version, or null when the save failed. */
  onSave: (input: CadMappingInput) => Promise<number | null>;
  onBuild: (mappingVersion: number) => void;
  onReload: () => void;
  /** «من كبائن الرئيسي» of a Secondary (ADR-042 part G); omitted for a General. */
  cabinets?: GeneralCabinetsState | null;
}

/** The mapping form: CRS panel, placement, rule tables, Save and Build revision. */
export function MappingEditor({
  view,
  drawing,
  canWrite,
  canBuild,
  saving,
  building,
  errorKey,
  offerReload,
  onSave,
  onBuild,
  onReload,
  drawingKind = null,
  cabinets = null,
  extents = null,
  geometry = null,
}: MappingEditorProps) {
  const { t } = useI18n();
  const form = useMappingForm(view, drawingKind);
  const processed = view.fileStatus === 'processed';
  const editable = canWrite && processed;
  // The pair still being typed moves the preview at once (nothing is saved until «حفظ»).
  const [draft, setDraft] = useState<DraftPoint | null>(null);
  const placement = form.state.placement;
  const { projectEpsg, metresPerUnit } = form;
  const live = useMemo(() => {
    if (!draft) return { points: placement.points, solved: form.solved };
    const points = [...placement.points, { ...draft, id: DRAFT_LABEL }];
    const solved = solveState({ ...placement, points }, projectEpsg, metresPerUnit);
    return solved.ok ? { points, solved } : { points: placement.points, solved: form.solved };
  }, [draft, placement, form.solved, projectEpsg, metresPerUnit]);
  const preview = useMemo(
    () =>
      live.solved.ok
        ? placementPreview(
            drawing,
            live.points,
            live.solved.solution,
            projectEpsg,
            extents,
            geometry?.geometry?.lines,
          )
        : null,
    [drawing, live, projectEpsg, extents, geometry],
  );
  const usedPoints = placement.points.filter((point) => !point.excluded).length;
  const rulesOk = form.missingRoles.length === 0 && form.badWays.length === 0;
  const placed = usedPoints > 0 && form.solved.ok;
  const [openLayers, setOpenLayers] = useState(false);
  const [openBlocks, setOpenBlocks] = useState(false);
  const go = (anchor: string) => {
    if (anchor === 'step-layers') setOpenLayers(true);
    if (anchor === 'step-blocks') setOpenBlocks(true);
    // After the step has opened.
    requestAnimationFrame(() =>
      document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };
  const stepper = [
    {
      anchor: 'step-crs',
      title: t('mapping.crs.title'),
      state: form.epsgError ? ('todo' as const) : ('done' as const),
      status: form.epsgError ? t('mapping.stepper.missing') : `EPSG ${ltr(projectEpsg)}`,
    },
    {
      anchor: 'step-placement',
      title: t('mapping.placement.title'),
      state: placed ? ('done' as const) : ('todo' as const),
      status:
        usedPoints > 0
          ? t('mapping.step.points', { count: ltr(usedPoints) })
          : t('mapping.stepper.needPoint'),
    },
    {
      anchor: 'step-layers',
      title: t('mapping.layers.title'),
      state: rulesOk ? ('done' as const) : ('todo' as const),
      status: rulesOk ? t('mapping.stepper.ok') : t('mapping.step.missing'),
    },
    {
      anchor: 'step-blocks',
      title: t('mapping.step.blocks'),
      state: 'info' as const,
      status: t('mapping.stepper.optional'),
    },
    {
      anchor: 'step-save',
      title: t('mapping.stepper.save'),
      state: form.dirty ? ('todo' as const) : ('done' as const),
      status: form.dirty
        ? t('mapping.bar.unsaved')
        : form.canBuild
          ? t('mapping.stepper.ready')
          : t('mapping.bar.saved'),
    },
  ];

  // The suggested points go into the form once; the PM saves as usual.
  const pending = cabinets?.pending ?? null;
  const consume = cabinets?.consume;
  const applyGeneralCabinets = form.applyGeneralCabinets;
  useEffect(() => {
    if (!pending || !consume) return;
    const dropped = applyGeneralCabinets(pending.points);
    consume({ added: Math.max(0, pending.points.length - dropped), dropped });
  }, [pending, consume, applyGeneralCabinets]);

  const save = async () => {
    const prepared = form.prepareSave();
    if (!prepared) return;
    const version = await onSave(prepared.input);
    if (version !== null) form.markSaved(version, prepared.signature);
  };

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (editable && form.canSave && !saving) void save();
      }}
    >
      {!processed ? <Notice kind="info">{t('mapping.notProcessed')}</Notice> : null}
      {!canWrite ? <Notice kind="info">{t('mapping.readOnly')}</Notice> : null}

      {processed ? <MappingStepper items={stepper} onGo={go} /> : null}
      <MappingStep
        anchor="step-crs"
        number={1}
        title={t('mapping.crs.title')}
        state={form.epsgError ? 'todo' : 'done'}
        status={form.epsgError ? null : `EPSG ${ltr(projectEpsg)}`}
      >
        <CrsPanel
          detection={view.crsDetection}
          projectEpsg={view.projectEpsg}
          insUnits={view.insUnits}
          epsg={form.state.epsg}
          epsgError={form.epsgError}
          unit={form.state.unit}
          disabled={!editable}
          onEpsgChange={form.setEpsg}
        />
      </MappingStep>
      {processed ? (
        <MappingStep
          anchor="step-placement"
          number={2}
          title={t('mapping.placement.title')}
          state={usedPoints > 0 && form.solved.ok ? 'done' : 'todo'}
          status={
            usedPoints > 0
              ? t('mapping.step.points', { count: ltr(usedPoints) })
              : t('mapping.step.noPoints')
          }
        >
          <PlacementPanel
            drawing={drawing}
            state={placement}
            solved={form.solved}
            suggestedRedBelt={view.crsDetection?.suggestedSourceCrs === 'egypt_red_belt'}
            disabled={!editable}
            onSourceCrsChange={form.setSourceCrs}
            onAddPoints={form.addPoints}
            onUpdatePoint={form.updatePoint}
            onRemovePoint={form.removePoint}
            onFitScaleChange={form.setFitScaleWithTwoPoints}
            cabinets={cabinets}
            geometry={geometry}
            onDraft={setDraft}
            map={
              preview ? (
                <PlacementMap
                  preview={preview}
                  projectEpsg={projectEpsg}
                  adjust={placement.adjust}
                  truncatedAt={drawing?.truncated ? drawing.lines.length : null}
                  backgroundStatus={geometry?.status ?? 'unavailable'}
                  backgroundTruncated={geometry?.geometry?.truncated ?? false}
                  disabled={!editable}
                  onAdjust={form.setAdjust}
                  onReset={form.resetAdjust}
                />
              ) : null
            }
          />
          {canWrite ? (
            <div className="flex flex-wrap items-center gap-3 border-t border-(--color-border) pt-4">
              <Button type="submit" disabled={!editable || !form.canSave || saving || !form.dirty}>
                {saving ? t('mapping.saving') : t('mapping.placement.done')}
              </Button>
              <span className="text-sm text-(--color-textMuted)">
                {t('mapping.placement.doneHint')}
              </span>
            </div>
          ) : null}
        </MappingStep>
      ) : null}
      <MappingStep
        anchor="step-layers"
        open={openLayers}
        onOpenChange={setOpenLayers}
        number={3}
        title={t('mapping.layers.title')}
        state={rulesOk ? 'info' : 'todo'}
        status={rulesOk ? null : t('mapping.step.missing')}
        collapsible
        defaultOpen={false}
      >
        <LayerRulesTable
          view={view}
          state={form.state}
          kind={drawingKind}
          disabled={!editable}
          onChange={form.setLayerTarget}
          onAttrsChange={form.setRuleAttrs}
          onRolesChange={form.setLayerRoles}
          onWaysChange={form.setLayerWays}
          onAliasRemove={form.removeLayerAlias}
          onSuggestMeaning={form.suggestMeaning}
        />
      </MappingStep>
      <MappingStep
        anchor="step-blocks"
        open={openBlocks}
        onOpenChange={setOpenBlocks}
        number={4}
        title={t('mapping.step.blocks')}
        state="info"
        collapsible
        defaultOpen={false}
      >
        <BlockRulesTable
          view={view}
          state={form.state}
          kind={drawingKind}
          disabled={!editable}
          onChange={form.setBlockChoice}
          onAttrsChange={form.setRuleAttrs}
        />
        <TextRulesTable
          rows={form.textRows}
          state={form.state}
          disabled={!editable}
          truncated={view.texts.length >= MAPPING_TEXT_ROWS_LIMIT}
          onChange={form.setTextChoice}
          onAttrsChange={form.setRuleAttrs}
        />
      </MappingStep>

      {errorKey ? (
        <Notice kind="error">
          <p>{t(errorKey)}</p>
          {offerReload ? (
            <Button variant="outline" className="mt-2" onClick={onReload}>
              {t('mapping.error.reload')}
            </Button>
          ) : null}
        </Notice>
      ) : null}
      {form.justSavedVersion !== null ? (
        <Notice kind="success">{t('mapping.saved', { version: form.justSavedVersion })}</Notice>
      ) : null}

      {canWrite || canBuild ? (
        <div
          id="step-save"
          className="sticky bottom-0 z-20 -mx-2 flex flex-wrap items-center gap-3 rounded-t-lg border border-(--color-border) bg-(--color-surface) p-3 text-(--color-text) shadow-lg"
        >
          {canWrite ? (
            <span className="text-sm font-medium" role="status">
              {form.dirty ? (
                <>
                  <span aria-hidden="true" className="text-(--status-inProgress)">
                    ●{' '}
                  </span>
                  {t('mapping.bar.unsaved')}
                </>
              ) : (
                <>
                  <span aria-hidden="true" className="text-(--status-approved)">
                    ✓{' '}
                  </span>
                  {t('mapping.bar.saved')}
                </>
              )}
            </span>
          ) : null}
          {canWrite ? (
            <Button type="submit" disabled={!editable || !form.canSave || saving}>
              {saving ? t('mapping.saving') : t('mapping.save')}
            </Button>
          ) : null}
          {canBuild ? (
            <Button
              variant="outline"
              disabled={!processed || !form.canBuild || building || saving}
              onClick={() => {
                if (form.savedVersion !== null) onBuild(form.savedVersion);
              }}
            >
              {building ? t('mapping.building') : t('mapping.build')}
            </Button>
          ) : null}
          {canWrite && form.missingRoles.length > 0 ? (
            <span className="text-sm" role="status">
              {t('mapping.role.required', { names: form.missingRoles.join(', ') })}
            </span>
          ) : null}
          {canWrite && form.badWays.length > 0 ? (
            <span className="text-sm" role="status">
              {t('mapping.meaning.waysRequired', { names: form.badWays.join(', ') })}
            </span>
          ) : null}
          {canBuild && form.savedVersion === null ? (
            <span className="text-sm">{t('mapping.noSavedMapping')}</span>
          ) : canBuild && !form.canBuild ? (
            <span className="text-sm">{t('mapping.unsaved')}</span>
          ) : null}
        </div>
      ) : null}
      {form.savedVersion !== null ? (
        <p className="text-sm text-(--color-textMuted)">
          {t('mapping.savedVersion')}: <bdi dir="ltr">{form.savedVersion}</bdi>
        </p>
      ) : null}
    </form>
  );
}
