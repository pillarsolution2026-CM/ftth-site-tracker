'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ltr } from '@ftth/i18n';
import type { CadFileSummary, SiteDrawing } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Ltr } from '@/shared/ui/ltr';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Notice } from '@/shared/ui/notice';
import { Select } from '@/shared/ui/form-controls';
import { FlowSteps } from '@/shared/ui/flow-steps';
import { FOCUS, LINK_TEXT, Panel } from '@/shared/ui/page-intro';
import { StatusPill, type Tone } from '@/shared/ui/status-pill';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { SiteDrawingActions } from '../hooks/use-site-drawing-actions';
import { useDisclosure } from '../hooks/use-disclosure';
import { drawingFlow, type NextAction } from '../model/drawing-flow';
import {
  canWithdraw,
  drawingLabel,
  drawingState,
  missingKinds,
  type DrawingState,
} from '../model/site-drawings';
import { CadStatusBadge } from './cad-status-badge';

const LINK = `inline-flex min-h-11 items-center underline ${LINK_TEXT} ${FOCUS}`;
const PRIMARY_LINK = `inline-flex min-h-11 items-center gap-2 rounded-md bg-(--color-brand) px-4 font-semibold text-(--color-brandContrast) shadow-sm hover:opacity-90 ${FOCUS}`;
const OUTLINE_LINK = `inline-flex min-h-11 items-center gap-2 rounded-md border border-current px-4 font-semibold ${LINK_TEXT} ${FOCUS}`;

const STATE_PILL: Record<DrawingState, { icon: string; tone: Tone }> = {
  not_built: { icon: '○', tone: 'neutral' },
  queued: { icon: '…', tone: 'neutral' },
  building: { icon: '⟳', tone: 'progress' },
  draft: { icon: '✎', tone: 'info' },
  published: { icon: '✓', tone: 'success' },
};

interface SiteDrawingsViewProps {
  data: {
    sites: { siteId: string; name: string; drawings: SiteDrawing[] }[];
    unassigned: SiteDrawing[];
  };
  files: CadFileSummary[];
  cadFilesPath: string;
  revisionsPath: string;
  /** PM actions: link, withdraw, publish. */
  canManage: boolean;
  actions: SiteDrawingActions;
  /** The checklist and publish button of a site, shown on request. */
  renderPublish: (siteId: string) => ReactNode;
  /** Opens the upload form with this site chosen; null when the user may not upload. */
  onUploadFor: ((siteId: string) => void) | null;
}

/** The drawings grouped by site, then «بدون موقع» (ADR-049 part B); each drawing shows its steps. */
export function SiteDrawingsView({
  data,
  files,
  cadFilesPath,
  revisionsPath,
  canManage,
  actions,
  renderPublish,
  onUploadFor,
}: SiteDrawingsViewProps) {
  const { t } = useI18n();
  const fileOf = (id: string | null) => files.find((file) => file.id === id) ?? null;
  const rowProps = { fileOf, cadFilesPath, revisionsPath, canManage, actions, onUploadFor };
  return (
    <div className="flex flex-col gap-5">
      {actions.error ? (
        'key' in actions.error ? (
          <Notice kind="error">{t(actions.error.key)}</Notice>
        ) : (
          <ErrorNotice code={actions.error.code} />
        )
      ) : null}
      {data.sites.map((site) => (
        <SiteSection
          key={site.siteId}
          name={site.name}
          siteId={site.siteId}
          drawings={site.drawings}
          canManage={canManage}
          renderPublish={renderPublish}
          rowProps={rowProps}
        />
      ))}
      {data.unassigned.length > 0 ? (
        <Panel
          role="region"
          aria-labelledby="site-unassigned"
          data-site="unassigned"
          className="flex flex-col gap-3 border-s-4 border-s-(--status-inProgress)"
        >
          <h2 id="site-unassigned" className="text-lg font-bold">
            <span aria-hidden="true">📌 </span>
            {t('siteDrawings.unassigned.title')}
          </h2>
          <p className="text-sm text-(--color-textMuted)">{t('siteDrawings.unassigned.hint')}</p>
          <DrawingCards
            drawings={data.unassigned}
            sites={data.sites.map((s) => ({ id: s.siteId, name: s.name }))}
            siteId={null}
            unassigned
            {...rowProps}
          />
        </Panel>
      ) : null}
    </div>
  );
}

interface RowProps {
  fileOf: (id: string | null) => CadFileSummary | null;
  cadFilesPath: string;
  revisionsPath: string;
  canManage: boolean;
  actions: SiteDrawingActions;
  onUploadFor: ((siteId: string) => void) | null;
}

function SiteSection({
  name,
  siteId,
  drawings,
  canManage,
  renderPublish,
  rowProps,
}: {
  name: string;
  siteId: string;
  drawings: SiteDrawing[];
  canManage: boolean;
  renderPublish: (siteId: string) => ReactNode;
  rowProps: RowProps;
}) {
  const { t } = useI18n();
  const panel = useDisclosure();
  const missing = missingKinds(drawings);
  const hasDraft = drawings.some((d) => d.openRevision?.status === 'draft');
  const allPublished =
    drawings.length > 0 && drawings.every((d) => d.latestPublished && !d.openRevision);
  return (
    <Panel
      role="region"
      aria-labelledby={`site-${siteId}`}
      data-site={siteId}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={`site-${siteId}`} className="me-auto text-lg font-bold">
          <span aria-hidden="true">📍 </span>
          {name}
        </h2>
        {drawings.length > 0 ? (
          <StatusPill tone="neutral" icon="▦">
            {t('cadPage.siteSummary', { n: ltr(drawings.length) })}
          </StatusPill>
        ) : null}
        {allPublished ? (
          <StatusPill tone="success" icon="✓">
            {t('cadPage.siteDone')}
          </StatusPill>
        ) : null}
      </div>
      {drawings.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-(--color-border) p-4 dark:border-white/20">
          <p className="font-semibold">{t('siteDrawings.noDrawings')}</p>
          <p className="text-sm text-(--color-textMuted)">{t('cadPage.emptyText')}</p>
          {rowProps.onUploadFor ? (
            <Button onClick={() => rowProps.onUploadFor?.(siteId)}>
              <span aria-hidden="true">＋&nbsp;</span>
              {t('cadPage.uploadAction')}
            </Button>
          ) : null}
        </div>
      ) : (
        <DrawingCards drawings={drawings} sites={[]} siteId={siteId} {...rowProps} />
      )}
      {missing.length > 0 && drawings.length > 0 ? (
        <Notice kind="warning" live={false}>
          {t('siteDrawings.missing', {
            kinds: missing.map((kind) => t(`drawingKind.${kind}`)).join('، '),
          })}
        </Notice>
      ) : null}
      {canManage && hasDraft ? (
        <div className="flex flex-col gap-2 rounded-lg bg-(--status-executed)/10 p-3">
          <p className="text-sm font-semibold">
            <span aria-hidden="true">🚀 </span>
            {t('cadPage.siteReady')}
          </p>
          <div>
            <Button onClick={panel.toggle} aria-expanded={panel.open}>
              {panel.open ? t('siteDrawings.publish.hide') : t('siteDrawings.publish.show')}
            </Button>
          </div>
          {panel.open ? renderPublish(siteId) : null}
        </div>
      ) : null}
    </Panel>
  );
}

function DrawingCards({
  drawings,
  sites,
  siteId,
  unassigned = false,
  fileOf,
  cadFilesPath,
  revisionsPath,
  canManage,
  actions,
  onUploadFor,
}: RowProps & {
  drawings: SiteDrawing[];
  /** The sites an unassigned drawing can be linked to. */
  sites: { id: string; name: string }[];
  siteId: string | null;
  unassigned?: boolean;
}) {
  const { t } = useI18n();
  return (
    <ul className="m-0 grid list-none gap-3 p-0 xl:grid-cols-2">
      {drawings.map((drawing) => {
        const label = drawingLabel(drawing);
        const labelText = t(label.key, { n: ltr(label.ordinal ?? 1) });
        const file = fileOf(drawing.currentFileId);
        const state = drawingState(drawing);
        const flow = drawingFlow(drawing, file);
        const revision = drawing.openRevision ?? drawing.latestPublished;
        const confirming = actions.confirmingId === drawing.id;
        const pill = STATE_PILL[state];
        return (
          <li key={drawing.id}>
            <article
              aria-label={labelText}
              data-drawing={drawing.id}
              className="flex h-full flex-col gap-4 rounded-lg border border-(--color-border) p-4 dark:border-white/15"
            >
              <div className="flex flex-wrap items-start gap-2">
                <div className="me-auto flex min-w-0 flex-col">
                  <h3 className="text-base font-bold">
                    <span aria-hidden="true">{drawing.kind === 'general' ? '◆ ' : '◇ '}</span>
                    {labelText}
                  </h3>
                  {drawing.currentFileId && drawing.currentFileName ? (
                    <Link
                      href={`${cadFilesPath}/${drawing.currentFileId}`}
                      className={`${LINK} min-h-8 text-sm`}
                    >
                      <span aria-hidden="true">📄&nbsp;</span>
                      <Ltr className="break-all">{drawing.currentFileName}</Ltr>
                    </Link>
                  ) : (
                    <span className="text-sm opacity-70">—</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {file ? <CadStatusBadge status={file.status} /> : null}
                  <StatusPill
                    tone={pill.tone}
                    icon={pill.icon}
                    spin={state === 'building'}
                    data-state={state}
                  >
                    {t(`siteDrawings.state.${state}`, {
                      n: ltr(drawing.latestPublished?.revNo ?? 0),
                    })}
                  </StatusPill>
                </div>
              </div>
              <FlowSteps
                label={t('flow.label')}
                items={flow.steps.map((step) => ({
                  key: step.key,
                  label: t(`flow.step.${step.key}`),
                  state: step.state,
                }))}
              />
              <div className="mt-auto flex flex-wrap items-center gap-2">
                <NextActionControl
                  next={flow.next}
                  cadFilesPath={cadFilesPath}
                  revisionsPath={revisionsPath}
                  onUpload={onUploadFor && siteId ? () => onUploadFor(siteId) : null}
                />
                {revision && flow.next.kind !== 'review' && flow.next.kind !== 'done' ? (
                  <Link href={`${revisionsPath}/${revision.id}`} className={LINK}>
                    {t('siteDrawings.openRevision')}
                  </Link>
                ) : null}
                {canManage && !unassigned && canWithdraw(drawing) && !confirming ? (
                  <Button
                    variant="outline"
                    className="ms-auto border-(--color-border) text-sm font-medium text-(--color-text) dark:text-(--color-textDark)"
                    onClick={() => actions.onAskWithdraw(drawing.id)}
                  >
                    {t('siteDrawings.withdraw.button')}
                  </Button>
                ) : null}
              </div>
              {canManage && unassigned ? (
                <AssignControl drawing={drawing} sites={sites} actions={actions} />
              ) : null}
              {confirming ? (
                <div
                  role="alertdialog"
                  aria-labelledby={`withdraw-title-${drawing.id}`}
                  className="flex flex-col gap-2 rounded-md border-2 border-(--status-rejected) bg-(--status-rejected)/5 p-3"
                >
                  <p id={`withdraw-title-${drawing.id}`} className="font-semibold">
                    <span aria-hidden="true">⚠ </span>
                    {t('siteDrawings.withdraw.title')}
                  </p>
                  <p>{t('siteDrawings.withdraw.text')}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={actions.onConfirmWithdraw} disabled={actions.withdrawing}>
                      {t('siteDrawings.withdraw.yes')}
                    </Button>
                    <Button variant="outline" onClick={actions.onCancelWithdraw}>
                      {t('siteDrawings.withdraw.no')}
                    </Button>
                  </div>
                </div>
              ) : null}
            </article>
          </li>
        );
      })}
    </ul>
  );
}

/** The drawing's single main button: the next step to take. */
function NextActionControl({
  next,
  cadFilesPath,
  revisionsPath,
  onUpload,
}: {
  next: NextAction;
  cadFilesPath: string;
  revisionsPath: string;
  onUpload: (() => void) | null;
}) {
  const { t } = useI18n();
  switch (next.kind) {
    case 'upload':
      return onUpload ? <Button onClick={onUpload}>{t('flow.next.upload')}</Button> : null;
    case 'wait':
      return (
        <span className="inline-flex min-h-11 items-center gap-2 text-sm text-(--color-textMuted)">
          <span aria-hidden="true" className="inline-block motion-safe:animate-spin">
            ⟳
          </span>
          {t('flow.next.wait')}
        </span>
      );
    case 'fixFile':
      return (
        <Link href={`${cadFilesPath}/${next.fileId}`} className={PRIMARY_LINK}>
          {t('flow.next.fixFile')}
          <Arrow />
        </Link>
      );
    case 'mapping':
      return (
        <Link href={`${cadFilesPath}/${next.fileId}/mapping`} className={PRIMARY_LINK}>
          {t('flow.next.mapping')}
          <Arrow />
        </Link>
      );
    case 'review':
      return (
        <Link href={`${revisionsPath}/${next.revisionId}`} className={PRIMARY_LINK}>
          {t('flow.next.review')}
          <Arrow />
        </Link>
      );
    case 'done':
      return (
        <Link href={`${revisionsPath}/${next.revisionId}`} className={OUTLINE_LINK}>
          {t('flow.next.done')}
        </Link>
      );
  }
}

function Arrow() {
  return (
    <span aria-hidden="true" className="rtl:-scale-x-100">
      →
    </span>
  );
}

function AssignControl({
  drawing,
  sites,
  actions,
}: {
  drawing: SiteDrawing;
  sites: { id: string; name: string }[];
  actions: SiteDrawingActions;
}) {
  const { t } = useI18n();
  if (sites.length === 0) return <p className="text-sm">{t('siteDrawings.unassigned.noSites')}</p>;
  const picked = actions.picked[drawing.id] ?? '';
  const busy = actions.assigningId === drawing.id;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Select
        id={`assign-${drawing.id}`}
        label={t('siteDrawings.unassigned.select')}
        value={picked}
        onChange={(event) => actions.onPick(drawing.id, event.target.value)}
      >
        <option value="">{t('siteDrawings.unassigned.pick')}</option>
        {sites.map((site) => (
          <option key={site.id} value={site.id}>
            {site.name}
          </option>
        ))}
      </Select>
      <Button onClick={() => actions.onAssign(drawing.id)} disabled={!picked || busy}>
        {busy ? t('siteDrawings.unassigned.assigning') : t('siteDrawings.unassigned.assign')}
      </Button>
    </div>
  );
}
