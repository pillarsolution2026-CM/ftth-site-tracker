'use client';

import type { OfflineDrawing } from '@ftth/shared';
import { Select } from '@/shared/ui/form-controls';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { SiteGroup } from '../model/drawing-picker';

interface Props {
  sites: readonly SiteGroup[];
  drawing: OfflineDrawing | null;
  switching: boolean;
  onSite: (siteId: string | null) => void;
  onDrawing: (drawingId: string) => void;
}

const NO_SITE = '__none__';

/** Site first (by name, «بدون موقع» last), then its drawings: General first, then Secondary n. */
export function DrawingSection({ sites, drawing, switching, onSite, onDrawing }: Props) {
  const { t } = useI18n();
  const siteId = drawing ? (drawing.siteId ?? NO_SITE) : '';
  const group = sites.find((candidate) => (candidate.siteId ?? NO_SITE) === siteId);
  const label = (d: OfflineDrawing) =>
    d.kind === 'general' ? t('mobileSites.general') : t('mobileSites.secondary', { n: d.ordinal });
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Select
        id="record-site"
        label={t('mobileSites.chooseSite')}
        value={siteId}
        onChange={(event) => onSite(event.target.value === NO_SITE ? null : event.target.value)}
      >
        {siteId === '' ? <option value="" /> : null}
        {sites.map((site) => (
          <option key={site.siteId ?? NO_SITE} value={site.siteId ?? NO_SITE}>
            {site.name ?? t('mobileSites.noSite')}
          </option>
        ))}
      </Select>
      <Select
        id="record-drawing"
        label={t('mobileSites.chooseDrawing')}
        value={drawing?.drawingId ?? ''}
        onChange={(event) => onDrawing(event.target.value)}
      >
        {drawing === null ? <option value="" /> : null}
        {(group?.drawings ?? []).map((candidate) => (
          <option key={candidate.drawingId} value={candidate.drawingId}>
            {label(candidate)} ·{' '}
            {t('recording.drawing.revision', { revNo: candidate.revision.revNo })}
          </option>
        ))}
      </Select>
      {switching ? (
        <p role="status" className="m-0 text-sm sm:col-span-2">
          {t('recording.drawing.switching')}
        </p>
      ) : null}
    </div>
  );
}
