'use client';

import { MATERIALS_SHEET_MAX_BYTES, type MaterialRow } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatBytes, formatDateTime } from '@/shared/lib/format';
import { useContractMaterials, type ContractMaterialsModel } from '../hooks/use-contract-materials';
import { ChoiceEditor } from './choice-editor';
import { ConfirmBox } from './confirm-box';
import { MaterialRowsTable, targetOfRow } from './material-rows-table';
import { SheetProblems } from './sheet-problems';
import { LoadingState } from '@/shared/ui/list-state';

function WarningsList({
  rows,
  count,
  disabled,
  onSet,
}: {
  rows: readonly MaterialRow[];
  count: number;
  disabled: boolean;
  onSet: (row: MaterialRow) => void;
}) {
  const { t } = useI18n();
  if (count === 0) {
    return (
      <Notice kind="success" live={false}>
        {t('materials.sheet.noWarnings')}
      </Notice>
    );
  }
  return (
    <Notice kind="warning" live={false}>
      <h3 className="text-base font-semibold">
        {t('materials.sheet.warningsTitle')} <Ltr>{count}</Ltr>
      </h3>
      <p className="my-1">{t('materials.sheet.warningsNote')}</p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {rows
          .filter((row) => row.warning !== null)
          .map((row) => (
            <li key={row.key} className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <bdi className="font-semibold">{row.name}</bdi>
              <span>
                {row.warning === 'unread'
                  ? t('materials.warning.unread')
                  : t('materials.warning.no_works_group', { main: row.state.main ?? '' })}
              </span>
              <Button
                variant="outline"
                disabled={disabled}
                aria-label={t('materials.edit', { name: row.name })}
                onClick={() => onSet(row)}
              >
                {row.warning === 'unread'
                  ? t('materials.unread.set')
                  : t('materials.sheet.changeMain')}
              </Button>
            </li>
          ))}
      </ul>
    </Notice>
  );
}

export function ContractMaterialsCardView({ model }: { model: ContractMaterialsModel }) {
  const { t, locale } = useI18n();
  const { sheet, choice } = model;
  const busy = choice.pending || model.removePending;
  return (
    <Card className="mt-8">
      <section aria-labelledby="contract-materials-title" className="flex flex-col gap-3">
        <h2 id="contract-materials-title" className="text-lg font-semibold">
          {t('materials.sheet.title')}
        </h2>
        <p className="m-0 text-sm text-(--color-textMuted)">{t('materials.sheet.note')}</p>
        {model.errorCode ? <ErrorNotice code={model.errorCode} /> : null}
        {model.problems ? <SheetProblems problems={model.problems} /> : null}
        {model.fileProblem ? (
          <Notice kind="error">
            {model.fileProblem === 'type'
              ? t('materials.sheet.onlyXlsx')
              : t('materials.sheet.tooBig', { max: formatBytes(MATERIALS_SHEET_MAX_BYTES) })}
          </Notice>
        ) : null}
        {choice.pageErrorKey ? <Notice kind="error">{t(choice.pageErrorKey)}</Notice> : null}
        {choice.saved ? <Notice kind="success">{t('materials.saved')}</Notice> : null}
        {model.loading ? <LoadingState /> : null}
        {!model.loading ? (
          sheet ? (
            <>
              <p className="m-0 font-semibold">{t('materials.sheet.inForceSheet')}</p>
              <dl className="m-0 grid gap-3 sm:grid-cols-3">
                <div>
                  <dt className="text-sm text-(--color-textMuted)">{t('materials.sheet.file')}</dt>
                  <dd className="m-0 font-semibold">
                    <Ltr className="break-all">{sheet.fileName}</Ltr>
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-(--color-textMuted)">
                    {t('materials.sheet.uploadedAt')}
                  </dt>
                  <dd className="m-0 font-semibold">
                    <Ltr>{formatDateTime(sheet.uploadedAt, locale)}</Ltr>
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-(--color-textMuted)">
                    {t('materials.sheet.uploadedBy')}
                  </dt>
                  <dd className="m-0 font-semibold">{sheet.uploadedByName}</dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="m-0 font-semibold">{t('materials.sheet.inForceBase')}</p>
          )
        ) : null}
        <div className="flex flex-col gap-2">
          <label htmlFor="materials-sheet-file" className="text-sm font-medium">
            {sheet ? t('materials.sheet.replace') : t('materials.sheet.upload')}
          </label>
          <input
            id="materials-sheet-file"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={model.uploading}
            onChange={model.onFileChange}
            className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
          />
          <p className="m-0 text-sm text-(--color-textMuted)">{t('materials.sheet.format')}</p>
          {model.progress !== null ? (
            <progress
              value={model.progress}
              max={1}
              aria-label={t('materials.sheet.uploading')}
              className="w-full max-w-md"
            />
          ) : null}
          {sheet && !model.confirmingRemove ? (
            <div>
              <Button variant="outline" disabled={busy} onClick={model.askRemove}>
                {t('materials.sheet.remove')}
              </Button>
            </div>
          ) : null}
        </div>
        {model.confirmingRemove ? (
          <ConfirmBox
            idPrefix="remove-sheet"
            title={t('materials.sheet.removeTitle')}
            explain={t('materials.sheet.removeExplain')}
            confirmLabel={t('materials.sheet.removeConfirm')}
            pending={model.removePending}
            errorKey={null}
            onConfirm={model.confirmRemove}
            onCancel={model.cancelRemove}
          />
        ) : null}
        {!model.loading ? (
          <>
            <WarningsList
              rows={model.rows}
              count={model.warningCount}
              disabled={busy}
              onSet={(row) => choice.start(targetOfRow(row))}
            />
            {choice.target ? (
              <ChoiceEditor
                key={choice.target.key}
                target={choice.target}
                knownMains={model.knownMains}
                pending={choice.pending}
                errorKey={choice.editorErrorKey}
                onSave={choice.save}
                onCancel={choice.cancel}
              />
            ) : null}
            {model.rows.length === 0 ? (
              <p className="m-0">{t('materials.sheet.empty')}</p>
            ) : (
              <MaterialRowsTable
                rows={model.rows}
                caption={t('materials.sheet.rowsTitle')}
                showWarning
                disabled={busy}
                onEdit={(row) => choice.start(targetOfRow(row))}
                onResetToRule={(row) => choice.resetToRule(targetOfRow(row))}
              />
            )}
          </>
        ) : null}
      </section>
    </Card>
  );
}

/** Admin contract page: which materials list is in force, the contract's own sheet, warnings. */
export function ContractMaterialsCard({ contractId }: { contractId: string }) {
  return <ContractMaterialsCardView model={useContractMaterials(contractId)} />;
}
