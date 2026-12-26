'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  correctionSignOf,
  lineStateCounts,
  formatOdfPorts,
  type UpdateListItem,
  type UpdateListLine,
} from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { DrawingKindBadge } from '@/shared/ui/drawing-kind-badge';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Ltr } from '@/shared/ui/ltr';
import { Pagination } from '@/shared/ui/pagination';
import { Checkbox, Select } from '@/shared/ui/form-controls';
import { Notice } from '@/shared/ui/notice';
import { PageHeader } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatDateTime } from '@/shared/lib/format';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import { CabinetWarnings } from '@/features/installed-materials/components/cabinet-warnings';
import { LineMaterials } from '@/features/installed-materials/components/line-materials';
import { renderMessage } from '@/features/installed-materials/model/installed-materials-model';
import { updatePhotoUrl } from '../api/updates-api';
import { useLineActions } from '../hooks/use-line-actions';
import {
  useLineReview,
  type LineReviewController,
  type ReviewDone,
} from '../hooks/use-line-review';
import { useUpdateList } from '../hooks/use-update-list';
import { isSelectable, lineKey } from '../model/line-review-model';
import {
  drawingLabel,
  FILTER_LABEL,
  FLAG_LABEL,
  gpsText,
  isStatusFilter,
  LINE_STATE_ICON,
  STATUS_FILTERS,
  STATUS_ICON,
  STATUS_LABEL,
  type StatusFilter,
} from '../model/update-list-model';
import { LineDimensionsText } from './line-dimensions';
import { LinePartText } from './line-part';
import { LineActions, LineHistory, LineStatusBadge } from './line-review';
import { UpdateElement, updateElementText } from './update-element';
import { EmptyList, LoadingState } from '@/shared/ui/list-state';
import { FilterBar } from '@/shared/ui/filter-bar';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-sm font-medium">{label}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  );
}

function LineRow({
  projectId,
  update,
  line,
  review,
}: {
  projectId: string;
  update: UpdateListItem;
  line: UpdateListLine;
  review: LineReviewController;
}) {
  const { t } = useI18n();
  const actions = useLineActions(review, update, line);
  const key = lineKey(update.id, line.lineNo);
  const inForce = line.review?.quantity ?? line.quantity;
  const performer =
    line.performer === null
      ? null
      : line.performer.kind === 'self'
        ? line.performer.scope
          ? `${t('updatesList.line.self')} — ${line.performer.scope}`
          : t('updatesList.line.self')
        : line.performer.scope
          ? `${line.performer.contractorName} — ${line.performer.scope}`
          : line.performer.contractorName;
  return (
    <li
      className="flex flex-col gap-1 border-t border-(--color-border) py-2 first:border-t-0"
      data-line={key}
    >
      <span className="flex flex-wrap items-center gap-2">
        {isSelectable(line) ? (
          <Checkbox
            id={`select-${key}`}
            label={t('updatesList.review.select', { code: line.itemCode })}
            checked={review.selected.has(key)}
            onChange={() => review.toggle(update.id, line.lineNo)}
          />
        ) : null}
        <LineStatusBadge line={line} />
        <span className="font-semibold">
          {t(line.role === 'work' ? 'updatesList.line.work' : 'updatesList.line.material')}
        </span>
        {' · '}
        <Ltr>{line.itemCode}</Ltr> {line.itemDescription}
      </span>
      <span className="text-sm">
        {line.dimensions ? (
          <LineDimensionsText dimensions={line.dimensions} quantity={line.quantity} />
        ) : (
          <span>
            <Ltr>{line.quantity}</Ltr> {line.unit}
          </span>
        )}
        {' · '}
        {t('updatesList.line.workOrder', { number: line.workOrderNumber })}
        {performer ? ` · ${performer}` : null}
      </span>
      {/* «الكمية المعتمدة» only once the line is approved: before, it waits for review. */}
      {inForce !== line.quantity && line.review?.status === 'approved' ? (
        <span className="text-sm" data-quantity-in-force>
          {t('updatesList.review.quantityInForce')} <Ltr>{inForce}</Ltr> {line.unit}
        </span>
      ) : null}
      <LinePartText projectId={projectId} update={update} line={line} />
      <CorrectedSign line={line} />
      {actions.mode !== 'correct' ? (
        <LineMaterials materials={line.materials} missing={line.materialsMissing} />
      ) : null}
      {actions.mode !== 'correct' && line.odfPorts.length > 0 ? (
        <span className="text-sm" data-odf-ports-text>
          {t('odfPorts.label')} <Ltr>{formatOdfPorts(line.odfPorts)}</Ltr>
        </span>
      ) : null}
      {line.review ? <LineHistory review={line.review} /> : null}
      <LineActions
        projectId={projectId}
        review={review}
        update={update}
        line={line}
        actions={actions}
      />
    </li>
  );
}

/**
 * ADR-092 (user test item 12): a line the supervisor corrected says so on its face — who, the
 * quantity before and after, the reason it was returned for and his note — not only in the
 * folded history.
 */
function CorrectedSign({ line }: { line: UpdateListLine }) {
  const { t } = useI18n();
  const sign = correctionSignOf(line.review);
  if (!sign) return null;
  return (
    <div
      className="flex flex-col gap-0.5 rounded-md border-s-4 border-(--status-inProgress) bg-(--status-inProgress)/10 px-2 py-1 text-sm"
      data-testid="line-corrected"
    >
      <span className="font-semibold">
        {t('updatesList.review.corrected.title', {
          name: sign.correctedByName,
          before: ltr(sign.quantityBefore),
          after: ltr(sign.quantityAfter),
          unit: line.unit,
        })}
      </span>
      {sign.returnReason ? (
        <span>
          {t('updatesList.review.returnReason')} {sign.returnReason}
        </span>
      ) : null}
      {sign.note ? (
        <span>{t('updatesList.review.corrected.note', { note: sign.note })}</span>
      ) : null}
    </div>
  );
}

/** «تم اعتماد البند · كابينة 1-7»: the last decision went through (ADR-092). */
function DoneNotice({ done, items }: { done: ReviewDone; items: readonly UpdateListItem[] }) {
  const { t, locale } = useI18n();
  const update = done.updateId ? items.find((item) => item.id === done.updateId) : undefined;
  const text =
    done.count > 1 && done.decision !== 'correct'
      ? t('updatesList.review.done.approveMany', { count: done.count })
      : t(`updatesList.review.done.${done.decision}`);
  return (
    <Notice kind="success">
      <span data-review-done>
        {update ? `${text} · ${updateElementText(update, t, locale)}` : text}
      </span>
    </Notice>
  );
}

const STATE_BADGE =
  'inline-flex items-center gap-1 rounded-md border border-(--color-border) px-2 py-0.5 text-sm font-semibold';

/**
 * User test item 42: the state of a record is said from its lines — one word when they all agree,
 * otherwise each state with its count — never «بانتظار المراجعة» over lines already decided.
 */
function LineStates({ update }: { update: UpdateListItem }) {
  const { t } = useI18n();
  const counts = lineStateCounts(
    update.lines.flatMap((line) => (line.review ? [line.review.status] : [])),
  );
  if (counts.length === 0) {
    return (
      <span data-status={update.status} className={STATE_BADGE}>
        <span aria-hidden="true">{STATUS_ICON[update.status]}</span>
        {t(STATUS_LABEL[update.status])}
      </span>
    );
  }
  const single = counts.length === 1 ? counts[0] : undefined;
  return (
    <span data-line-states className="flex flex-wrap items-center gap-1">
      {single ? (
        <span data-status={single.status} className={STATE_BADGE}>
          <span aria-hidden="true">{LINE_STATE_ICON[single.status]}</span>
          {t(FILTER_LABEL[single.status])}
        </span>
      ) : (
        counts.map(({ status, count }) => (
          <span key={status} data-status={status} className={STATE_BADGE}>
            <span aria-hidden="true">{LINE_STATE_ICON[status]}</span>
            {t(FILTER_LABEL[status])} (<Ltr>{count}</Ltr>)
          </span>
        ))
      )}
    </span>
  );
}

export function UpdateCard({
  projectId,
  update,
  review,
}: {
  projectId: string;
  update: UpdateListItem;
  review: LineReviewController;
}) {
  const { t, locale } = useI18n();
  const drawing = drawingLabel(update.drawingKind, update.drawingOrdinal);
  return (
    <Card className="flex flex-col gap-3" data-update={update.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-lg font-semibold">
          <UpdateElement update={update} />
        </h2>
        <LineStates update={update} />
      </div>
      <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label={t('updatesList.field.site')}>{update.siteName ?? '—'}</Field>
        <Field label={t('updatesList.field.drawing')}>
          <span className="inline-flex flex-wrap items-center gap-2">
            <DrawingKindBadge kind={update.drawingKind} />
            {t(drawing.key, drawing.params)}
            <span className="text-sm">{t('updatesList.field.revision', { n: update.revNo })}</span>
          </span>
        </Field>
        <Field label={t('updatesList.field.workType')}>
          {t(`items.workTypes.${update.workType}`)}
        </Field>
        <Field label={t('updatesList.field.supervisor')}>{update.supervisorName}</Field>
        <Field label={t('updatesList.field.workDate')}>
          {update.workDate ? <Ltr>{update.workDate}</Ltr> : t('updatesList.noDate')}
        </Field>
        <Field label={t('updatesList.field.received')}>
          <Ltr>{formatDateTime(update.receivedAt, locale)}</Ltr>
        </Field>
        <Field label={t('updatesList.field.captured')}>
          <Ltr>{formatDateTime(update.capturedAt, locale)}</Ltr>
        </Field>
        <Field label={t('updatesList.field.gps')}>
          {update.gps ? (
            <span className="flex flex-col">
              <Ltr>{gpsText(update.gps.lat, update.gps.lon)}</Ltr>
              {update.gps.accuracyM !== null ? (
                <span className="text-sm">
                  {t('updatesList.gps.accuracy', { accuracy: Math.round(update.gps.accuracyM) })}
                </span>
              ) : null}
              {update.gpsDistanceM !== null ? (
                <span className="text-sm">
                  {t('updatesList.gps.distance', { distance: update.gpsDistanceM })}
                </span>
              ) : null}
            </span>
          ) : (
            t('updatesList.gps.none')
          )}
        </Field>
        <Field label={t('updatesList.field.flags')}>
          {update.flags.length === 0 ? (
            t('updatesList.none')
          ) : (
            <ul className="m-0 flex list-none flex-col p-0">
              {update.flags.map((flag) => (
                <li key={flag} data-flag={flag}>
                  <span aria-hidden="true">▲</span> {t(FLAG_LABEL[flag])}
                </li>
              ))}
            </ul>
          )}
        </Field>
      </dl>
      <section aria-label={t('updatesList.field.lines')}>
        <h3 className="m-0 text-base font-semibold">{t('updatesList.field.lines')}</h3>
        <ul className="m-0 list-none p-0">
          {update.lines.map((line) => (
            <LineRow
              key={line.lineNo}
              projectId={projectId}
              update={update}
              line={line}
              review={review}
            />
          ))}
        </ul>
      </section>
      {update.label || update.note || update.reviewReason ? (
        <dl className="m-0 flex flex-col gap-2">
          {update.label ? <Field label={t('updatesList.field.label')}>{update.label}</Field> : null}
          {update.note ? <Field label={t('updatesList.field.note')}>{update.note}</Field> : null}
          {update.reviewReason ? (
            <Field label={t('updatesList.field.reviewReason')}>{update.reviewReason}</Field>
          ) : null}
        </dl>
      ) : null}
      <section aria-label={t('updatesList.field.photos')}>
        <h3 className="m-0 text-base font-semibold">{t('updatesList.field.photos')}</h3>
        {update.photos.length === 0 ? (
          <p className="m-0">{t('updatesList.photo.none')}</p>
        ) : (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {update.photos.map((photo, index) =>
              photo.stored ? (
                <li key={photo.photoId}>
                  <a
                    href={updatePhotoUrl(projectId, photo.photoId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
                  >
                    {/* Photos come through the authenticated proxy; next/image cannot fetch them. */}
                    <img
                      src={updatePhotoUrl(projectId, photo.photoId)}
                      alt={t('updatesList.photo.open', { n: index + 1 })}
                      loading="lazy"
                      className="h-28 w-28 rounded-md border border-(--color-border) object-cover"
                    />
                  </a>
                </li>
              ) : (
                <li key={photo.photoId} className="text-sm">
                  {t('updatesList.photo.uploading', { n: index + 1 })}
                </li>
              ),
            )}
          </ul>
        )}
      </section>
    </Card>
  );
}

/** Bulk approval, the above-work-order warning and the error of the last review request. */
function ReviewBar({ review, items }: { review: LineReviewController; items: UpdateListItem[] }) {
  const { t } = useI18n();
  // ADR-092 (user test item 11): «اعتماد المحدد» asks before it approves.
  const [asking, setAsking] = useState(false);
  const selectable = items.flatMap((update) =>
    update.lines.filter(isSelectable).map((line) => lineKey(update.id, line.lineNo)),
  );
  if (selectable.length === 0 && !review.warning && !review.error && !review.done) return null;
  const allSelected = selectable.length > 0 && selectable.every((key) => review.selected.has(key));
  return (
    <div className="sticky top-0 z-10 flex flex-col gap-2 bg-(--color-surface) py-1">
      {selectable.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <Checkbox
            id="select-all-lines"
            label={t('updatesList.review.selectAll')}
            checked={allSelected}
            onChange={() => review.setMany(selectable, !allSelected)}
          />
          <Button
            disabled={review.busy || review.selected.size === 0 || asking}
            onClick={() => setAsking(true)}
          >
            {t('updatesList.review.approveSelected')}
          </Button>
          <span className="text-sm">
            {t('updatesList.review.selectedCount', { count: review.selected.size })}
          </span>
        </div>
      ) : null}
      {asking && review.selected.size > 0 ? (
        <div className="flex flex-wrap items-center gap-2" data-confirm-approve-selected>
          <p className="m-0 font-semibold">
            {t('updatesList.review.confirmApproveMany', { count: review.selected.size })}
          </p>
          <Button
            disabled={review.busy}
            onClick={() => {
              setAsking(false);
              void review.approveSelected();
            }}
          >
            {t('updatesList.review.confirmYes')}
          </Button>
          <Button variant="outline" onClick={() => setAsking(false)}>
            {t('common.cancel')}
          </Button>
        </div>
      ) : null}
      {review.done ? <DoneNotice done={review.done} items={items} /> : null}
      {review.error ? <Notice kind="error">{renderMessage(t, review.error)}</Notice> : null}
      {review.warning ? (
        <Notice kind="warning">
          <div className="flex flex-col gap-2" data-above-work-order>
            <p className="m-0 font-semibold">{t('updatesList.review.above.title')}</p>
            <ul className="m-0 list-none p-0">
              {review.warning.items.map((item) => (
                <li key={item.workOrderItemId}>
                  <Ltr>{item.code}</Ltr>
                  {' · '}
                  {t('updatesList.review.above.workOrderQuantity')}{' '}
                  <Ltr>{item.workOrderQuantity}</Ltr>
                  {' · '}
                  {t('updatesList.review.above.acceptedQuantity')}{' '}
                  <Ltr>{item.acceptedQuantity}</Ltr>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button disabled={review.busy} onClick={() => void review.confirmAbove()}>
                {t('updatesList.review.above.confirm')}
              </Button>
              <Button variant="outline" onClick={review.dismissWarning}>
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        </Notice>
      ) : null}
    </div>
  );
}

interface UpdateListViewProps {
  projectId: string;
  review: LineReviewController;
  items: UpdateListItem[] | null;
  total: number;
  sites: { id: string; name: string }[];
  page: number;
  pageSize: number;
  status: StatusFilter;
  siteId: string;
  errorCode: ClientErrorCode | null;
  onStatusChange: (status: StatusFilter) => void;
  onSiteChange: (siteId: string) => void;
  onPageChange: (page: number) => void;
  /** Page-level warnings shown under the title (cabinets short of patch cords). */
  warnings?: React.ReactNode;
  /** The recording screen (ADR-067) for those who may record; null otherwise. */
  recordHref?: string | null;
}

export function UpdateListView({
  projectId,
  review,
  items,
  total,
  sites,
  page,
  pageSize,
  status,
  siteId,
  errorCode,
  onStatusChange,
  onSiteChange,
  onPageChange,
  warnings,
  recordHref = null,
}: UpdateListViewProps) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader className="mb-0">
        <div>
          <h1 className="text-xl font-semibold">{t('updatesList.title')}</h1>
          <p className="m-0 text-sm text-(--color-textMuted)">{t('updatesList.hint')}</p>
        </div>
        {recordHref ? (
          <Link
            href={recordHref}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-transparent bg-(--color-brand) px-4 font-semibold text-(--color-brandContrast) shadow-sm hover:bg-(--color-brandHover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
          >
            {t('nav.record')}
          </Link>
        ) : null}
      </PageHeader>
      <FilterBar
        active={status !== 'all' || siteId !== ''}
        onClear={() => {
          if (status !== 'all') onStatusChange('all');
          if (siteId !== '') onSiteChange('');
        }}
        summary={items && items.length > 0 ? t('updatesList.count', { count: total }) : undefined}
      >
        <Select
          id="updates-status-filter"
          label={t('updatesList.filter.status')}
          value={status}
          onChange={(event) => {
            if (isStatusFilter(event.target.value)) onStatusChange(event.target.value);
          }}
        >
          {STATUS_FILTERS.map((value) => (
            <option key={value} value={value}>
              {t(FILTER_LABEL[value])}
            </option>
          ))}
        </Select>
        <Select
          id="updates-site-filter"
          label={t('updatesList.filter.site')}
          value={siteId}
          onChange={(event) => onSiteChange(event.target.value)}
        >
          <option value="">{t('updatesList.filter.allSites')}</option>
          {sites.map((site) => (
            <option key={site.id} value={site.id}>
              {site.name}
            </option>
          ))}
        </Select>
      </FilterBar>
      {warnings}
      {errorCode ? <ErrorNotice code={errorCode} /> : null}
      {!errorCode && items === null ? <LoadingState /> : null}
      {items && items.length === 0 ? <EmptyList>{t('updatesList.empty')}</EmptyList> : null}
      {items && items.length > 0 ? (
        <>
          <ReviewBar review={review} items={items} />
          <ul className="m-0 flex list-none flex-col gap-3 p-0" aria-label={t('updatesList.title')}>
            {items.map((update) => (
              <li key={update.id}>
                <UpdateCard projectId={projectId} update={update} review={review} />
              </li>
            ))}
          </ul>
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={onPageChange} />
        </>
      ) : null}
    </div>
  );
}

export function UpdateList({ projectId }: { projectId: string }) {
  const { locale } = useI18n();
  const state = useUpdateList(projectId);
  const review = useLineReview(projectId, state.items);
  const { clearSelection } = review;
  return (
    <UpdateListView
      projectId={projectId}
      review={review}
      recordHref={state.canRecord ? `/${locale}/projects/${projectId}/record` : null}
      warnings={<CabinetWarnings projectId={projectId} enabled={state.canRead} />}
      items={state.canRead ? state.items : []}
      total={state.total}
      sites={state.sites}
      page={state.page}
      pageSize={state.pageSize}
      status={state.status}
      siteId={state.siteId}
      errorCode={!state.canRead ? 'FORBIDDEN' : state.errorCode}
      onStatusChange={(next) => {
        clearSelection();
        state.changeStatus(next);
      }}
      onSiteChange={(next) => {
        clearSelection();
        state.changeSite(next);
      }}
      onPageChange={(next) => {
        clearSelection();
        state.changePage(next);
      }}
    />
  );
}
