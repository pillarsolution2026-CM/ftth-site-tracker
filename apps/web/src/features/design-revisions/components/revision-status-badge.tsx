'use client';

import type { DesignRevisionStatus } from '@ftth/shared';
import { StatusPill } from '@/shared/ui/status-pill';
import { useI18n } from '@/shared/i18n/locale-provider';
import { REVISION_STATUS_PRESENTATION } from '../model/revision-status';

/** Icon + text on a tinted pill (colour only reinforces), so status never depends on colour. */
export function RevisionStatusBadge({ status }: { status: DesignRevisionStatus }) {
  const { t } = useI18n();
  const presentation = REVISION_STATUS_PRESENTATION[status];
  return (
    <StatusPill
      data-status={status}
      tone={presentation.tone}
      icon={presentation.icon}
      spin={status === 'building'}
    >
      {t(presentation.labelKey)}
    </StatusPill>
  );
}
