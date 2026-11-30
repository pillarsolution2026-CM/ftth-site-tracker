'use client';

import type { MessageKey } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Ltr } from '@/shared/ui/ltr';
import { Input } from '@/shared/ui/input';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { MATERIAL_NAME_MAX, MATERIAL_UNIT_MAX } from '@ftth/shared';
import { specEntries } from '../model/materials-model';
import type { MaterialsAdminModel } from '../hooks/use-materials-admin';

/** Add a material to the base list; shows what the rule reads from the name as it is typed. */
export function AddMaterialForm({
  add,
  errorKey,
}: {
  add: MaterialsAdminModel['add'];
  errorKey: MessageKey | null;
}) {
  const { t } = useI18n();
  const reading = add.reading;
  return (
    <Card>
      <form
        noValidate
        aria-labelledby="add-material-title"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          add.submit();
        }}
      >
        <h2 id="add-material-title" className="text-lg font-semibold">
          {t('materials.add.title')}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            id="add-material-name"
            label={t('materials.add.name')}
            maxLength={MATERIAL_NAME_MAX}
            value={add.name}
            onChange={(event) => add.setName(event.target.value)}
          />
          <Input
            id="add-material-unit"
            label={t('materials.add.unit')}
            maxLength={MATERIAL_UNIT_MAX}
            value={add.unit}
            onChange={(event) => add.setUnit(event.target.value)}
          />
        </div>
        <p role="status" className="m-0 text-sm">
          {!add.nameTyped ? null : reading ? (
            <>
              {t('materials.add.reads')} <strong>{t(`materials.kind.${reading.kind}`)}</strong>
              {specEntries(reading.specs).map(([key, value]) => (
                <span key={key}>
                  {' · '}
                  {t(`materials.spec.${key}`)}{' '}
                  <Ltr>{value === '0' ? t('materials.noSplitter') : value}</Ltr>
                </span>
              ))}
            </>
          ) : (
            <>
              <span aria-hidden="true">▲ </span>
              {t('materials.add.notRead')}
            </>
          )}
        </p>
        {add.fieldError ? <Notice kind="error">{t(add.fieldError)}</Notice> : null}
        {errorKey ? <Notice kind="error">{t(errorKey)}</Notice> : null}
        <div>
          <Button type="submit" disabled={add.pending}>
            {add.pending ? t('common.saving') : t('materials.add.button')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
