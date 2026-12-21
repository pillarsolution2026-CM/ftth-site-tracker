'use client';

import Link from 'next/link';
import { ltr } from '@ftth/i18n';
import type { DesignRevisionStatus, DesignRevisionSummary } from '@ftth/shared';
import { DrawingKindBadge } from '@/shared/ui/drawing-kind-badge';
import { Ltr } from '@/shared/ui/ltr';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { EmptyState, FOCUS, LINK_TEXT, PANEL, PageIntro } from '@/shared/ui/page-intro';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatDateTime } from '@/shared/lib/format';
import { errorCodeOf, type ClientErrorCode } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import { useDesignRevisions } from '../api/queries';
import { RevisionStatusBadge } from './revision-status-badge';
import { LoadingState } from '@/shared/ui/list-state';

interface DesignRevisionListViewProps {
  basePath: string;
  /** The project's CAD files page, where revisions are built. */
  cadFilesPath: string;
  revisions: DesignRevisionSummary[] | null;
  errorCode: ClientErrorCode | null;
}

type Group = 'active' | 'published' | 'discarded';
const GROUPS: readonly Group[] = ['published', 'active', 'discarded'];
const groupOf = (status: DesignRevisionStatus): Group =>
  status === 'published' ? 'published' : status === 'discarded' ? 'discarded' : 'active';

const PRIMARY_LINK = `inline-flex min-h-11 items-center gap-2 rounded-md bg-(--color-brand) px-4 font-semibold text-(--color-brandContrast) shadow-sm hover:opacity-90 ${FOCUS}`;
const OUTLINE_LINK = `inline-flex min-h-11 items-center gap-2 rounded-md border border-current px-4 font-semibold ${LINK_TEXT} ${FOCUS}`;

export function DesignRevisionListView({
  basePath,
  cadFilesPath,
  revisions,
  errorCode,
}: DesignRevisionListViewProps) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-5">
      <PageIntro icon="🗂" title={t('design.listTitle')} lead={t('designPage.lead')} />
      {errorCode ? <ErrorNotice code={errorCode} /> : null}
      {!errorCode && revisions === null ? <LoadingState /> : null}
      {revisions && revisions.length === 0 ? (
        <EmptyState
          icon="🗂"
          title={t('designPage.emptyTitle')}
          text={t('designPage.emptyText')}
          action={
            <Link href={cadFilesPath} className={PRIMARY_LINK}>
              {t('designPage.emptyAction')}
            </Link>
          }
        />
      ) : null}
      {revisions && revisions.length > 0
        ? GROUPS.map((group) => {
            const items = revisions.filter((revision) => groupOf(revision.status) === group);
            if (items.length === 0) return null;
            return (
              <section key={group} aria-labelledby={`rev-group-${group}`} data-group={group}>
                <h2
                  id={`rev-group-${group}`}
                  className="mb-3 flex items-center gap-2 text-lg font-bold"
                >
                  {t(`designPage.groups.${group}`)}
                  <span className="rounded-full bg-(--color-border)/60 px-2 text-sm font-semibold dark:bg-white/15">
                    <Ltr>{items.length}</Ltr>
                  </span>
                </h2>
                <ul
                  aria-label={t(`designPage.groups.${group}`)}
                  className="m-0 grid list-none gap-3 p-0 md:grid-cols-2 xl:grid-cols-3"
                >
                  {items.map((revision) => (
                    <li key={revision.id}>
                      <RevisionCard revision={revision} href={`${basePath}/${revision.id}`} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        : null}
    </div>
  );
}

function RevisionCard({ revision, href }: { revision: DesignRevisionSummary; href: string }) {
  const { t, locale } = useI18n();
  const needsWork = revision.status === 'draft';
  // The drawing names the card («الرئيسي» / «ثانوي 2»); the number comes only with publishing.
  const drawing =
    revision.drawingKind === 'general'
      ? t('siteDrawings.label.general')
      : t('siteDrawings.label.secondary', { n: ltr(revision.drawingOrdinal) });
  const title = revision.revNo !== null ? `${drawing} #${revision.revNo}` : drawing;
  return (
    <article
      aria-label={title}
      data-revision={revision.id}
      className={`${PANEL} flex h-full flex-col gap-3 p-4 ${
        needsWork ? 'border-s-4 border-s-(--status-executed)' : ''
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="me-auto flex flex-col">
          <span className="text-lg font-bold">{drawing}</span>
          {revision.revNo !== null ? (
            <span className="text-sm text-(--color-textMuted)">
              {t('design.revision')} <Ltr>#{revision.revNo}</Ltr>
            </span>
          ) : null}
        </span>
        <DrawingKindBadge kind={revision.drawingKind} />
        <RevisionStatusBadge status={revision.status} />
      </div>
      {revision.status === 'failed' && revision.errorCode ? (
        <p className="text-sm">{t(`design.failure.${revision.errorCode}`)}</p>
      ) : null}
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="opacity-70">{t('design.file')}</dt>
        <dd className="m-0 min-w-0">
          <Ltr className="break-all">{revision.cadFileName}</Ltr>
        </dd>
        <dt className="opacity-70">{t('design.createdAt')}</dt>
        <dd className="m-0">{formatDateTime(revision.createdAt, locale)}</dd>
        <dt className="opacity-70">{t('design.crs')}</dt>
        <dd className="m-0 inline-flex flex-wrap items-center gap-2">
          <Ltr>{revision.crsEpsg}</Ltr>
          <span className="opacity-70">·</span>
          <span className="opacity-70">{t('design.unit')}</span>
          <Ltr>{revision.drawingUnit}</Ltr>
          {revision.unitsConflict ? (
            <span title={t('mapping.warning.title')}>
              <span aria-hidden="true">▲</span>
              <span className="sr-only">{t('mapping.warning.title')}</span>
            </span>
          ) : null}
        </dd>
      </dl>
      <div className="mt-auto">
        <Link href={href} className={needsWork ? PRIMARY_LINK : OUTLINE_LINK}>
          {needsWork ? t('flow.next.review') : t('designPage.open')}
          <span aria-hidden="true" className="rtl:-scale-x-100">
            →
          </span>
        </Link>
      </div>
    </article>
  );
}

export function DesignRevisionList({ projectId }: { projectId: string }) {
  const { locale } = useI18n();
  const { can } = useProject();
  const canRead = can('design:read');
  const query = useDesignRevisions(projectId, canRead);
  return (
    <DesignRevisionListView
      basePath={`/${locale}/projects/${projectId}/design-revisions`}
      cadFilesPath={`/${locale}/projects/${projectId}/cad-files`}
      revisions={canRead ? (query.data?.items ?? null) : []}
      errorCode={!canRead ? 'FORBIDDEN' : query.error ? errorCodeOf(query.error) : null}
    />
  );
}
