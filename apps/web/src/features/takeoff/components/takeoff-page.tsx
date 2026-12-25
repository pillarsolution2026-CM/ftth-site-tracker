'use client';

import { useState } from 'react';
import Link from 'next/link';
import { takeoffRowHasWork, type TakeoffRow } from '@ftth/shared';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Checkbox, Select } from '@/shared/ui/form-controls';
import { Ltr } from '@/shared/ui/ltr';
import { PageHeader, Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import { useTakeoff } from '../hooks/use-takeoff';
import {
  isAboveWorkOrder,
  percentText,
  textOrDash,
  WORK_TYPES,
  type TakeoffFilters,
} from '../model/takeoff-model';
import { EmptyList, LoadingState } from '@/shared/ui/list-state';

interface Option {
  id: string;
  name: string;
}

interface TakeoffViewProps {
  workOrderNumber: string | null;
  backPath: string;
  rows: TakeoffRow[] | null;
  filters: TakeoffFilters;
  sites: Option[];
  contractors: Option[];
  errorCode: ClientErrorCode | null;
  onFilterChange: (key: keyof TakeoffFilters, value: string) => void;
}

function Num({ value }: { value: string | null }) {
  return <Ltr>{textOrDash(value)}</Ltr>;
}

function Row({ row }: { row: TakeoffRow }) {
  const { t } = useI18n();
  const above = isAboveWorkOrder(row);
  return (
    <tr
      data-line={row.lineNo}
      data-above-work-order={above ? 'true' : undefined}
      className={above ? 'outline outline-2 -outline-offset-2 outline-(--status-inProgress)' : ''}
    >
      <Td>
        <Ltr>{row.lineNo}</Ltr>
      </Td>
      <Td>
        <Ltr>{row.code}</Ltr>
      </Td>
      <Td>{row.description}</Td>
      <Td className="max-w-48 min-w-16 wrap-break-word">{row.unit}</Td>
      <Td>
        <Num value={row.contractQuantity} />
      </Td>
      <Td>
        <Num value={row.workOrderQuantity} />
      </Td>
      <Td>
        <Num value={row.executed} />
      </Td>
      <Td>
        <Num value={row.accepted} />
      </Td>
      <Td>
        <Num value={row.invoiced} />
      </Td>
      <Td>
        <Num value={row.current} />
      </Td>
      <Td>
        <Num value={row.cumulative} />
      </Td>
      <Td>
        <Num value={row.remaining} />
      </Td>
      <Td>
        <Ltr>{percentText(row.percentDone)}</Ltr>
      </Td>
      <Td>
        {above ? (
          <span className="font-semibold" data-above-value>
            <span aria-hidden="true">▲ </span>
            <span className="sr-only">{t('takeoff.aboveWarning')} </span>
            <Num value={row.aboveWorkOrder} />
          </span>
        ) : (
          <Num value={row.aboveWorkOrder} />
        )}
      </Td>
      <Td>
        <Num value={row.clientCutOpen} />
      </Td>
    </tr>
  );
}

export function TakeoffView({
  workOrderNumber,
  backPath,
  rows,
  filters,
  sites,
  contractors,
  errorCode,
  onFilterChange,
}: TakeoffViewProps) {
  const { t } = useI18n();
  // A work order of 143 lines is mostly zero (user test item 21): the lines with work come first.
  const [withWorkOnly, setWithWorkOnly] = useState(true);
  const shown = rows && withWorkOnly ? rows.filter(takeoffRowHasWork) : rows;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader className="mb-0">
        <div>
          <h1 className="text-xl font-semibold">
            {t('takeoff.title')}
            {workOrderNumber ? (
              <>
                {' '}
                <Ltr>{workOrderNumber}</Ltr>
              </>
            ) : null}
          </h1>
          <p className="m-0 text-sm">{t('takeoff.hint')}</p>
        </div>
        <Link
          href={backPath}
          className="inline-flex min-h-11 items-center text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
        >
          {t('takeoff.back')}
        </Link>
      </PageHeader>
      <div className="flex flex-wrap gap-3">
        <Select
          id="takeoff-work-type"
          label={t('takeoff.filter.workType')}
          value={filters.workType}
          onChange={(event) => onFilterChange('workType', event.target.value)}
        >
          <option value="">{t('takeoff.filter.all')}</option>
          {WORK_TYPES.map((type) => (
            <option key={type} value={type}>
              {t(`items.workTypes.${type}`)}
            </option>
          ))}
        </Select>
        <Select
          id="takeoff-site"
          label={t('takeoff.filter.site')}
          value={filters.siteId}
          onChange={(event) => onFilterChange('siteId', event.target.value)}
        >
          <option value="">{t('takeoff.filter.all')}</option>
          {sites.map((site) => (
            <option key={site.id} value={site.id}>
              {site.name}
            </option>
          ))}
        </Select>
        <Select
          id="takeoff-contractor"
          label={t('takeoff.filter.contractor')}
          value={filters.contractorId}
          onChange={(event) => onFilterChange('contractorId', event.target.value)}
        >
          <option value="">{t('takeoff.filter.all')}</option>
          {contractors.map((contractor) => (
            <option key={contractor.id} value={contractor.id}>
              {contractor.name}
            </option>
          ))}
        </Select>
        <Checkbox
          id="takeoff-with-work"
          className="self-end"
          label={t('takeoff.withWork')}
          checked={withWorkOnly}
          onChange={(event) => setWithWorkOnly(event.target.checked)}
        />
      </div>
      {rows && shown && withWorkOnly && rows.length > 0 ? (
        <p className="m-0 text-sm" data-takeoff-count>
          {t('takeoff.shownWithWork', {
            shown: String(shown.length),
            total: String(rows.length),
          })}
        </p>
      ) : null}
      {errorCode ? <ErrorNotice code={errorCode} /> : null}
      {!errorCode && rows === null ? <LoadingState /> : null}
      {rows && rows.length === 0 ? <EmptyList>{t('takeoff.empty')}</EmptyList> : null}
      {rows && rows.length > 0 && shown?.length === 0 ? (
        <EmptyList>{t('takeoff.noWork')}</EmptyList>
      ) : null}
      {shown && shown.length > 0 ? (
        <Table aria-label={t('takeoff.title')}>
          <thead>
            <tr>
              <Th>{t('takeoff.col.lineNo')}</Th>
              <Th>{t('takeoff.col.code')}</Th>
              <Th>{t('takeoff.col.description')}</Th>
              <Th>{t('takeoff.col.unit')}</Th>
              <Th>{t('takeoff.col.contractQuantity')}</Th>
              <Th>{t('takeoff.col.workOrderQuantity')}</Th>
              <Th>{t('takeoff.col.executed')}</Th>
              <Th>{t('takeoff.col.accepted')}</Th>
              <Th>{t('takeoff.col.previous')}</Th>
              <Th>{t('takeoff.col.current')}</Th>
              <Th>{t('takeoff.col.cumulative')}</Th>
              <Th>{t('takeoff.col.remaining')}</Th>
              <Th>{t('takeoff.col.percentDone')}</Th>
              <Th>{t('takeoff.col.aboveWorkOrder')}</Th>
              <Th>{t('takeoff.col.clientCut')}</Th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <Row key={row.workOrderItemId} row={row} />
            ))}
          </tbody>
        </Table>
      ) : null}
    </div>
  );
}

export function TakeoffPage({
  projectId,
  workOrderId,
  backPath,
}: {
  projectId: string;
  workOrderId: string;
  backPath: string;
}) {
  const state = useTakeoff(projectId, workOrderId);
  return (
    <TakeoffView
      workOrderNumber={state.workOrder?.number ?? null}
      backPath={backPath}
      rows={state.canRead ? state.rows : []}
      filters={state.filters}
      sites={state.sites}
      contractors={state.contractors}
      errorCode={!state.canRead ? 'FORBIDDEN' : state.errorCode}
      onFilterChange={state.setFilter}
    />
  );
}
