'use client';

import Link from 'next/link';
import { useState } from 'react';
import type {
  ContractItemAvailability,
  WorkOrderDetail as WorkOrderDetailData,
} from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { PageHeader, Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatDecimal, formatMoney } from '@/shared/lib/decimal';
import { useWorkOrderDetail } from '../hooks/use-work-order-detail';
import { AttachmentsPanel } from './attachments-panel';
import { SitesPanel } from './sites-panel';
import { HeaderFormView } from './header-form';
import { AddLinesPanel } from './add-lines-panel';
import { QuantityForm } from './quantity-form';
import { WorkOrderErrorNotice } from './work-order-error';
import { EmptyList, LoadingState } from '@/shared/ui/list-state';
import { PANEL } from '@/shared/ui/page-intro';
import { Pagination, pageCount } from '@/shared/ui/pagination';
import { TableSearch } from '@/shared/ui/table-search';
import { matchesSearch } from '@/shared/lib/search-form';

/** Lines shown per page of the items table (owner request 2026-12-21). */
export const ITEMS_PAGE_SIZE = 10;

type DetailState = ReturnType<typeof useWorkOrderDetail>;

const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

/** A page this work order leads to, drawn as a quiet action chip. */
const CHIP = `inline-flex min-h-11 items-center gap-2 rounded-lg border border-(--color-border) bg-(--color-surface) px-3 text-sm font-semibold text-(--color-link) shadow-(--shadow-card) transition-colors hover:border-(--color-link) hover:bg-(--color-brand)/5 motion-reduce:transition-none ${FOCUS}`;

function Icon({ d }: { d: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  takeoff: 'M3 17 17 3l4 4L7 21H3zM7 13l2 2M10 10l2 2M13 7l2 2',
  certificate: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  contractors:
    'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6',
};

function Field({
  label,
  children,
  className = '',
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <dt className="text-xs font-medium text-(--color-textMuted)">{label}</dt>
      <dd className="mt-1 min-h-6 font-semibold">{children}</dd>
    </div>
  );
}

/** A headline figure of the order; the total carries the accent. */
function Kpi({
  label,
  children,
  accent = false,
}: {
  label: string;
  children: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <div
      className={`bg-(--color-surface) px-5 py-4 ${accent ? 'border-s-4 border-s-(--color-accent)' : ''}`}
    >
      <dt className="text-xs font-medium text-(--color-textMuted)">{label}</dt>
      <dd className="mt-1 text-xl leading-tight font-bold tabular-nums sm:text-2xl">{children}</dd>
    </div>
  );
}

function HeaderSummary({
  workOrder,
  state,
}: {
  workOrder: WorkOrderDetailData;
  state: DetailState;
}) {
  const { t, locale } = useI18n();
  return (
    <div className={`${PANEL} overflow-hidden`}>
      <dl className="grid grid-cols-2 gap-px border-b border-(--color-border) bg-(--color-border) lg:grid-cols-4">
        <Kpi label={t('workOrders.total')} accent>
          <Ltr>{formatMoney(workOrder.total, workOrder.currency, locale)}</Ltr>
        </Kpi>
        <Kpi label={t('workOrders.itemCount')}>
          <Ltr>{workOrder.itemCount}</Ltr>
        </Kpi>
        <Kpi label={t('workOrders.allowancePercent')}>
          {workOrder.allowancePercent !== null ? <Ltr>{workOrder.allowancePercent}%</Ltr> : '—'}
        </Kpi>
        <Kpi label={t('workOrders.version')}>
          <Ltr>{workOrder.version}</Ltr>
        </Kpi>
      </dl>
      <dl className="grid gap-x-6 gap-y-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
        <Field label={t('workOrders.number')}>
          <Ltr>{workOrder.number}</Ltr>
        </Field>
        <Field label={t('workOrders.title')}>{workOrder.title ?? '—'}</Field>
        <Field label={t('workOrders.central')}>{workOrder.central ?? '—'}</Field>
        <Field label={t('workOrders.governorate')}>{workOrder.governorate ?? '—'}</Field>
        <Field label={t('workOrders.issuedOn')}>
          {workOrder.issuedOn ? <Ltr>{workOrder.issuedOn}</Ltr> : '—'}
        </Field>
        <Field label={t('workOrders.source')}>{t(`workOrders.sources.${workOrder.source}`)}</Field>
        <Field label={t('workOrders.notes')} className="sm:col-span-2 lg:col-span-3">
          <span className="font-normal whitespace-pre-line">{workOrder.notes ?? '—'}</span>
        </Field>
      </dl>
      {state.canWrite ? (
        <div className="flex flex-wrap gap-2 border-t border-(--color-border) bg-(--color-surfaceMuted)/40 px-5 py-3">
          <Button variant="outline" onClick={state.startEditHeader}>
            {t('workOrders.editHeader')}
          </Button>
          {state.confirmOrder ? (
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label={t('workOrders.confirmDelete')}
            >
              <span>{t('workOrders.confirmDelete')}</span>
              <Button disabled={state.deletingOrder} onClick={state.deleteOrder}>
                {t('common.delete')}
              </Button>
              <Button variant="outline" onClick={() => state.askDeleteOrder(false)}>
                {t('common.cancel')}
              </Button>
            </div>
          ) : (
            <Button variant="outline" onClick={() => state.askDeleteOrder(true)}>
              {t('workOrders.delete')}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}

function ContractCells({ available }: { available: ContractItemAvailability | undefined }) {
  const { locale } = useI18n();
  return (
    <>
      <Td className="text-end">
        {available ? <Ltr>{formatDecimal(available.contractQuantity, locale)}</Ltr> : '—'}
      </Td>
      <Td className="text-end">
        {available ? <Ltr>{formatDecimal(available.availableQuantity, locale)}</Ltr> : '—'}
      </Td>
    </>
  );
}

function ItemsTable({ workOrder, state }: { workOrder: WorkOrderDetailData; state: DetailState }) {
  const { t, locale } = useI18n();
  const showContract = state.canWrite && state.availabilityItems.length > 0;
  const duplicateCodes = new Set(workOrder.duplicateCodes.map((entry) => entry.code));
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const shownItems = searching
    ? workOrder.items.filter((item) =>
        matchesSearch(query, [
          item.lineNo,
          item.code,
          item.description,
          item.unit,
          item.group?.main,
          item.group?.sub,
          item.workType ? t(`items.workTypes.${item.workType}`) : null,
        ]),
      )
    : workOrder.items;
  // A delete can shrink the list under the current page: stay on the last page that exists.
  const current = Math.min(page, pageCount(shownItems.length, ITEMS_PAGE_SIZE));
  const pageItems = shownItems.slice((current - 1) * ITEMS_PAGE_SIZE, current * ITEMS_PAGE_SIZE);
  return (
    <section aria-labelledby="items-title">
      <PageHeader>
        <h2 id="items-title" className="flex items-center gap-2 text-lg font-semibold">
          {t('items.title')}
          <Ltr className="rounded-full bg-(--color-surfaceMuted) px-2 py-0.5 text-sm font-medium text-(--color-textMuted)">
            {workOrder.items.length}
          </Ltr>
        </h2>
        {state.canWrite && state.itemEditor === null ? (
          <Button onClick={state.openAddItem}>{t('items.add')}</Button>
        ) : null}
      </PageHeader>
      {workOrder.duplicateCodes.length > 0 ? (
        <Notice kind="warning" className="mb-3">
          <p className="font-semibold">{t('items.duplicatesPresent')}</p>
          <ul className="mt-1 list-disc ps-5">
            {workOrder.duplicateCodes.map((entry) => (
              <li key={entry.code}>
                {t('items.duplicateLine', {
                  code: entry.code,
                  lines: entry.lineNos.join(', '),
                })}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {state.actionError ? (
        <WorkOrderErrorNotice error={state.actionError} className="mb-3" />
      ) : null}
      {state.canWrite && state.itemEditor?.mode === 'add' ? (
        <div className="mb-4">
          <AddLinesPanel
            projectId={workOrder.projectId}
            workOrderId={workOrder.id}
            items={state.availabilityItems}
            disabledIds={state.contractItemIdsInOrder}
            onDone={state.closeItemEditor}
          />
        </div>
      ) : null}
      {state.canWrite && state.itemEditor?.mode === 'edit' ? (
        <div className="mb-4">
          <QuantityForm
            key={state.itemEditor.item.id}
            projectId={workOrder.projectId}
            workOrderId={workOrder.id}
            item={state.itemEditor.item}
            availability={
              state.itemEditor.item.contractItemId
                ? state.availabilityByContractItem.get(state.itemEditor.item.contractItemId)
                : undefined
            }
            onDone={state.closeItemEditor}
          />
        </div>
      ) : null}
      {workOrder.items.length > ITEMS_PAGE_SIZE ? (
        <TableSearch
          id="items-search"
          label={t('items.tableSearch.label')}
          placeholder={t('items.tableSearch.placeholder')}
          value={query}
          onChange={(value) => {
            setQuery(value);
            setPage(1);
          }}
          shown={shownItems.length}
          total={workOrder.items.length}
        />
      ) : null}
      {workOrder.items.length === 0 ? (
        <EmptyList>{t('items.empty')}</EmptyList>
      ) : searching && shownItems.length === 0 ? (
        <EmptyList>{t('items.tableSearch.noMatch')}</EmptyList>
      ) : (
        <Table aria-label={t('items.title')}>
          <thead>
            <tr>
              <Th>{t('items.lineNo')}</Th>
              <Th>{t('items.code')}</Th>
              <Th>{t('items.workType')}</Th>
              <Th>{t('items.description')}</Th>
              <Th>{t('items.mainGroup')}</Th>
              <Th>{t('items.subGroup')}</Th>
              <Th>{t('items.unit')}</Th>
              <Th className="text-end">{t('items.quantity')}</Th>
              {showContract ? <Th className="text-end">{t('items.contractQuantity')}</Th> : null}
              {showContract ? <Th className="text-end">{t('items.availableAfter')}</Th> : null}
              <Th className="text-end">{t('items.unitPrice')}</Th>
              <Th className="text-end">{t('items.amount')}</Th>
              {state.canWrite ? <Th>{t('common.actions')}</Th> : null}
            </tr>
          </thead>
          <tbody>
            {pageItems.map((item) => (
              <tr key={item.id}>
                <Td>
                  <Ltr>{item.lineNo}</Ltr>
                </Td>
                <Td className="whitespace-nowrap">
                  <Ltr>{item.code}</Ltr>
                  {item.contractItemId === null ? (
                    <span className="ms-2 inline-flex rounded-full bg-(--color-surfaceMuted) px-2 py-0.5 text-xs font-medium text-(--color-textMuted) ring-1 ring-(--color-border) ring-inset">
                      {t('items.legacy')}
                    </span>
                  ) : null}
                  {duplicateCodes.has(item.code) ? (
                    <span className="ms-2 inline-flex rounded-full bg-(--status-inProgress)/15 px-2 py-0.5 text-xs font-medium ring-1 ring-(--status-inProgress)/60 ring-inset">
                      <span aria-hidden="true">▲ </span>
                      {t('items.duplicateBadge')}
                    </span>
                  ) : null}
                </Td>
                <Td>
                  {item.workType ? (
                    t(`items.workTypes.${item.workType}`)
                  ) : (
                    <span className="text-(--status-rejected)">{t('items.workTypeNone')}</span>
                  )}
                </Td>
                <Td className="min-w-56">{item.description}</Td>
                <Td>{item.group?.main}</Td>
                <Td>{item.group?.sub}</Td>
                {/* Units can be up to 64 characters: wrap inside a bounded column (ADR-016). */}
                <Td className="max-w-48 min-w-24 wrap-break-word">{item.unit}</Td>
                <Td className="text-end">
                  <Ltr>{formatDecimal(item.quantity, locale)}</Ltr>
                </Td>
                {showContract ? (
                  <ContractCells
                    available={
                      item.contractItemId
                        ? state.availabilityByContractItem.get(item.contractItemId)
                        : undefined
                    }
                  />
                ) : null}
                <Td className="text-end">
                  <Ltr>{formatDecimal(item.unitPrice, locale, { minFractionDigits: 2 })}</Ltr>
                </Td>
                <Td className="text-end font-semibold">
                  <Ltr>{formatDecimal(item.amount, locale, { minFractionDigits: 2 })}</Ltr>
                </Td>
                {state.canWrite ? (
                  <Td className="whitespace-nowrap">
                    {state.confirmItemId === item.id ? (
                      <div
                        className="flex flex-wrap items-center gap-2"
                        role="group"
                        aria-label={t('items.confirmDelete')}
                      >
                        <span>{t('items.confirmDelete')}</span>
                        <Button
                          disabled={state.deletingItem}
                          onClick={() => state.deleteItem(item.id)}
                        >
                          {t('common.delete')}
                        </Button>
                        <Button variant="outline" onClick={() => state.askDeleteItem(null)}>
                          {t('common.cancel')}
                        </Button>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        {item.contractItemId === null ? (
                          <span className="self-center text-sm">{t('items.legacyNoEdit')}</span>
                        ) : (
                          <Button
                            variant="outline"
                            aria-label={`${t('common.edit')} ${item.code}`}
                            onClick={() => state.openEditItem(item)}
                          >
                            {t('common.edit')}
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          aria-label={`${t('common.delete')} ${item.code}`}
                          onClick={() => state.askDeleteItem(item.id)}
                        >
                          {t('common.delete')}
                        </Button>
                      </div>
                    )}
                  </Td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {shownItems.length > ITEMS_PAGE_SIZE ? (
        <Pagination
          page={current}
          pageSize={ITEMS_PAGE_SIZE}
          total={shownItems.length}
          onPageChange={setPage}
        />
      ) : null}
    </section>
  );
}

export function WorkOrderDetail({
  projectId,
  workOrderId,
  listPath,
}: {
  projectId: string;
  workOrderId: string;
  listPath: string;
}) {
  const { t, locale } = useI18n();
  const state = useWorkOrderDetail(projectId, workOrderId);

  if (!state.canRead) return <ErrorNotice code="FORBIDDEN" />;
  if (state.loadErrorCode) return <ErrorNotice code={state.loadErrorCode} />;
  const workOrder = state.workOrder;
  if (!workOrder) return <LoadingState />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader className="mb-0 items-end">
        <div className="flex min-w-0 flex-col gap-1">
          <Link
            href={listPath}
            className={`inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-(--color-link) hover:underline ${FOCUS}`}
          >
            <span aria-hidden="true" className="inline-block rtl:-scale-x-100">
              ←
            </span>
            {t('workOrders.backToList')}
          </Link>
          <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xl font-semibold">
            {t('workOrders.detailTitle')}{' '}
            <Ltr className="rounded-lg bg-(--color-brand)/10 px-2.5 py-0.5 text-(--color-link)">
              {workOrder.number}
            </Ltr>
          </h1>
        </div>
        {state.canTakeoff ? (
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/${locale}/projects/${projectId}/work-orders/${workOrderId}/takeoff`}
              className={CHIP}
            >
              <Icon d={ICONS.takeoff} />
              {t('takeoff.open')}
            </Link>
            <Link
              href={`/${locale}/projects/${projectId}/work-orders/${workOrderId}/certificates`}
              className={CHIP}
            >
              <Icon d={ICONS.certificate} />
              {t('certificates.open')}
            </Link>
            <Link
              href={`/${locale}/projects/${projectId}/work-orders/${workOrderId}/contractor-certificates`}
              className={CHIP}
            >
              <Icon d={ICONS.contractors} />
              {t('contractorCertificates.open')}
            </Link>
          </div>
        ) : null}
      </PageHeader>
      {state.editingHeader ? (
        <Card>
          <HeaderFormView
            idPrefix="wo-edit"
            values={state.form.values}
            errors={state.form.errors}
            pending={state.savingHeader}
            submitLabel={t('common.save')}
            errorCode={state.headerErrorCode}
            conflict={state.conflict}
            onChange={state.form.onChange}
            onSubmit={state.saveHeader}
            onCancel={state.cancelEditHeader}
            onReload={() => void state.reload()}
          />
        </Card>
      ) : (
        <HeaderSummary workOrder={workOrder} state={state} />
      )}
      <SitesPanel
        projectId={projectId}
        workOrderId={workOrderId}
        version={workOrder.version}
        canWrite={state.canWrite}
      />
      <ItemsTable workOrder={workOrder} state={state} />
      <AttachmentsPanel
        projectId={projectId}
        workOrderId={workOrderId}
        attachments={workOrder.attachments}
        canWrite={state.canWrite}
      />
    </div>
  );
}
