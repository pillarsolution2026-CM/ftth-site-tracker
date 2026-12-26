'use client';

import type { AsBuiltDrawingListResponse, AsBuiltExport } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { Select } from '@/shared/ui/form-controls';
import { Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatBytes, formatDateTime } from '@/shared/lib/format';
import { useExports } from '../hooks/use-exports';
import { ExportStatusBadge } from './edit-status-badge';
import type { MessageKey } from '@ftth/i18n';

type DrawingChoice = Pick<
  AsBuiltDrawingListResponse['items'][number],
  'drawingId' | 'siteName' | 'kind' | 'ordinal' | 'revNo'
>;

type Translate = ReturnType<typeof useI18n>['t'];

/** «site · General or Secondary with its number · revision» as the picker and the table show it. */
function drawingText(t: Translate, drawing: Omit<DrawingChoice, 'drawingId'>): string {
  const kind = t(`drawingKind.badge.${drawing.kind}`);
  return [
    drawing.siteName ?? t('asbuiltReview.exports.noSite'),
    drawing.kind === 'secondary' ? `${kind} ${drawing.ordinal}` : kind,
    t('builtDrawing.picker.revision', { revNo: drawing.revNo }),
  ].join(' · ');
}

export interface ExportsPanelViewProps {
  items: AsBuiltExport[] | null;
  /** The published drawings to export one of; empty: the server takes the General published last. */
  drawings?: readonly DrawingChoice[];
  drawingId?: string | null;
  onDrawing?: (drawingId: string) => void;
  running: boolean;
  requesting: boolean;
  errorKey: MessageKey | null;
  onRequest: () => void;
  fileUrl: (id: string) => string;
}

export function ExportsPanelView({
  items,
  drawings = [],
  drawingId = null,
  onDrawing = () => undefined,
  running,
  requesting,
  errorKey,
  onRequest,
  fileUrl,
}: ExportsPanelViewProps) {
  const { t, locale } = useI18n();
  return (
    <Card>
      <section aria-labelledby="asbuilt-exports-title" className="flex flex-col gap-3">
        <h2 id="asbuilt-exports-title" className="text-lg font-semibold">
          {t('asbuiltReview.exports.title')}
        </h2>
        <p className="m-0 text-sm">{t('asbuiltReview.exports.onlyAccepted')}</p>
        <div className="flex flex-wrap items-end gap-3">
          {drawings.length > 0 ? (
            <Select
              id="asbuilt-export-drawing"
              label={t('asbuiltReview.exports.pickDrawing')}
              value={drawingId ?? ''}
              onChange={(event) => onDrawing(event.target.value)}
            >
              {drawings.map((item) => (
                <option key={item.drawingId} value={item.drawingId}>
                  {drawingText(t, item)}
                </option>
              ))}
            </Select>
          ) : null}
          <Button onClick={onRequest} disabled={requesting}>
            {requesting
              ? t('asbuiltReview.exports.requesting')
              : t('asbuiltReview.exports.request')}
          </Button>
        </div>
        {errorKey ? <Notice kind="error">{t(errorKey)}</Notice> : null}
        {running ? <p aria-live="polite">{t('asbuiltReview.exports.autoRefresh')}</p> : null}
        {items && items.length === 0 ? <p>{t('asbuiltReview.exports.empty')}</p> : null}
        {items && items.length > 0 ? (
          <Table aria-label={t('asbuiltReview.exports.title')}>
            <thead>
              <tr>
                <Th>{t('asbuiltReview.exports.requestedAt')}</Th>
                <Th>{t('asbuiltReview.exports.drawingColumn')}</Th>
                <Th>{t('asbuiltReview.columns.status')}</Th>
                <Th>{t('asbuiltReview.exports.size')}</Th>
                <Th>{t('common.actions')}</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <Td>
                    <Ltr>{formatDateTime(item.requestedAt, locale)}</Ltr>
                  </Td>
                  <Td>{drawingText(t, item.drawing)}</Td>
                  <Td>
                    <ExportStatusBadge status={item.status} />
                    {item.status === 'failed' && item.error ? (
                      <p className="mt-1 text-sm">
                        {t('asbuiltReview.exports.errorCode')}: <Ltr>{item.error}</Ltr>
                      </p>
                    ) : null}
                    {item.status === 'done' && item.stats ? (
                      <p className="mt-1 text-sm">
                        {t('asbuiltReview.exports.stats', {
                          design: item.stats.designFeatures,
                          edited: item.stats.editedFeatures,
                          added: item.stats.addedFeatures,
                        })}
                      </p>
                    ) : null}
                  </Td>
                  <Td>
                    {item.sizeBytes !== null ? <Ltr>{formatBytes(item.sizeBytes)}</Ltr> : null}
                  </Td>
                  <Td>
                    {item.status === 'done' ? (
                      <a
                        href={fileUrl(item.id)}
                        download
                        className="inline-flex min-h-11 items-center text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
                      >
                        {t('asbuiltReview.exports.download')}
                      </a>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : null}
      </section>
    </Card>
  );
}

/**
 * Shown only to users with `asbuilt:export`. `openDrawingId` is the drawing open in the drawing tab:
 * the picker starts on it.
 */
export function ExportsPanel({
  projectId,
  openDrawingId = null,
}: {
  projectId: string;
  openDrawingId?: string | null;
}) {
  const state = useExports(projectId, openDrawingId);
  if (!state.canExport) return null;
  return (
    <ExportsPanelView
      items={state.items}
      drawings={state.drawings}
      drawingId={state.drawingId}
      onDrawing={state.pickDrawing}
      running={state.running}
      requesting={state.requesting}
      errorKey={state.errorKey}
      onRequest={state.requestExport}
      fileUrl={state.fileUrl}
    />
  );
}
