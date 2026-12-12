'use client';

import { useEffect, useRef, useState } from 'react';
import { METRES_PER_UNIT, type DrawingUnit, type DrawingView } from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { useI18n } from '@/shared/i18n/locale-provider';
import { distanceLabel, type OutlierGroup } from '../model/outliers';
import { DrawingPicker, type PickerFocus } from './drawing-picker';

/** Half the zoomed area around a problem place, metres. */
const FOCUS_RADIUS_M = 40;
const NO_SNAPS: never[] = [];

/**
 * «قبل الحفظ»: things in the file that would break the revision build, each explained, shown on
 * the drawing (zoomed, ringed, an arrow toward the far point), and two answers: fix it in CAD
 * (nothing is saved) or let the program handle it and save.
 */
export function OutliersWarning({
  groups,
  unit,
  view,
  busy,
  onFix,
  onIgnore,
}: {
  groups: readonly OutlierGroup[];
  unit: DrawingUnit;
  view: DrawingView | null;
  busy: boolean;
  onFix: () => void;
  onIgnore: () => void;
}) {
  const { t } = useI18n();
  const title = useRef<HTMLHeadingElement | null>(null);
  const [shown, setShown] = useState<{ group: string; index: number } | null>(null);
  useEffect(() => {
    title.current?.focus();
    title.current?.scrollIntoView?.({ block: 'start' });
  }, []);

  const radius = FOCUS_RADIUS_M / Number(METRES_PER_UNIT[unit]);
  const group = groups.find((g) => g.key === shown?.group) ?? null;
  const item = group && shown ? group.items[shown.index % group.items.length] : null;
  const focus: PickerFocus | null = item
    ? { x: item.x, y: item.y, farX: item.farX, farY: item.farY, radius }
    : null;

  return (
    <section
      role="alertdialog"
      aria-modal="false"
      aria-labelledby="outliers-title"
      className="mb-6 flex flex-col gap-4 rounded-md border-2 border-(--color-brand) p-4"
    >
      <h2 id="outliers-title" ref={title} tabIndex={-1} className="text-lg font-semibold">
        {t('mapping.outliers.title')}
      </h2>
      <p>{t('mapping.outliers.intro')}</p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {groups.map((g) => {
          const distance = distanceLabel(g.maxMetres);
          return (
            <li key={g.key} className="flex flex-col gap-1">
              <p className="m-0">
                ▲{' '}
                {t(`mapping.outliers.${g.kind}`, {
                  count: ltr(String(g.items.length)),
                  name: g.name,
                  layer: g.layer,
                  distance: t(`mapping.outliers.${distance.unit}`, { value: ltr(distance.value) }),
                })}
              </p>
              <p className="m-0 text-sm">{t(`mapping.outliers.${g.kind}Ignore`)}</p>
              {view ? (
                <div>
                  <Button
                    variant="outline"
                    onClick={() =>
                      setShown((current) =>
                        current?.group === g.key
                          ? { group: g.key, index: current.index + 1 }
                          : { group: g.key, index: 0 },
                      )
                    }
                  >
                    {shown?.group === g.key && g.items.length > 1
                      ? t('mapping.outliers.next', {
                          index: ltr(String((shown.index % g.items.length) + 1)),
                          count: ltr(String(g.items.length)),
                        })
                      : t('mapping.outliers.show')}
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {view && focus ? (
        <DrawingPicker
          view={view}
          snaps={NO_SNAPS}
          picked={null}
          onPick={() => undefined}
          focus={focus}
          hint={t('mapping.outliers.drawingHint')}
        />
      ) : !view ? (
        <p className="text-sm">{t('mapping.outliers.noView')}</p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" onClick={onFix} disabled={busy}>
          {t('mapping.outliers.fix')}
        </Button>
        <Button onClick={onIgnore} disabled={busy}>
          {busy ? t('mapping.saving') : t('mapping.outliers.ignore')}
        </Button>
      </div>
      <p className="m-0 text-sm">{t('mapping.outliers.fixHint')}</p>
    </section>
  );
}
