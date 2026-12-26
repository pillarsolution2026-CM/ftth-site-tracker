'use client';

import type { ReactNode } from 'react';
import { elementName } from '@ftth/i18n';
import { EXECUTION_LIMITS } from '@ftth/shared';
import { useMeQuery } from '@/features/auth/api/queries';
import { useProject } from '@/features/projects/hooks/project-access-context';
import { Card } from '@/shared/ui/card';
import { DiscardConfirm } from '@/shared/ui/discard-confirm';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Notice } from '@/shared/ui/notice';
import { PageHeader } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { browserServices, type RecordingServices } from '../api/browser-services';
import { useRecordingScreen, type RecordingIdentity } from '../hooks/use-recording-screen';
import { useServices } from '../hooks/use-services';
import { isPlanningUpdate } from '../model/recording-rules';
import { ActivitySection } from './activity-section';
import { DetailsSection } from './details-section';
import { DrawingSection } from './drawing-section';
import { ElementChange } from './element-change';
import { ElementFinish } from './element-finish';
import { ElementOpNotice } from './element-op-notice';
import { ElementSection } from './element-section';
import { PartSection } from './part-section';
import { LinesSection } from './lines-section';
import { OutboxPanel } from './outbox-panel';
import { PhotosSection } from './photos-section';
import { ReviewSection } from './review-section';
import { LoadingState } from '@/shared/ui/list-state';

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-3" data-section={id}>
      <h2 id={`record-section-${id}`} className="m-0 text-lg font-semibold">
        {title}
      </h2>
      <div aria-labelledby={`record-section-${id}`} role="group">
        {children}
      </div>
    </Card>
  );
}

interface Props {
  projectId: string;
  services: RecordingServices;
  identity: RecordingIdentity;
  /** The user may edit the As-Built (`asbuilt:write`): the data changes of ADR-097. */
  canEditAsBuilt?: boolean;
}

/** One page: site › drawing › element › activity › lines (with materials) › date › photos › save. */
export function RecordingScreen({ projectId, services, identity, canEditAsBuilt = false }: Props) {
  const { t, locale } = useI18n();
  const m = useRecordingScreen({
    projectId,
    services,
    identity,
    nameOf: (feature) => elementName(locale, feature),
    canEditAsBuilt,
  });
  const { bundle, draft, form } = m;

  const header = (
    <PageHeader className="mb-0">
      <div>
        <h1 className="text-xl font-semibold">{t('recording.title')}</h1>
        <p className="m-0 text-sm">{t('recording.intro')}</p>
      </div>
    </PageHeader>
  );

  if (m.unsupported) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <Notice kind="error">{t('recording.unsupported')}</Notice>
      </div>
    );
  }
  if (m.source.errorCode) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <ErrorNotice code={m.source.errorCode} />
      </div>
    );
  }
  if (!bundle) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <LoadingState />
        <OutboxPanel {...outboxProps(m)} />
      </div>
    );
  }
  if (m.source.noSites || m.source.nothingPublished) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <Notice kind="warning">
          {m.source.noSites ? t('mobileSites.noSites') : t('mobileSites.empty')}
        </Notice>
        <OutboxPanel {...outboxProps(m)} />
      </div>
    );
  }

  const planning = draft.target?.kind === 'planning';
  const rejected = m.submit.result?.kind === 'rejected' ? m.submit.result.view.materials : null;
  const lineLabels = Object.fromEntries(
    draft.lines.map((line) => [
      line.key,
      bundle.catalog.find((item) => item.id === line.itemId)?.code ?? line.key,
    ]),
  );
  // ADR-091: «بوكس 1-4/3» with the code kept left-to-right (user test item 34); a route by its ends.
  const selectedName = m.feature
    ? elementName(locale, m.feature)
    : planning
      ? t('field.update.groups.planning')
      : '—';
  const checklistName = (id: string): string => {
    const known = m.source.features.find((candidate) => candidate.id === id);
    return known ? elementName(locale, known) : (m.built.state?.elements.get(id)?.code ?? '—');
  };
  const state = m.built.state;
  return (
    <div className="flex flex-col gap-4">
      {header}
      <OutboxPanel {...outboxProps(m)} />
      <Section id="drawing" title={t('recording.section.drawing')}>
        <DrawingSection
          sites={m.source.sites}
          drawing={m.source.drawing}
          switching={m.source.switching}
          onSite={m.selectSite}
          onDrawing={m.selectDrawing}
        />
        {m.discard.where === 'drawing' ? (
          <DiscardConfirm
            guard={m.discard}
            text={t('recording.discardText')}
            id="recording-discard"
          />
        ) : null}
      </Section>
      <Section id="element" title={t('recording.section.element')}>
        <ElementSection
          features={m.source.features}
          selectedId={m.feature?.id ?? null}
          planningSelected={planning}
          onPick={m.pickFeature}
          onPlanning={m.pickPlanning}
          background={m.source.background}
          drawing={m.mapDrawing}
        />
        {draft.target ? (
          <p className="mt-2 mb-0 font-semibold" data-selected-element>
            {t('recording.element.selected', { name: selectedName })}
          </p>
        ) : null}
        {m.discard.where === 'element' ? (
          <DiscardConfirm
            guard={m.discard}
            text={t('recording.discardText')}
            id="recording-discard"
          />
        ) : null}
      </Section>
      {m.feature && state && m.elementState ? (
        <Section id="state" title={t('builtDrawing.check.title')}>
          <div className="flex flex-col gap-4">
            <ElementFinish
              elementId={m.feature.id}
              isRoute={m.feature.type === 'route'}
              state={state}
              ticks={m.ticks}
              nameOf={checklistName}
              busy={m.elementOps.busy}
              onFinish={m.finish}
              onSharedDig={m.setSharedDig}
            />
            <ElementChange
              key={`${m.feature.id}:${m.elementState.code ?? ''}:${m.elementState.kind ?? ''}:${m.elementState.status}`}
              state={state}
              element={m.elementState}
              pending={m.dataChangePending}
              canEdit={m.canEditAsBuilt}
              busy={m.elementOps.busy}
              onSend={m.changeElement}
            />
            <ElementOpNotice
              result={m.elementOps.result}
              sentKey={
                m.elementOps.lastKind === 'element_state.set'
                  ? 'elementFinish.saved'
                  : 'elementChange.sent'
              }
              busy={m.elementOps.busy}
              onRetry={() => void m.elementOps.retry()}
            />
          </div>
        </Section>
      ) : null}
      {draft.target && m.cancelled ? (
        <Notice kind="warning">
          <span data-element-cancelled>{t('builtDrawing.badge.cancelled')}</span>
        </Notice>
      ) : null}
      {draft.target && !m.cancelled ? (
        <>
          <Section id="activity" title={t('recording.section.activity')}>
            <ActivitySection
              workType={draft.workType}
              fixed={planning}
              onChange={m.chooseWorkType}
            />
            {m.discard.where === 'activity' ? (
              <DiscardConfirm
                guard={m.discard}
                text={t('recording.discardLines')}
                id="recording-discard"
              />
            ) : null}
          </Section>
          {draft.workType ? (
            <Section id="lines" title={t('recording.section.lines')}>
              <LinesSection
                bundle={bundle}
                draft={draft}
                form={form}
                items={m.items}
                groups={m.groups}
                day={m.day}
                unsyncedByContractorLine={m.unsynced.byContractorLine}
                overrunItemIds={m.warned.overrunItemIds}
                planning={isPlanningUpdate(draft)}
                featureType={m.feature?.type ?? null}
                hasCabinet={m.feature?.hasCabinet ?? false}
                attempted={m.attempted}
                materialFailure={rejected}
              />
            </Section>
          ) : null}
          {m.civilOpen ? (
            <Notice kind="warning">
              <span data-civil-open>{t('executedPart.civilOpen')}</span>
            </Notice>
          ) : null}
          {m.needsPart && m.routeLine && m.feature && draft.lines.length > 0 ? (
            <Section id="part" title={t('executedPart.title')}>
              <PartSection
                draft={draft}
                catalog={bundle.catalog}
                routeId={m.feature.id}
                line={m.routeLine}
                state={state}
                background={m.source.background}
                attempted={m.attempted}
                onCommon={form.setPart}
                onLine={form.setLinePart}
                onShare={form.shareLinePart}
              />
            </Section>
          ) : null}
          <Section id="details" title={t('recording.section.details')}>
            <DetailsSection
              day={m.day}
              today={m.today}
              dropped={form.dropped}
              label={draft.label}
              note={draft.note}
              onDate={form.setWorkDate}
              onLabel={form.setLabel}
              onNote={form.setNote}
            />
          </Section>
          <Section id="photos" title={t('recording.section.photos')}>
            <PhotosSection
              photos={m.photos.photos}
              failures={m.photos.failures}
              processing={m.photos.processing}
              requirements={m.requirements}
              missingCount={m.missingCount}
              max={EXECUTION_LIMITS.maxPhotosPerUpdate}
              gpsStatus={m.gps.status}
              gpsAccuracyM={m.gps.fix?.accuracyM ?? null}
              gpsDistanceM={m.warned.gpsDistanceM}
              onAdd={(files, key) => void m.addPhotos(files, key)}
              onRemove={m.photos.remove}
              onGps={() => void m.gps.request()}
            />
          </Section>
        </>
      ) : null}
      <Section id="review" title={t('recording.section.review')}>
        <ReviewSection
          summary={{
            element: selectedName,
            activity: draft.workType ? t(`items.workTypes.${draft.workType}`) : null,
            date: m.day,
            lineCount: draft.lines.length,
            photoCount: m.photos.photos.length,
          }}
          problems={m.problems}
          lineLabels={lineLabels}
          warnings={m.warned.warnings}
          gpsWarningDistanceM={bundle.settings.gpsWarningDistanceM}
          acknowledged={m.warned.warnings.every((w) => draft.acknowledged.includes(w))}
          saving={m.submit.saving}
          attempted={m.attempted}
          result={m.submit.result}
          updatesHref={`/${locale}/projects/${projectId}/updates`}
          onAcknowledge={() => form.acknowledge(m.warned.warnings)}
          onSave={m.trySave}
        />
      </Section>
    </div>
  );
}

function outboxProps(m: ReturnType<typeof useRecordingScreen>) {
  return {
    entries: m.outbox.entries,
    notes: m.outbox.notes,
    busy: m.outbox.busy,
    canOpenEdit: m.canOpenForEdit,
    onOpenEdit: m.openForEdit,
    onRetry: (entry: Parameters<typeof m.outbox.retry>[0]) => void m.outbox.retry(entry),
    onDiscard: (entry: Parameters<typeof m.outbox.discard>[0]) => void m.outbox.discard(entry),
  };
}

/** The route's container: needs `execution:write` and the signed-in user, then the screen. */
export function RecordingPage({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const { can } = useProject();
  const me = useMeQuery();
  const services = useServices(browserServices);
  if (!can('execution:write')) return <Notice kind="error">{t('recording.noPermission')}</Notice>;
  if (me.isError) return <ErrorNotice code="INTERNAL" />;
  if (!me.data || !services) return <LoadingState />;
  return (
    <RecordingScreen
      // ADR-069: another user (or project) starts a clean screen: draft, photos and GPS reset.
      key={`${projectId}:${me.data.id}`}
      projectId={projectId}
      services={services}
      identity={{ userId: me.data.id, displayName: me.data.displayName }}
      canEditAsBuilt={can('asbuilt:write')}
    />
  );
}
