'use client';

import type { CrossConnectionBoxValues, CrossConnectionSheetResponse } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { EmptyList, LoadingState } from '@/shared/ui/list-state';
import { Ltr } from '@/shared/ui/ltr';
import { PageIntro, Panel } from '@/shared/ui/page-intro';
import { Table, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useCrossConnectionSheet } from '../hooks/use-cross-connection-sheet';
import { tubeColourText } from '@/features/installed-materials/model/tube-colour';
import {
  BOX_GROUPS,
  CABINET_GROUPS,
  SHEET_VIEWS,
  viewLabel,
  type SheetCell,
  type SheetColumn,
  type SheetView,
} from '../model/cross-connection-sheet-model';

type Controller = ReturnType<typeof useCrossConnectionSheet>;

/** The box column stays in view while the rest of the table scrolls sideways. */
const STICKY = 'sticky start-0 z-10';

/**
 * An empty cell reads «—»; a screen reader hears «empty». The span is `relative` so the hidden
 * label is clipped by the table's own scroll box and cannot widen the page on a phone.
 */
function CellValue({ value, ltr = false }: { value: SheetCell; ltr?: boolean | undefined }) {
  const { t } = useI18n();
  if (value === null) {
    return (
      <span data-empty className="relative text-(--color-textMuted)">
        <span aria-hidden="true">—</span>
        <span className="sr-only">{t('crossConnection.sheet.empty')}</span>
      </span>
    );
  }
  return ltr ? <Ltr>{value}</Ltr> : <span dir="auto">{value}</span>;
}

function CabinetValues({ cabinet }: { cabinet: CrossConnectionSheetResponse['cabinet'] }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="ccs-cabinet" className="flex flex-col gap-3">
      <h2 id="ccs-cabinet" className="m-0 text-lg font-semibold">
        {t('crossConnection.sheet.cabinetSection')}
      </h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {CABINET_GROUPS.map((group) => (
          <Panel key={group.key} className="flex min-w-0 flex-col gap-2" data-group={group.key}>
            <h3 className="m-0 text-base font-semibold">{t(group.label)}</h3>
            <dl className="m-0 flex flex-col">
              {group.columns.map((column) => (
                <div
                  key={column.key}
                  className="flex items-baseline justify-between gap-3 border-b border-dashed border-(--color-border) py-1.5 last:border-b-0"
                >
                  <dt className="shrink-0 text-sm text-(--color-textMuted)">{t(column.label)}</dt>
                  <dd className="m-0 min-w-0 text-end font-medium break-words">
                    <CellValue value={column.value(cabinet)} ltr={column.ltr} />
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
        ))}
      </div>
    </section>
  );
}

function ViewSwitch({ view, onChange }: { view: SheetView; onChange: (view: SheetView) => void }) {
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t('crossConnection.sheet.views')}
      className="inline-flex flex-wrap gap-1 rounded-xl border border-(--color-border) bg-(--color-surfaceMuted) p-1"
    >
      {SHEET_VIEWS.map((option) => {
        const active = option === view;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option)}
            className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) motion-reduce:transition-none ${
              active
                ? 'bg-(--color-brand) text-(--color-brandContrast) shadow-sm'
                : 'text-(--color-text) hover:bg-(--color-brand)/10'
            }`}
          >
            {t(viewLabel(option))}
          </button>
        );
      })}
    </div>
  );
}

function BoxTable({ boxes, view }: { boxes: CrossConnectionBoxValues[]; view: SheetView }) {
  const { t } = useI18n();
  const groups = BOX_GROUPS[view];
  const shownValue = (
    column: SheetColumn<CrossConnectionBoxValues>,
    box: CrossConnectionBoxValues,
  ) => {
    const value = column.value(box);
    return column.colour && value !== null ? tubeColourText(t, value) : value;
  };
  return (
    <Table
      aria-label={`${t('crossConnection.sheet.boxesSection')} – ${t(viewLabel(view))}`}
      data-view={view}
    >
      <thead>
        <tr>
          <Th rowSpan={2} className={`${STICKY} align-middle`}>
            {t('crossConnection.box')}
          </Th>
          {groups.map((group) => (
            <Th
              key={group.key}
              colSpan={group.columns.length}
              scope="colgroup"
              className="border-s border-(--color-border) text-center"
            >
              {t(group.label)}
            </Th>
          ))}
        </tr>
        <tr>
          {groups.flatMap((group) =>
            group.columns.map((column, index) => (
              <Th
                key={`${group.key}-${column.key}`}
                className={index === 0 ? 'border-s border-(--color-border)' : ''}
              >
                {t(column.label)}
              </Th>
            )),
          )}
        </tr>
      </thead>
      <tbody>
        {boxes.map((box, row) => (
          <tr key={box.featureId} data-box={box.name} className="group">
            <th
              scope="row"
              className={`${STICKY} border-(--color-border) bg-(--color-surface) px-3 py-3 text-start font-semibold whitespace-nowrap group-even:bg-[color-mix(in_srgb,var(--color-surfaceMuted)_40%,var(--color-surface))] ${
                row === boxes.length - 1 ? '' : 'border-b'
              }`}
            >
              <Ltr>{box.name}</Ltr>
            </th>
            {groups.flatMap((group) =>
              group.columns.map((column, index) => (
                <td
                  key={`${group.key}-${column.key}`}
                  className={`border-b border-(--color-border) px-3 py-3 align-middle ${
                    column.wrap ? 'min-w-48' : 'whitespace-nowrap'
                  } ${index === 0 ? 'border-s' : ''}`}
                >
                  <CellValue value={shownValue(column, box)} ltr={column.ltr} />
                </td>
              )),
            )}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function CrossConnectionSheetView({
  state,
  backHref,
}: {
  state: Controller;
  backHref: string;
}) {
  const { t } = useI18n();
  const data = state.data;
  const error = !state.canRead ? 'FORBIDDEN' : state.errorCode;
  const complete = data !== null && data.missingCount === 0;
  return (
    <div className="flex flex-col gap-5">
      <PageIntro
        icon="🗂"
        back={{ href: backHref, label: t('crossConnection.sheet.back') }}
        title={
          <span className="inline-flex flex-wrap items-baseline gap-x-2">
            {t('crossConnection.sheet.title')}
            {data ? (
              <>
                {' '}
                <Ltr>{data.cabinetName}</Ltr>
              </>
            ) : null}
          </span>
        }
        lead={t('crossConnection.sheet.lead')}
        meta={
          data ? (
            <>
              <span>{data.siteName}</span>
              <span>{t('crossConnection.boxes', { count: data.cabinet.boxCount })}</span>
              <span
                data-complete={complete ? 'true' : 'false'}
                className="inline-flex items-center gap-1 rounded-md border border-(--color-border) px-2 py-0.5 text-sm font-semibold"
              >
                <span aria-hidden="true">{complete ? '✓' : '▲'}</span>
                {complete
                  ? t('crossConnection.complete')
                  : t('crossConnection.missingCount', { count: data.missingCount })}
              </span>
            </>
          ) : undefined
        }
        action={
          data ? (
            <Button variant="outline" disabled={state.downloading} onClick={state.download}>
              {state.downloading ? t('common.loading') : t('crossConnection.download')}
            </Button>
          ) : undefined
        }
      />
      {!state.hasCabinet ? <EmptyList>{t('crossConnection.sheet.noCabinet')}</EmptyList> : null}
      {state.hasCabinet && error ? <ErrorNotice code={error} /> : null}
      {state.downloadError ? <ErrorNotice code={state.downloadError} /> : null}
      {state.hasCabinet && !error && data === null ? <LoadingState /> : null}
      {data ? (
        <>
          <CabinetValues cabinet={data.cabinet} />
          <section aria-labelledby="ccs-boxes" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="ccs-boxes" className="m-0 text-lg font-semibold">
                {t('crossConnection.sheet.boxesSection')}
              </h2>
              {data.boxes.length > 0 ? (
                <ViewSwitch view={state.view} onChange={state.setView} />
              ) : null}
            </div>
            {data.boxes.length === 0 ? (
              <EmptyList>{t('crossConnection.sheet.noBoxes')}</EmptyList>
            ) : (
              <BoxTable boxes={data.boxes} view={state.view} />
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

export function CrossConnectionSheetPage({
  projectId,
  siteId,
  cabinetKey,
}: {
  projectId: string;
  siteId: string;
  cabinetKey: string | null;
}) {
  const { locale } = useI18n();
  const state = useCrossConnectionSheet(projectId, siteId, cabinetKey);
  return (
    <CrossConnectionSheetView
      state={state}
      backHref={`/${locale}/projects/${projectId}/cross-connection`}
    />
  );
}
