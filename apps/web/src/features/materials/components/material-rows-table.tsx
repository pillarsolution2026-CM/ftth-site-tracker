'use client';

import type { MaterialRow } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Ltr } from '@/shared/ui/ltr';
import { Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { specEntries, type ChoiceTarget } from '../model/materials-model';

export const targetOfRow = (row: MaterialRow): ChoiceTarget => ({
  key: row.key,
  name: row.name,
  unit: row.unit,
  state: row.state,
  choiceVersion: row.choiceVersion,
});

interface MaterialRowsTableProps {
  rows: readonly MaterialRow[];
  caption: string;
  showWarning?: boolean;
  disabled?: boolean;
  onEdit: (row: MaterialRow) => void;
  onResetToRule: (row: MaterialRow) => void;
  /** Base list only: take the material out of the list. */
  onRemove?: (row: MaterialRow) => void;
}

/** A materials list: name, unit, kind, specs in words, works main group, source (and warning). */
export function MaterialRowsTable({
  rows,
  caption,
  showWarning = false,
  disabled = false,
  onEdit,
  onResetToRule,
  onRemove,
}: MaterialRowsTableProps) {
  const { t } = useI18n();
  return (
    <Table aria-label={caption}>
      <thead>
        <tr>
          <Th>{t('materials.col.name')}</Th>
          <Th>{t('materials.col.unit')}</Th>
          <Th>{t('materials.col.kind')}</Th>
          <Th>{t('materials.col.specs')}</Th>
          <Th>{t('materials.col.main')}</Th>
          <Th>{t('materials.col.source')}</Th>
          {showWarning ? <Th>{t('materials.col.warning')}</Th> : null}
          <Th>{t('common.actions')}</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const { state } = row;
          const specs = specEntries(state.specs);
          return (
            <tr key={row.key}>
              <Td>
                <bdi className="font-semibold">{row.name}</bdi>
              </Td>
              <Td>{row.unit}</Td>
              <Td>{state.kind ? t(`materials.kind.${state.kind}`) : '—'}</Td>
              <Td>
                {specs.length === 0 ? (
                  '—'
                ) : (
                  <ul className="m-0 list-none p-0">
                    {specs.map(([key, value]) => (
                      <li key={key}>
                        {t(`materials.spec.${key}`)}:{' '}
                        <Ltr>{value === '0' ? t('materials.noSplitter') : value}</Ltr>
                      </li>
                    ))}
                  </ul>
                )}
              </Td>
              <Td>{state.main ?? '—'}</Td>
              <Td>{t(`materials.source.${state.source}`)}</Td>
              {showWarning ? (
                <Td>
                  {row.warning ? (
                    <span>
                      <span aria-hidden="true">▲ </span>
                      {t(`materials.warning.${row.warning}`, { main: state.main ?? '' })}
                    </span>
                  ) : (
                    '—'
                  )}
                </Td>
              ) : null}
              <Td>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    disabled={disabled}
                    aria-label={t('materials.edit', { name: row.name })}
                    onClick={() => onEdit(row)}
                  >
                    {t('materials.editButton')}
                  </Button>
                  {state.source === 'manual' ? (
                    <Button
                      variant="outline"
                      disabled={disabled}
                      aria-label={t('materials.resetFor', { name: row.name })}
                      onClick={() => onResetToRule(row)}
                    >
                      {t('materials.reset')}
                    </Button>
                  ) : null}
                  {onRemove ? (
                    <Button
                      variant="outline"
                      disabled={disabled}
                      aria-label={t('materials.remove', { name: row.name })}
                      onClick={() => onRemove(row)}
                    >
                      {t('common.delete')}
                    </Button>
                  ) : null}
                </div>
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
