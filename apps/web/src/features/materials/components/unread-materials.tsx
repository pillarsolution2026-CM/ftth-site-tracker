'use client';

import type { MaterialsAdminResponse } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { ChoiceTarget } from '../model/materials-model';

interface UnreadMaterialsProps {
  unread: MaterialsAdminResponse['unread'];
  disabled: boolean;
  onSet: (target: ChoiceTarget) => void;
}

/** Warning: names the system could not read, with how many contracts hold them. */
export function UnreadMaterials({ unread, disabled, onSet }: UnreadMaterialsProps) {
  const { t } = useI18n();
  if (unread.length === 0) return null;
  return (
    <Notice kind="warning">
      <h2 className="text-base font-semibold">{t('materials.unread.title')}</h2>
      <p className="my-1">{t('materials.unread.body')}</p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {unread.map((entry) => (
          <li key={entry.key} className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <bdi className="font-semibold">{entry.name}</bdi>
            <span>{entry.unit}</span>
            <span>
              {entry.contractCount === 0 ? (
                t('materials.unread.baseOnly')
              ) : (
                <Ltr>{t('materials.unread.contracts', { count: entry.contractCount })}</Ltr>
              )}
            </span>
            <Button
              variant="outline"
              disabled={disabled}
              aria-label={t('materials.edit', { name: entry.name })}
              onClick={() =>
                onSet({
                  key: entry.key,
                  name: entry.name,
                  unit: entry.unit,
                  state: null,
                  choiceVersion: entry.choiceVersion,
                })
              }
            >
              {t('materials.unread.set')}
            </Button>
          </li>
        ))}
      </ul>
    </Notice>
  );
}
