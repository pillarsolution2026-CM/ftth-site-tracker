'use client';

import { useMemo } from 'react';
import { Button } from '@/shared/ui/button';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { EmptyList, LoadingState } from '@/shared/ui/list-state';
import { Notice } from '@/shared/ui/notice';
import { ExportsPanel } from '@/features/asbuilt-review/components/exports-panel';
import { useI18n } from '@/shared/i18n/locale-provider';
import { elementBounds } from '../model/built-layers';
import { pickableElements } from '../model/pick';
import { useBuiltDrawing } from '../hooks/use-built-drawing';
import { BuiltCanvas } from './built-canvas';
import { BuiltLegend } from './legend';
import { CabinetsList } from './cabinets-list';
import { DrawingPickers } from './drawing-pickers';
import { ElementPanel } from './element-panel';

/** «رسمة الأزبلت»: the design faint, every recorded work filling it with its texts (ADR-097). */
export function BuiltDrawingTab({
  projectId,
  initialDrawingId,
}: {
  projectId: string;
  initialDrawingId: string | null;
}) {
  const { t } = useI18n();
  const drawing = useBuiltDrawing(projectId, initialDrawingId);
  const { source, state, scene, layers } = drawing;
  const features = useMemo(() => (state === null ? [] : pickableElements(state)), [state]);
  const fitTo = useMemo(() => (source === null ? null : elementBounds(source)), [source]);

  if (!drawing.canRead) return <ErrorNotice code="FORBIDDEN" />;
  if (drawing.listError) {
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorNotice code={drawing.listError} />
        <Button variant="outline" onClick={drawing.reloadList}>
          {t('builtDrawing.retry')}
        </Button>
      </div>
    );
  }
  if (drawing.listLoading) return <LoadingState />;
  const exportPanel = (
    <ExportsPanel projectId={projectId} openDrawingId={drawing.drawing?.drawingId ?? null} />
  );
  if (drawing.items.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <EmptyList>{t('builtDrawing.empty')}</EmptyList>
        {exportPanel}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold">{t('builtDrawing.title')}</h1>
        <p className="m-0 text-(--color-textMuted)">{t('builtDrawing.intro')}</p>
      </div>
      <DrawingPickers
        sites={drawing.sites}
        siteKey={drawing.siteKey}
        drawings={drawing.drawings}
        drawingId={drawing.drawing?.drawingId ?? null}
        onSite={drawing.pickSite}
        onDrawing={drawing.pickDrawing}
      />
      {drawing.stateError ? (
        <div className="flex flex-col items-start gap-3">
          <ErrorNotice code={drawing.stateError} />
          <Button variant="outline" onClick={drawing.reloadState}>
            {t('builtDrawing.retry')}
          </Button>
        </div>
      ) : null}
      {drawing.stateLoading ? <LoadingState /> : null}
      {drawing.background !== null ? (
        <Notice kind="info" live={false}>
          {t(`builtDrawing.background.${drawing.background}`)}
        </Notice>
      ) : null}
      {source && state && scene && layers ? (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <div className="flex min-w-0 flex-col gap-3">
              <BuiltCanvas
                layers={layers}
                scene={scene}
                state={state}
                features={features}
                fitTo={fitTo}
                selectedId={drawing.selectedId}
                onPick={drawing.select}
                showTexts={drawing.showTexts}
                onShowTexts={drawing.setShowTexts}
                showOriginal={drawing.showOriginal}
                onShowOriginal={drawing.setShowOriginal}
                focus={drawing.focus}
              />
              <BuiltLegend />
            </div>
            {drawing.panel ? (
              <ElementPanel
                model={drawing.panel}
                name={drawing.selectedName}
                names={drawing.names}
                onClose={() => drawing.select(null)}
              />
            ) : (
              <p className="m-0 text-(--color-textMuted)">{t('builtDrawing.panel.none')}</p>
            )}
          </div>
          {source.drawing.kind === 'secondary' ? (
            <CabinetsList
              rows={drawing.cabinets}
              names={drawing.cabinetNames}
              selectedId={drawing.selectedId}
              onSelect={drawing.selectFromList}
            />
          ) : null}
        </>
      ) : null}
      {exportPanel}
    </div>
  );
}
