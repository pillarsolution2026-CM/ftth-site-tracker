'use client';

import type { CadFileStatus } from '@ftth/shared';
import { StatusPill } from '@/shared/ui/status-pill';
import { useI18n } from '@/shared/i18n/locale-provider';
import { STATUS_PRESENTATION } from '../model/cad-status';

/** Icon + text on a tinted pill (colour only reinforces), so status never depends on colour. */
export function CadStatusBadge({ status }: { status: CadFileStatus }) {
  const { t } = useI18n();
  const presentation = STATUS_PRESENTATION[status];
  return (
    <StatusPill
      data-status={status}
      tone={presentation.tone}
      icon={presentation.icon}
      spin={status === 'processing'}
    >
      {t(presentation.labelKey)}
    </StatusPill>
  );
}
