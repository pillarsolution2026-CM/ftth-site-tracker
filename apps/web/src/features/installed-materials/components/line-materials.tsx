'use client';

import { drumLength, type InstalledMaterial } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatDateTime } from '@/shared/lib/format';
import { tubeColourText } from '../model/tube-colour';

/** Drum, bundle number, tube colour and address of the material, when it has them. */
function Details({ material }: { material: InstalledMaterial }) {
  const { t } = useI18n();
  const { drumStart, drumEnd, bundleNo, tubeColour, address } = material.details;
  const rows: React.ReactNode[] = [];
  if (drumStart !== null && drumEnd !== null) {
    rows.push(
      <li key="drum" data-detail="drum">
        {t('installedMaterials.view.drum', {
          start: drumStart,
          end: drumEnd,
          length: drumLength(drumStart, drumEnd),
        })}
      </li>,
    );
  }
  if (bundleNo !== null) {
    rows.push(
      <li key="bundleNo" data-detail="bundleNo">
        {t('installedMaterials.view.bundleNo', { value: bundleNo })}
      </li>,
    );
  }
  if (tubeColour !== null) {
    rows.push(
      <li key="tubeColour" data-detail="tubeColour">
        {t('installedMaterials.view.tubeColour', { value: tubeColourText(t, tubeColour) })}
      </li>,
    );
  }
  if (address !== null) {
    rows.push(
      <li key="address" data-detail="address">
        {t('installedMaterials.view.address', { value: address })}
      </li>,
    );
  }
  return rows.length === 0 ? null : (
    <ul className="m-0 flex list-none flex-col p-0 text-sm" dir="auto">
      {rows}
    </ul>
  );
}

/** Every saved version of the material (append-only); shown only when there is more than one. */
function History({ material }: { material: InstalledMaterial }) {
  const { t, locale } = useI18n();
  if (material.versions.length <= 1) return null;
  return (
    <details className="text-sm" data-material-history>
      <summary className="cursor-pointer">
        {t('installedMaterials.history.title', { count: material.versions.length })}
      </summary>
      <ul className="m-0 flex list-none flex-col gap-1 p-0 pt-1">
        {material.versions.map((entry) => (
          <li key={entry.versionNo} data-version={entry.versionNo}>
            <span className="font-semibold">
              {t('installedMaterials.history.version', { n: entry.versionNo })}
            </span>
            {' · '}
            {entry.removed ? (
              t('installedMaterials.history.removed')
            ) : (
              <>
                <Ltr>{entry.quantity}</Ltr> {material.unit}
              </>
            )}
            {' · '}
            {t('installedMaterials.history.savedBy', { name: entry.savedByName })}
            {' · '}
            <Ltr>{formatDateTime(entry.savedAt, locale)}</Ltr>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * The materials of one works line, read-only (ADR-066: a material follows its line, it has no
 * status of its own); a warning when materials are offered under the line and none is recorded.
 */
export function LineMaterials({
  materials,
  missing,
}: {
  materials: readonly InstalledMaterial[];
  missing: boolean;
}) {
  const { t } = useI18n();
  if (materials.length === 0 && !missing) return null;
  return (
    <section
      className="flex flex-col gap-1"
      aria-label={t('installedMaterials.title')}
      data-line-materials
    >
      {missing ? (
        <Notice kind="warning" live={false}>
          <span data-materials-missing>{t('installedMaterials.missing')}</span>
        </Notice>
      ) : null}
      {materials.length > 0 ? (
        <>
          <p className="m-0 text-sm font-medium">{t('installedMaterials.title')}</p>
          <ul className="m-0 list-none p-0">
            {materials.map((material) => (
              <li
                key={material.id}
                className="flex flex-col gap-1 border-t border-(--color-border) py-2 first:border-t-0"
                data-material={material.id}
              >
                <span className="font-semibold">{material.name}</span>
                <span className="text-sm">
                  <Ltr>{material.quantity}</Ltr> {material.unit}
                </span>
                <Details material={material} />
                <History material={material} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
