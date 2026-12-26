'use client';

import { ltr } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { Ltr } from '@/shared/ui/ltr';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { PanelModel, PanelValue } from '../model/panel-model';
import { StageChecklist } from './stage-checklist';

interface Props {
  model: PanelModel;
  /** The element's name as the other screens write it. */
  name: string;
  /** Names of the elements the checklist steps are on. */
  names: Readonly<Record<string, string>>;
  onClose: () => void;
}

function Value({ row }: { row: PanelValue }) {
  const { t } = useI18n();
  const text = (key: PanelValue['builtKey'], value: string | null): string =>
    key !== undefined
      ? t(key)
      : value === null
        ? '—'
        : ltr(row.metres ? `${value} ${t('builtDrawing.metre')}` : value);
  const label = row.field === 'length' ? t('builtDrawing.panel.asBuilt') : t(row.labelKey);
  // The design's value is told beside the built one only where it differs (a length: always).
  const showPlan = row.plan !== null || row.planKey !== undefined;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-0.5" data-field={row.field}>
      <dt className="font-semibold">{label}</dt>
      <dd className="m-0">{text(row.builtKey, row.built)}</dd>
      {showPlan ? (
        <dd className="m-0 text-(--color-textMuted)" data-testid={`plan-${row.field}`}>
          {t('builtDrawing.panel.planValue', { value: text(row.planKey, row.plan) })}
        </dd>
      ) : null}
    </div>
  );
}

/**
 * The side panel (below the drawing on a phone): the accessible text of what the canvas shows for
 * the selected element: name, built values beside the design's, state badges, the recorded work
 * and what is left.
 */
export function ElementPanel({ model, name, names, onClose }: Props) {
  const { t } = useI18n();
  return (
    <aside
      aria-label={t('builtDrawing.panel.title')}
      className="flex min-w-0 flex-col gap-4 rounded-md border border-(--color-border) p-4"
      data-testid="element-panel"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="m-0 text-lg font-semibold">
          <bdi>{name}</bdi>
        </h2>
        <Button variant="outline" onClick={onClose}>
          {t('builtDrawing.panel.close')}
        </Button>
      </div>
      {model.badges.length > 0 ? (
        <ul
          className="m-0 flex list-none flex-wrap gap-2 p-0"
          aria-label={t('builtDrawing.badge.waiting')}
        >
          {model.badges.map((badge) => (
            <li
              key={badge.key + badge.icon}
              className="rounded-md border border-(--color-border) px-2 py-0.5 text-sm font-semibold"
            >
              <span aria-hidden="true">{badge.icon} </span>
              {t(badge.key)}
            </li>
          ))}
        </ul>
      ) : null}
      {model.values.length > 0 ? (
        <dl className="m-0 flex flex-col gap-1">
          {model.values.map((row) => (
            <Value key={row.field} row={row} />
          ))}
        </dl>
      ) : null}
      <section aria-label={t('builtDrawing.panel.items')} className="flex flex-col gap-1">
        <h3 className="m-0 text-lg font-semibold">{t('builtDrawing.panel.items')}</h3>
        {model.items.length === 0 ? (
          <p className="m-0 text-(--color-textMuted)">{t('builtDrawing.panel.nothing')}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {model.items.map((item) => (
              <li key={item.key} className="flex flex-wrap gap-x-2" data-waiting={item.waiting}>
                <bdi dir="auto">{item.text}</bdi>
                <Ltr>
                  {item.quantity} {item.unit}
                </Ltr>
                {item.waiting ? (
                  <span className="text-(--color-textMuted)">
                    <span aria-hidden="true">⏳ </span>
                    {t('builtDrawing.badge.waiting')}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <StageChecklist
        civil={model.civil}
        installation={model.installation}
        nameOf={(id) => names[id] ?? ''}
        elementId={model.id}
        pathName={model.isPath ? name : null}
      />
    </aside>
  );
}
