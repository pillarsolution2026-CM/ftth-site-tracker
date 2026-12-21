'use client';

import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { DrawingKindBadge } from '@/shared/ui/drawing-kind-badge';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { FlowSteps } from '@/shared/ui/flow-steps';
import { PageIntro } from '@/shared/ui/page-intro';
import { BoxTypesSection } from '@/features/box-types/components/box-types-section';
import { InstallationQuestionCard } from '@/features/installation/components/installation-question-card';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { ShowPlace } from '../hooks/use-drawing-viewer';
import { useDiffView } from '../hooks/use-diff-view';
import { useRevisionDetail } from '../hooks/use-revision-detail';
import { useTextReview } from '../hooks/use-text-review';
import { FLOW_STEPS } from '@/features/cad-files/model/drawing-flow';
import { isBuilding, revisionFlowStates } from '../model/revision-status';
import { CorrectionsSection } from './corrections-panel';
import { DiffSection } from './diff-section';
import { DrawingViewer } from './drawing-viewer';
import { ProblemsSection } from './problems-section';
import { ProblemsSummary } from './problems-summary';
import { PublishChecklist } from './publish-checklist';
import { RefreshProblemsButton } from './refresh-problems-button';
import { RevisionStatusBadge } from './revision-status-badge';
import { RevisionSummary } from './revision-summary';
import { TextReviewView } from './text-review';
import { LoadingState } from '@/shared/ui/list-state';

export function DesignRevisionDetailScreen({
  projectId,
  revisionId,
  listPath,
  cadFilesPath,
}: {
  projectId: string;
  revisionId: string;
  listPath: string;
  /** The project's CAD files list; the coordinates (mapping) screen is under each file. */
  cadFilesPath: string;
}) {
  const { t } = useI18n();
  const state = useRevisionDetail(projectId, revisionId);
  const review = useTextReview(projectId, revisionId, state.canRead && state.built);
  const diff = useDiffView(projectId, revisionId, state.canRead && state.built);
  const [focus, setFocus] = useState<ShowPlace | null>(null);
  const [unsaved, setUnsaved] = useState(0);
  const showOnDrawing = (place: Omit<ShowPlace, 'nonce'>) =>
    setFocus((previous) => ({ ...place, nonce: (previous?.nonce ?? 0) + 1 }));

  if (!state.canRead) return <ErrorNotice code="FORBIDDEN" />;
  if (state.loadErrorCode) return <ErrorNotice code={state.loadErrorCode} />;
  const revision = state.revision;
  if (!revision) return <LoadingState />;
  const flowStates = revisionFlowStates(revision.status);

  return (
    <div className="flex flex-col gap-4">
      <PageIntro
        icon="🔎"
        back={{ href: listPath, label: t('design.backToList') }}
        title={
          <>
            {t('design.detailTitle')}{' '}
            {revision.revNo !== null ? <Ltr>#{revision.revNo}</Ltr> : t('design.draftLabel')}
          </>
        }
        lead={t('designPage.detailLead')}
        meta={
          <>
            <DrawingKindBadge kind={revision.drawingKind} />
            <RevisionStatusBadge status={revision.status} />
            {isBuilding(revision.status) ? (
              <span aria-live="polite" className="text-sm text-(--color-textMuted)">
                {t('design.autoRefresh')}
              </span>
            ) : null}
          </>
        }
        action={
          <>
            {state.canPublish ? (
              <Button
                onClick={() =>
                  document
                    .getElementById('publish-checklist')
                    ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
                }
              >
                <span aria-hidden="true">🚀&nbsp;</span>
                {t('siteDrawings.publish.show')}
              </Button>
            ) : null}
            {state.canDiscard ? (
              <Button
                variant="outline"
                onClick={state.askDiscard}
                disabled={state.discarding || state.confirmingDiscard}
              >
                {state.discarding ? t('design.actions.discarding') : t('design.actions.discard')}
              </Button>
            ) : null}
          </>
        }
      />
      {flowStates ? (
        <div className="rounded-xl border border-(--color-border) px-2 py-3 dark:border-white/15">
          <FlowSteps
            label={t('flow.label')}
            items={FLOW_STEPS.map((key, index) => ({
              key,
              label: t(`flow.step.${key}`),
              state: flowStates[index] ?? 'todo',
            }))}
          />
        </div>
      ) : null}
      {state.built ? (
        <ProblemsSummary
          projectId={projectId}
          revisionId={revisionId}
          enabled={state.canRead && state.built}
        />
      ) : null}
      {revision.drawingKind === 'general' ? (
        <InstallationQuestionCard
          projectId={projectId}
          cadFileId={revision.cadFileId}
          enabled={state.canRead}
          canWrite={state.canReview}
          frozen={state.canReview ? revision.installation : undefined}
        />
      ) : null}
      {state.built ? (
        <Card>
          <DrawingViewer
            projectId={projectId}
            revisionId={revisionId}
            cadFileId={revision.cadFileId}
            enabled={state.canRead && state.built}
            canWrite={state.canWrite}
            canFix={state.canReview}
            isGeneral={revision.drawingKind === 'general'}
            isSecondary={revision.drawingKind === 'secondary'}
            onShowOnDrawing={showOnDrawing}
            onUnsavedChange={setUnsaved}
            sidePanel={
              <ProblemsSection
                projectId={projectId}
                revisionId={revisionId}
                cadFileId={revision.cadFileId}
                enabled={state.canRead && state.built}
                canFix={state.canReview}
                onShowOnDrawing={showOnDrawing}
              />
            }
            correctionsPanel={
              <CorrectionsSection
                projectId={projectId}
                revisionId={revisionId}
                cadFileId={revision.cadFileId}
                builtAt={revision.builtAt}
                listPath={listPath}
                enabled={state.canRead && state.built}
                canEdit={state.canReview}
              />
            }
            focus={focus}
          />
        </Card>
      ) : null}
      {state.built && state.canReview ? (
        <RefreshProblemsButton
          projectId={projectId}
          revisionId={revisionId}
          cadFileId={revision.cadFileId}
          builtAt={revision.builtAt}
          listPath={listPath}
          enabled={state.canRead && state.built}
          canEdit={state.canReview}
          unsaved={unsaved}
        />
      ) : null}
      {state.actionMessage ? (
        <Notice kind="error">{t(state.actionMessage.key, state.actionMessage.params)}</Notice>
      ) : null}
      {state.canPublish ? (
        <div id="publish-checklist" className="scroll-mt-4">
          <PublishChecklist
            readiness={state.readiness}
            loading={state.readinessLoading}
            failed={state.readinessFailed}
            acknowledged={state.acknowledged}
            publishing={state.publishing}
            allowed={state.publishAllowed}
            mappingHref={`${cadFilesPath}/${revision.cadFileId}/mapping`}
            revisionHref={(id) => (id === revision.id ? null : `${listPath}/${id}`)}
            onAcknowledgedChange={state.setAcknowledged}
            onPublish={state.publish}
            onShowRoute={(handle) => showOnDrawing({ code: null, handle, x: null, y: null })}
          />
        </div>
      ) : null}
      {state.confirmingDiscard ? (
        <div
          role="alertdialog"
          aria-labelledby="discard-title"
          aria-describedby="discard-text"
          className="flex flex-col gap-3 rounded-md border-2 border-(--status-rejected) p-4"
        >
          <h2 id="discard-title" className="text-lg font-semibold">
            <span aria-hidden="true">⚠ </span>
            {t('design.actions.discardTitle')}
          </h2>
          <p id="discard-text">{t('design.actions.discardText')}</p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={state.discard} disabled={state.discarding}>
              {t('design.actions.discardConfirm')}
            </Button>
            <Button variant="outline" onClick={state.cancelDiscard} disabled={state.discarding}>
              {t('design.actions.cancel')}
            </Button>
          </div>
        </div>
      ) : null}
      <Card>
        <h2 className="mb-4 text-lg font-bold">{t('designPage.details')}</h2>
        <RevisionSummary revision={revision} />
      </Card>
      {state.built ? (
        <>
          {revision.drawingKind === 'secondary' ? (
            <Card>
              <BoxTypesSection
                projectId={projectId}
                revisionId={revisionId}
                cadFileId={revision.cadFileId}
                enabled={state.canRead && state.built}
                canEdit={state.canReview}
                onShowHandle={(handle) => showOnDrawing({ code: null, handle, x: null, y: null })}
              />
            </Card>
          ) : null}
          <Card>
            <TextReviewView state={review} canReview={state.canReview} />
          </Card>
          <Card>
            <DiffSection state={diff} />
          </Card>
        </>
      ) : (
        <Notice kind="info">{t('design.notBuilt')}</Notice>
      )}
    </div>
  );
}
