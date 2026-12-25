'use client';

import Link from 'next/link';
import { CROSS_CONNECTION_REASONS } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Select } from '@/shared/ui/form-controls';
import { Input } from '@/shared/ui/input';
import { Ltr } from '@/shared/ui/ltr';
import { PageHeader } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { isReason, useCrossConnection } from '../hooks/use-cross-connection';
import {
  cabinetId,
  fieldLabel,
  hasUpdateLink,
  reasonLabel,
  type VisibleCabinet,
} from '../model/cross-connection-model';
import { EmptyList, LoadingState } from '@/shared/ui/list-state';
import { FilterBar } from '@/shared/ui/filter-bar';

type Controller = ReturnType<typeof useCrossConnection>;
type SheetHref = (cabinet: VisibleCabinet['cabinet']) => string;

/** A link that looks like the outline button next to it. */
const LINK_BUTTON =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-(--color-link)/70 bg-(--color-surface) px-4 text-base font-semibold text-(--color-link) hover:border-(--color-link) hover:bg-(--color-brand)/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

function MissingList({ entry, updatesHref }: { entry: VisibleCabinet; updatesHref: string }) {
  const { t } = useI18n();
  return (
    <ul
      className="m-0 flex list-none flex-col gap-2 p-0"
      aria-label={t('crossConnection.missingList', { name: entry.cabinet.cabinetName })}
    >
      {entry.missing.map((item, index) => (
        <li
          key={`${item.boxName ?? ''}|${item.field}|${String(index)}`}
          className="rounded-md border border-(--color-border) p-3"
          data-reason={item.reason}
        >
          <dl className="m-0 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex flex-col">
              <dt className="text-sm font-medium">{t('crossConnection.box')}</dt>
              <dd className="m-0">
                {item.boxName === null ? (
                  t('crossConnection.cabinetItself')
                ) : (
                  <Ltr>{item.boxName}</Ltr>
                )}
              </dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-sm font-medium">{t('crossConnection.fieldColumn')}</dt>
              <dd className="m-0">{t(fieldLabel(item.field))}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-sm font-medium">{t('crossConnection.reasonColumn')}</dt>
              <dd className="m-0">
                <span aria-hidden="true">▲</span> {t(reasonLabel(item.reason))}
              </dd>
            </div>
            {item.comment ? (
              <div className="flex flex-col">
                <dt className="text-sm font-medium">{t('crossConnection.comment')}</dt>
                <dd className="m-0" data-comment>
                  <span dir="auto">{item.comment}</span>
                </dd>
              </div>
            ) : null}
            {item.workDate ? (
              <div className="flex flex-col">
                <dt className="text-sm font-medium">{t('crossConnection.workDate')}</dt>
                <dd className="m-0">
                  <Ltr>{item.workDate}</Ltr>
                </dd>
              </div>
            ) : null}
          </dl>
          {hasUpdateLink(item) ? (
            <Link
              href={updatesHref}
              className="mt-2 inline-flex min-h-11 items-center text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
            >
              {t('crossConnection.openUpdates')}
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function CabinetCard({
  entry,
  state,
  updatesHref,
  sheetHref,
}: {
  entry: VisibleCabinet;
  state: Controller;
  updatesHref: string;
  sheetHref: SheetHref;
}) {
  const { t } = useI18n();
  const { cabinet } = entry;
  const id = cabinetId(cabinet);
  const open = state.isOpen(cabinet) || state.filtering;
  const panelId = `cc-missing-${id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  const complete = cabinet.missing.length === 0;
  return (
    <Card className="flex flex-col gap-3 p-4" data-cabinet={cabinet.cabinetKey}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 flex flex-wrap items-center gap-2 text-lg font-semibold">
          <Ltr>{cabinet.cabinetName}</Ltr>
          <span className="text-sm font-normal">
            {t('crossConnection.boxes', { count: cabinet.boxCount })}
          </span>
        </h3>
        <span
          data-complete={complete ? 'true' : 'false'}
          className="inline-flex items-center gap-1 rounded-md border border-(--color-border) px-2 py-0.5 text-sm font-semibold"
        >
          <span aria-hidden="true">{complete ? '✓' : '▲'}</span>
          {complete
            ? t('crossConnection.complete')
            : t('crossConnection.missingCount', { count: cabinet.missing.length })}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link
          href={sheetHref(cabinet)}
          className={LINK_BUTTON}
          aria-label={`${t('crossConnection.openSheet')} ${cabinet.cabinetName}`}
        >
          {t('crossConnection.openSheet')}
        </Link>
        <Button
          variant="outline"
          disabled={state.downloadingId === id}
          aria-label={`${t('crossConnection.download')} ${cabinet.cabinetName}`}
          onClick={() => state.download(cabinet)}
        >
          {state.downloadingId === id ? t('common.loading') : t('crossConnection.download')}
        </Button>
        {!complete ? (
          <Button
            variant="outline"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => state.toggle(cabinet)}
          >
            {open ? t('crossConnection.hide') : t('crossConnection.show')}
          </Button>
        ) : null}
      </div>
      {!complete && open ? (
        <div id={panelId}>
          {entry.missing.length === 0 ? (
            <p className="m-0">{t('crossConnection.noMatch')}</p>
          ) : (
            <MissingList entry={entry} updatesHref={updatesHref} />
          )}
        </div>
      ) : null}
    </Card>
  );
}

export function CrossConnectionView({
  state,
  updatesHref,
  sheetHref,
}: {
  state: Controller;
  updatesHref: string;
  sheetHref: SheetHref;
}) {
  const { t } = useI18n();
  const error = !state.canRead ? 'FORBIDDEN' : state.errorCode;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader className="mb-0">
        <div>
          <h1 className="text-xl font-semibold">{t('crossConnection.title')}</h1>
          <p className="m-0 text-sm text-(--color-textMuted)">{t('crossConnection.hint')}</p>
        </div>
      </PageHeader>
      {state.loaded && state.total > 0 ? (
        <FilterBar
          active={state.query !== '' || state.reason !== ''}
          onClear={() => {
            state.setQuery('');
            state.setReason('');
          }}
        >
          <Input
            id="cc-search"
            type="search"
            label={t('crossConnection.search')}
            value={state.query}
            onChange={(event) => state.setQuery(event.target.value)}
          />
          <Select
            id="cc-reason"
            label={t('crossConnection.reasonFilter')}
            value={state.reason}
            onChange={(event) => {
              const value = event.target.value;
              state.setReason(isReason(value) ? value : '');
            }}
          >
            <option value="">{t('crossConnection.allReasons')}</option>
            {CROSS_CONNECTION_REASONS.map((reason) => (
              <option key={reason} value={reason}>
                {t(reasonLabel(reason))}
              </option>
            ))}
          </Select>
        </FilterBar>
      ) : null}
      {error ? <ErrorNotice code={error} /> : null}
      {state.downloadError ? <ErrorNotice code={state.downloadError} /> : null}
      {!error && !state.loaded ? <LoadingState /> : null}
      {state.loaded && state.total === 0 ? (
        <EmptyList>{t('crossConnection.empty')}</EmptyList>
      ) : null}
      {state.loaded && state.total > 0 && state.visible.length === 0 ? (
        <EmptyList status icon="⌕">
          {t('crossConnection.noMatch')}
        </EmptyList>
      ) : null}
      {state.visible.map((site) => (
        <section key={site.siteId} aria-labelledby={`cc-site-${site.siteId}`}>
          <h2 id={`cc-site-${site.siteId}`} className="mb-2 text-lg font-semibold">
            {site.siteName}
          </h2>
          <ul
            className="m-0 flex list-none flex-col gap-3 p-0"
            aria-label={t('crossConnection.list')}
          >
            {site.cabinets.map((entry) => (
              <li key={entry.cabinet.cabinetKey}>
                <CabinetCard
                  entry={entry}
                  state={state}
                  updatesHref={updatesHref}
                  sheetHref={sheetHref}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function CrossConnectionPage({ projectId }: { projectId: string }) {
  const { locale } = useI18n();
  const state = useCrossConnection(projectId);
  return (
    <CrossConnectionView
      state={state}
      updatesHref={`/${locale}/projects/${projectId}/updates`}
      sheetHref={(cabinet) =>
        `/${locale}/projects/${projectId}/cross-connection/${encodeURIComponent(cabinet.siteId)}?cabinet=${encodeURIComponent(cabinet.cabinetKey)}`
      }
    />
  );
}
