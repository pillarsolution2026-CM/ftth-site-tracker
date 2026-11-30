'use client';

import { useI18n } from '@/shared/i18n/locale-provider';
import { useMaterialsAdminQuery } from '../api/queries';

/** Small warning badge (icon + count + text, never colour alone) with the unread materials. */
export function MaterialsNavBadge() {
  const { t } = useI18n();
  const count = useMaterialsAdminQuery().data?.unread.length ?? 0;
  if (count === 0) return null;
  const text = t('materials.navWarning', { count });
  return (
    <span className="ms-2 rounded-full border border-(--status-inProgress) px-2 text-xs font-semibold">
      <span aria-hidden="true">▲ {count}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}
