import type { MessageKey } from '@ftth/i18n';
import type { DesignRevisionStatus } from '@ftth/shared';
import type { FlowStepState } from '@/shared/ui/flow-steps';
import type { Tone } from '@/shared/ui/status-pill';

export const REVISION_POLL_MS = 3000;

/** The worker is (or will be) building: keep polling. */
export function isBuilding(status: DesignRevisionStatus): boolean {
  return status === 'queued' || status === 'building';
}

/** Counts, text links and the diff exist once the build has finished. */
export function isBuilt(status: DesignRevisionStatus): boolean {
  return status === 'draft' || status === 'published';
}

/** Status is always icon + text; the border colour only reinforces it. */
export const REVISION_STATUS_PRESENTATION: Record<
  DesignRevisionStatus,
  { icon: string; labelKey: MessageKey; tone: Tone }
> = {
  queued: {
    icon: '…',
    labelKey: 'design.status.queued',
    tone: 'neutral',
  },
  building: {
    icon: '⟳',
    labelKey: 'design.status.building',
    tone: 'progress',
  },
  draft: { icon: '✎', labelKey: 'design.status.draft', tone: 'info' },
  failed: { icon: '✕', labelKey: 'design.status.failed', tone: 'danger' },
  published: {
    icon: '✓',
    labelKey: 'design.status.published',
    tone: 'success',
  },
  discarded: {
    icon: '⊘',
    labelKey: 'design.status.discarded',
    tone: 'neutral',
  },
};

/** The five steps (رفع → ربط → بناء → مراجعة → نشر) of a revision; null for a discarded one. */
export function revisionFlowStates(
  status: DesignRevisionStatus,
): ['done', 'done', FlowStepState, FlowStepState, FlowStepState] | null {
  switch (status) {
    case 'queued':
    case 'building':
      return ['done', 'done', 'running', 'todo', 'todo'];
    case 'failed':
      return ['done', 'done', 'failed', 'todo', 'todo'];
    case 'draft':
      return ['done', 'done', 'done', 'current', 'todo'];
    case 'published':
      return ['done', 'done', 'done', 'done', 'done'];
    case 'discarded':
      return null;
  }
}
