import type { MessageKey } from '@ftth/i18n';
import type { CadFileStatus } from '@ftth/shared';
import type { Tone } from '@/shared/ui/status-pill';

export const CAD_POLL_MS = 3000;

/** Waiting for or inside the worker: keep polling. */
export function isInFlight(status: CadFileStatus): boolean {
  return status === 'uploaded' || status === 'queued' || status === 'processing';
}

/** Status is always shown as icon + text; the colour class is only a reinforcement. */
export const STATUS_PRESENTATION: Record<
  CadFileStatus,
  { icon: string; labelKey: MessageKey; tone: Tone }
> = {
  uploaded: {
    icon: '↑',
    labelKey: 'cad.status.uploaded',
    tone: 'neutral',
  },
  queued: { icon: '…', labelKey: 'cad.status.queued', tone: 'neutral' },
  processing: {
    icon: '⟳',
    labelKey: 'cad.status.processing',
    tone: 'progress',
  },
  processed: {
    icon: '✓',
    labelKey: 'cad.status.processed',
    tone: 'success',
  },
  failed: { icon: '✕', labelKey: 'cad.status.failed', tone: 'danger' },
};

const CAD_EXTENSIONS = ['.dwg', '.dxf'];

export function isCadFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return CAD_EXTENSIONS.some((extension) => lower.endsWith(extension));
}
