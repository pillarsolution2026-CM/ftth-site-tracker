'use client';

import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useMaterialsAdmin, type MaterialsAdminModel } from '../hooks/use-materials-admin';
import { AddMaterialForm } from './add-material-form';
import { ChoiceEditor } from './choice-editor';
import { ConfirmBox } from './confirm-box';
import { MaterialRowsTable, targetOfRow } from './material-rows-table';
import { UnreadMaterials } from './unread-materials';
import { EmptyList, LoadingState } from '@/shared/ui/list-state';

/** Presentational: warnings first, then the base list with its editor, add form and removal. */
export function MaterialsView({ model }: { model: MaterialsAdminModel }) {
  const { t } = useI18n();
  const { choice } = model;
  if (model.loadErrorKey) {
    return (
      <Notice kind="error">
        {t(model.loadErrorKey)}
        <Button variant="outline" className="ms-3" onClick={model.reload}>
          {t('materials.reload')}
        </Button>
      </Notice>
    );
  }
  if (model.loading) return <LoadingState />;
  const busy = choice.pending || model.removing !== null;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('materials.title')}</h1>
      <p className="m-0 text-sm">{t('materials.intro')}</p>
      {choice.pageErrorKey ? <Notice kind="error">{t(choice.pageErrorKey)}</Notice> : null}
      {choice.saved ? <Notice kind="success">{t('materials.saved')}</Notice> : null}
      <UnreadMaterials unread={model.unread} disabled={busy} onSet={choice.start} />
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
      {model.removing ? (
        <ConfirmBox
          idPrefix="remove-material"
          title={t('materials.removeTitle', { name: model.removing.name })}
          explain={t('materials.removeExplain')}
          confirmLabel={t('materials.removeConfirm')}
          pending={model.removePending}
          errorKey={model.baseErrorKey}
          onConfirm={model.confirmRemove}
          onCancel={model.cancelRemove}
        />
      ) : null}
      <section aria-labelledby="base-list-title" className="flex flex-col gap-2">
        <h2 id="base-list-title" className="text-lg font-semibold">
          {t('materials.base.title')}
        </h2>
        {model.base.length === 0 ? (
          <EmptyList>{t('materials.base.empty')}</EmptyList>
        ) : (
          <MaterialRowsTable
            rows={model.base}
            caption={t('materials.base.title')}
            disabled={busy}
            onEdit={(row) => choice.start(targetOfRow(row))}
            onResetToRule={(row) => choice.resetToRule(targetOfRow(row))}
            onRemove={model.askRemove}
          />
        )}
      </section>
      <AddMaterialForm add={model.add} errorKey={model.removing ? null : model.baseErrorKey} />
    </div>
  );
}

export function MaterialsAdmin() {
  return <MaterialsView model={useMaterialsAdmin()} />;
}
