'use client';

import Link from 'next/link';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { PageHeader } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useCadFile } from '@/features/cad-files/api/queries';
import { Notice } from '@/shared/ui/notice';
import { InstallationQuestionCard } from '@/features/installation/components/installation-question-card';
import { usePlacementDrawing } from '../api/queries';
import { gpsProposalPhotoUrl } from '../api/proposals-api';
import { useGeneralCabinets } from '../hooks/use-general-cabinets';
import { useGpsProposalsPanel } from '../hooks/use-gps-proposals';
import { useMappingScreen } from '../hooks/use-mapping-screen';
import { useDrawingGeometry } from '../hooks/use-drawing-geometry';
import { GpsProposalsPanel } from './gps-proposals-panel';
import { MappingEditor } from './mapping-editor';
import { OutliersWarning } from './outliers-warning';
import { groupOutliers } from '../model/outliers';
import { LoadingState } from '@/shared/ui/list-state';

export function MappingScreen({
  projectId,
  cadFileId,
  filePath,
}: {
  projectId: string;
  cadFileId: string;
  filePath: string;
}) {
  const { t } = useI18n();
  const screen = useMappingScreen(projectId, cadFileId);
  const drawing = usePlacementDrawing(
    projectId,
    cadFileId,
    screen.canRead && screen.view?.fileStatus === 'processed',
  );

  const cadFile = useCadFile(projectId, cadFileId, screen.canRead);
  // The whole drawing: shown under the placement and clicked for «اختار من الرسمة».
  const geometry = useDrawingGeometry(
    projectId,
    cadFileId,
    screen.canRead && screen.view?.fileStatus === 'processed',
    screen.canWrite,
  );
  const superseded = cadFile.data?.supersededAt != null;

  // «من كبائن الرئيسي»: a Secondary only; fetched by itself while its saved placement has no point.
  const isSecondary = cadFile.data?.drawingKind === 'secondary';
  const cabinets = useGeneralCabinets({
    projectId,
    cadFileId,
    available:
      isSecondary && screen.canWrite && !superseded && screen.view?.fileStatus === 'processed',
    auto: (screen.view?.mapping?.placement?.points.length ?? 0) === 0,
  });

  const proposals = useGpsProposalsPanel({
    projectId,
    cadFileId,
    enabled: screen.canWrite && screen.view !== null,
    mappingVersion: screen.view?.mapping?.version ?? null,
    onReload: screen.reload,
  });

  return (
    <div>
      <PageHeader>
        <h1 className="text-xl font-semibold">{t('mapping.title')}</h1>
        <Link
          href={filePath}
          className="inline-flex min-h-11 items-center text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
        >
          {t('mapping.backToFile')}
        </Link>
      </PageHeader>
      {!screen.canRead ? (
        <ErrorNotice code="FORBIDDEN" />
      ) : screen.loadErrorCode ? (
        <ErrorNotice code={screen.loadErrorCode} />
      ) : !screen.view || cadFile.isLoading ? (
        <LoadingState />
      ) : (
        <>
          {superseded ? (
            <Notice kind="info" className="mb-4">
              {t('mapping.supersededNotice')}
            </Notice>
          ) : null}
          {cadFile.data?.drawingKind === 'general' ? (
            <div className="mb-6">
              <InstallationQuestionCard
                projectId={projectId}
                cadFileId={cadFileId}
                enabled
                canWrite={screen.canBuild && !superseded}
              />
            </div>
          ) : null}
          {screen.warning ? (
            <OutliersWarning
              groups={groupOutliers(screen.warning.items, screen.warning.unit)}
              unit={screen.warning.unit}
              view={geometry.view ?? null}
              busy={screen.answering}
              onFix={screen.fixInCad}
              onIgnore={() => void screen.ignoreAndSave()}
            />
          ) : null}
          <MappingEditor
            key={screen.reloadCount}
            view={screen.view}
            drawingKind={cadFile.data?.drawingKind ?? null}
            drawing={drawing.data ?? null}
            extents={cadFile.data?.extents ?? null}
            geometry={geometry}
            canWrite={screen.canWrite}
            canBuild={screen.canBuild && !superseded}
            saving={screen.saving}
            building={screen.building}
            errorKey={screen.errorKey}
            offerReload={screen.offerReload}
            onSave={screen.save}
            onBuild={(version) => void screen.build(version)}
            onReload={() => void screen.reload()}
            cabinets={cabinets.available ? cabinets : null}
          />
          {screen.canWrite ? (
            <details className="mt-6" open={proposals.pending.length > 0}>
              <summary className="min-h-11 cursor-pointer content-center font-semibold">
                {t('mapping.proposals.title')} (<bdi dir="ltr">{proposals.pending.length}</bdi>)
              </summary>
              <GpsProposalsPanel
                {...proposals}
                photoUrl={(id) => gpsProposalPhotoUrl(projectId, id)}
                onToggleHistory={proposals.toggleHistory}
                onAccept={(id) => void proposals.accept(id)}
                onReject={proposals.reject}
                onReload={() => void proposals.reload()}
              />
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}
