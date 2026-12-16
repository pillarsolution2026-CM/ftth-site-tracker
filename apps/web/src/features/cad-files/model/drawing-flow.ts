import type { CadFileStatus, SiteDrawing } from '@ftth/shared';
import type { FlowStepState } from '@/shared/ui/flow-steps';

export const FLOW_STEPS = ['upload', 'mapping', 'build', 'review', 'publish'] as const;
export type FlowStepKey = (typeof FLOW_STEPS)[number];

/** The one thing to do next for a drawing, shown as its main button. */
export type NextAction =
  | { kind: 'upload' }
  | { kind: 'wait' }
  | { kind: 'fixFile'; fileId: string }
  | { kind: 'mapping'; fileId: string }
  | { kind: 'review'; revisionId: string }
  | { kind: 'done'; revisionId: string };

export interface DrawingFlow {
  steps: { key: FlowStepKey; state: FlowStepState }[];
  next: NextAction;
}

type File = { status: CadFileStatus; createdAt: string } | null;

function flow(states: FlowStepState[], next: NextAction): DrawingFlow {
  return {
    steps: FLOW_STEPS.map((key, index) => ({ key, state: states[index] ?? 'todo' })),
    next,
  };
}

/**
 * Where a drawing stands in «رفع → ربط → بناء مراجعة → مراجعة المشاكل → نشر» and what to do now.
 * A file uploaded after the last publication is a new version that still needs mapping and a build.
 */
export function drawingFlow(drawing: SiteDrawing, file: File): DrawingFlow {
  const fileId = drawing.currentFileId;
  if (!fileId) return flow(['current'], { kind: 'upload' });
  const status = file?.status ?? 'processed';
  if (status === 'failed') return flow(['failed'], { kind: 'fixFile', fileId });
  if (status !== 'processed') return flow(['running'], { kind: 'wait' });

  const open = drawing.openRevision;
  if (open?.status === 'draft') {
    return flow(['done', 'done', 'done', 'current'], { kind: 'review', revisionId: open.id });
  }
  if (open) return flow(['done', 'done', 'running'], { kind: 'wait' });

  const published = drawing.latestPublished;
  const newerFile =
    published !== null &&
    file !== null &&
    Date.parse(file.createdAt) > Date.parse(published.publishedAt);
  if (published && !newerFile) {
    return flow(['done', 'done', 'done', 'done', 'done'], {
      kind: 'done',
      revisionId: published.id,
    });
  }
  return flow(['done', 'current'], { kind: 'mapping', fileId });
}
