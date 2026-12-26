'use client';

import { useState } from 'react';
import type { StageStep } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { CabinetRow, CabinetStageRow } from '../model/cabinets-model';

interface Props {
  rows: readonly CabinetRow[];
  /** Names of the elements that hold a cabinet, by id. */
  names: Readonly<Record<string, string>>;
  selectedId: string | null;
  /** A click selects that element on the drawing. */
  onSelect: (elementId: string) => void;
}

function StageLine({
  title,
  row,
  names,
  onSelect,
  open,
}: {
  title: string;
  row: CabinetStageRow;
  names: Readonly<Record<string, string>>;
  onSelect: (elementId: string) => void;
  open: boolean;
}) {
  const { t } = useI18n();
  return (
    <div data-state={row.state}>
      <span className="font-semibold">{title}: </span>
      <span>
        <span aria-hidden="true">{row.icon} </span>
        {t(row.key, { count: row.count })}
      </span>
      {open && row.holding.length > 0 ? (
        <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
          {row.holding.map((hold) => (
            <li key={`${hold.elementId}:${hold.step}`}>
              <button
                type="button"
                onClick={() => onSelect(hold.elementId)}
                className="min-h-11 text-start text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
              >
                <bdi>{names[hold.elementId] ?? ''}</bdi>
                {' — '}
                {hold.step === null ? t('builtDrawing.cabinets.reviewLeft') : t(stepKey(hold.step))}
                {hold.left !== null ? (
                  <>
                    {' · '}
                    <Ltr>{hold.left}</Ltr>
                  </>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const stepKey = (step: StageStep) => `builtDrawing.check.step.${step}` as const;

/**
 * The cabinets of a Secondary with their civil and installation state; opened, what holds each one.
 * A click on a cabinet or on a thing that holds it selects that element on the drawing.
 */
export function CabinetsList({ rows, names, selectedId, onSelect }: Props) {
  const { t } = useI18n();
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) =>
    setOpened((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return (
    <section aria-label={t('builtDrawing.cabinets.title')} className="flex flex-col gap-2">
      <h3 className="m-0 text-lg font-semibold">{t('builtDrawing.cabinets.title')}</h3>
      {rows.length === 0 ? (
        <p className="m-0 text-(--color-textMuted)">{t('builtDrawing.cabinets.none')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {rows.map((row) => {
            const open = opened.has(row.key);
            const holds = row.civil.holding.length + row.installation.holding.length > 0;
            return (
              <li
                key={row.key}
                data-cabinet={row.key}
                className="flex flex-col gap-1 rounded-md border border-(--color-border) p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {row.elementId !== null ? (
                    <button
                      type="button"
                      onClick={() => onSelect(row.elementId as string)}
                      aria-pressed={selectedId === row.elementId}
                      className="min-h-11 font-semibold text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
                    >
                      <Ltr>{row.name}</Ltr>
                    </button>
                  ) : (
                    <Ltr className="font-semibold">{row.name}</Ltr>
                  )}
                  {holds ? (
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => toggle(row.key)}
                      className="min-h-11 rounded-md border border-(--color-border) px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
                    >
                      {t('builtDrawing.cabinets.show')}
                    </button>
                  ) : null}
                </div>
                <StageLine
                  title={t('builtDrawing.check.civil')}
                  row={row.civil}
                  names={names}
                  onSelect={onSelect}
                  open={open}
                />
                <StageLine
                  title={t('builtDrawing.check.installation')}
                  row={row.installation}
                  names={names}
                  onSelect={onSelect}
                  open={open}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
