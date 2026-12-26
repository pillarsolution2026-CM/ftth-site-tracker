'use client';

import { Select } from '@/shared/ui/form-controls';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { DrawingItem, SiteOption } from '../model/url-state';

interface Props {
  sites: readonly SiteOption[];
  siteKey: string | null;
  drawings: readonly DrawingItem[];
  drawingId: string | null;
  onSite: (key: string) => void;
  onDrawing: (id: string) => void;
}

/** Site, then its drawing: General, or Secondary with its number, and the revision. */
export function DrawingPickers({ sites, siteKey, drawings, drawingId, onSite, onDrawing }: Props) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Select
        id="built-site"
        label={t('builtDrawing.picker.site')}
        value={siteKey ?? ''}
        onChange={(event) => onSite(event.target.value)}
      >
        {sites.map((site) => (
          <option key={site.key} value={site.key}>
            {site.name ?? t('builtDrawing.picker.noSite')}
          </option>
        ))}
      </Select>
      <Select
        id="built-drawing"
        label={t('builtDrawing.picker.drawing')}
        value={drawingId ?? ''}
        onChange={(event) => onDrawing(event.target.value)}
      >
        {drawings.map((item) => (
          <option key={item.drawingId} value={item.drawingId}>
            {t(`drawingKind.badge.${item.kind}`)}
            {item.kind === 'secondary' ? ` ${item.ordinal}` : ''}
            {' · '}
            {t('builtDrawing.picker.revision', { revNo: item.revNo })}
          </option>
        ))}
      </Select>
    </div>
  );
}
