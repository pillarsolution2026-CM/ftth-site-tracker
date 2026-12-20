import type { Readable } from 'node:stream';
import type { SyncDrawingBackground } from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { ObjectStorage } from '../../../common/object-storage.port.js';
import type { DrawingBackgroundSource, ExecutionReadQueries, ExecutionScope } from './ports.js';

/**
 * The drawing under the features of «خريطة الموقع» (owner 2026-12-20): the server's view of the
 * file of the drawing's latest published revision. Same reach as the bundle (ADR-054): a drawing
 * outside the caller's sites answers 404 exactly like an unknown id, so ids cannot be probed.
 */
export class GetDrawingBackgroundUseCase {
  constructor(
    private readonly queries: ExecutionReadQueries,
    private readonly storage: ObjectStorage,
  ) {}

  private async source(input: {
    projectId: string;
    drawingId: string;
    scope: ExecutionScope;
  }): Promise<{ revisionId: string; source: DrawingBackgroundSource }> {
    const drawings = await this.queries.publishedDrawings(input.projectId, input.scope);
    const drawing = drawings.find((d) => d.drawingId === input.drawingId);
    if (!drawing) throw new AppError('NOT_FOUND', 'No published revision for this drawing');
    const source = await this.queries.drawingBackground(input.projectId, drawing.revision.id);
    if (!source) throw new AppError('NOT_FOUND', 'No published revision for this drawing');
    return { revisionId: drawing.revision.id, source };
  }

  async meta(input: {
    projectId: string;
    drawingId: string;
    scope: ExecutionScope;
  }): Promise<SyncDrawingBackground> {
    const { revisionId, source } = await this.source(input);
    const ready = source.viewStatus === 'ready' && source.viewStorageKey !== null;
    return {
      drawingId: input.drawingId,
      revisionId,
      cadFileId: source.cadFileId,
      // A row marked ready without its file is not ready for the phone.
      status: source.viewStatus === 'ready' && !ready ? 'none' : source.viewStatus,
      sizeBytes: ready ? source.viewSizeBytes : null,
      crsEpsg: source.crsEpsg,
      metresPerUnit: source.metresPerUnit,
      placement: source.placement,
    };
  }

  async content(input: {
    projectId: string;
    drawingId: string;
    scope: ExecutionScope;
  }): Promise<{ stream: Readable; sizeBytes: number }> {
    const { source } = await this.source(input);
    if (
      source.viewStatus !== 'ready' ||
      source.viewStorageKey === null ||
      source.viewSizeBytes === null
    ) {
      throw new AppError('NOT_FOUND', 'The drawing view is not ready');
    }
    return {
      stream: await this.storage.get(source.viewStorageKey),
      sizeBytes: source.viewSizeBytes,
    };
  }
}
