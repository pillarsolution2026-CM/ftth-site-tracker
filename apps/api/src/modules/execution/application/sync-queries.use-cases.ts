import type { Readable } from 'node:stream';
import {
  UPDATE_FLAGS_BEFORE_097,
  type AsBuiltSupport,
  type OfflineBundle,
  type SyncChangesResponse,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock } from '../../../common/clock.js';
import type { ObjectStorage } from '../../../common/object-storage.port.js';
import type { AsBuiltEditFeed, AsBuiltStateReader } from '../../asbuilt/application/ports.js';
import type { ExecutionCapabilities, ExecutionReadQueries, ExecutionScope } from './ports.js';

/** Offline bundle for the supervisor app: design, catalog and settings in the caller's scope. */
export class GetOfflineBundleUseCase {
  constructor(
    private readonly queries: ExecutionReadQueries,
    private readonly capabilities: ExecutionCapabilities,
    private readonly clock: Clock,
    private readonly asBuilt: AsBuiltStateReader,
  ) {}

  async execute(input: {
    projectId: string;
    /** ADR-049 part B: the drawing whose features the bundle carries; default the General published last. */
    drawingId?: string | undefined;
    scope: ExecutionScope;
    /** Reach of `asbuilt:read`; null when no assignment grants it (then no As-Built state). */
    asBuiltScope: ExecutionScope | null;
    /** ADR-097: what the phone can read. */
    asBuilt?: AsBuiltSupport;
  }): Promise<OfflineBundle> {
    const support = input.asBuilt ?? '1';
    const project = await this.queries.projectInfo(input.projectId);
    if (!project) throw new AppError('NOT_FOUND', 'Project not found');
    // ADR-054: a supervisor gets only the drawings of his sites. A drawing of another site (or an
    // unassigned one) answers 404 exactly like an unknown id, so ids cannot be probed.
    const drawings = await this.queries.publishedDrawings(input.projectId, input.scope);
    if (input.drawingId && !drawings.some((d) => d.drawingId === input.drawingId)) {
      throw new AppError('NOT_FOUND', 'No published revision for this drawing');
    }
    // Project-wide: the General published last when none is picked. A site scope picks among his
    // own drawings only (never another site's General).
    const revision =
      input.scope.kind === 'project'
        ? await this.queries.latestPublishedRevision(input.projectId, input.drawingId)
        : (drawings.find((d) => d.drawingId === input.drawingId)?.revision ??
          [...drawings]
            .filter((d) => d.kind === 'general')
            .sort((a, b) => b.revision.publishedAt.getTime() - a.revision.publishedAt.getTime())[0]
            ?.revision ??
          null);
    const features = revision
      ? await this.queries.featuresInScope(
          input.projectId,
          revision.id,
          input.scope,
          support === '2' ? 'standing' : 'design',
        )
      : [];
    return {
      serverTime: this.clock.now().toISOString(),
      project,
      scope:
        input.scope.kind === 'project'
          ? { kind: 'project' }
          : { kind: 'sites', siteIds: [...input.scope.siteIds] },
      drawings: drawings.map((d) => ({
        drawingId: d.drawingId,
        siteId: d.siteId,
        siteName: d.siteName,
        kind: d.kind,
        ordinal: d.ordinal,
        revision: {
          id: d.revision.id,
          revNo: d.revision.revNo,
          publishedAt: d.revision.publishedAt.toISOString(),
          tilesAvailable: d.revision.hasTiles,
        },
      })),
      revision: revision
        ? {
            id: revision.id,
            ...(revision.drawingId ? { drawingId: revision.drawingId } : {}),
            revNo: revision.revNo,
            publishedAt: revision.publishedAt.toISOString(),
            tilesAvailable: revision.hasTiles,
          }
        : null,
      features,
      catalog: await this.queries.catalog(input.projectId, input.scope),
      elementGroups: await this.queries.elementGroups(),
      // A supervisor without sites sees nothing of the work, and no list of materials either.
      materials:
        input.scope.kind === 'sites' && input.scope.siteIds.length === 0
          ? []
          : await this.queries.materials(input.projectId),
      asBuilt: input.asBuiltScope
        ? await this.asBuilt.stateInScope(
            input.projectId,
            input.asBuiltScope,
            support === '2' ? 'all' : 'general',
          )
        : [],
      settings: {
        gpsWarningDistanceM: this.capabilities.gpsWarningDistanceM(),
        suggestedQuantity: this.capabilities.suggestedQuantity(),
        photoRequirements: this.capabilities.photoRequirements(),
      },
    };
  }
}

/**
 * Updates and As-Built edits in the caller's scope after a server cursor (never a device clock).
 * Both kinds share `execution_sync_seq`: the page is the lowest `limit` sequence numbers of the
 * two, the cursor the highest one returned.
 */
export class GetSyncChangesUseCase {
  constructor(
    private readonly queries: ExecutionReadQueries,
    private readonly clock: Clock,
    private readonly feed: AsBuiltEditFeed,
  ) {}

  async execute(input: {
    projectId: string;
    scope: ExecutionScope;
    asBuiltScope: ExecutionScope | null;
    cursor: string;
    limit: number;
    /** ADR-097: what the phone can read. */
    asBuilt?: AsBuiltSupport;
  }): Promise<SyncChangesResponse> {
    const support = input.asBuilt ?? '1';
    // One extra row of each kind tells whether more remain after the merged page.
    const { updates, seqs } = await this.queries.changes(
      input.projectId,
      input.scope,
      input.cursor,
      input.limit + 1,
    );
    const edits = input.asBuiltScope
      ? await this.feed.editsAfter(
          input.projectId,
          input.asBuiltScope,
          input.cursor,
          input.limit + 1,
          support,
        )
      : [];
    const merged = [
      ...updates.map((update, index) => ({
        seq: BigInt(seqs[index] ?? '0'),
        kind: 'update' as const,
        update,
      })),
      ...edits.map(({ seq, edit }) => ({ seq: BigInt(seq), kind: 'edit' as const, edit })),
    ].sort((a, b) => (a.seq < b.seq ? -1 : a.seq > b.seq ? 1 : 0));
    const page = merged.slice(0, input.limit);
    const last = page[page.length - 1];
    return {
      serverTime: this.clock.now().toISOString(),
      cursor: last ? last.seq.toString() : input.cursor,
      hasMore: merged.length > input.limit,
      updates: page.flatMap((item) =>
        item.kind !== 'update'
          ? []
          : support === '2'
            ? [item.update]
            : [
                {
                  ...item.update,
                  flags: item.update.flags.filter((flag) => UPDATE_FLAGS_BEFORE_097.includes(flag)),
                },
              ],
      ),
      asBuiltEdits: page.flatMap((item) => (item.kind === 'edit' ? [item.edit] : [])),
    };
  }
}

/**
 * The drawing view (ADR-039) under a published revision, for the drawing viewers of the field
 * screens (web «العنصر» map, the phone's site map). Only a revision the caller's bundle may carry:
 * the latest published revision of a drawing in his scope (ADR-054); anything else answers 404 like
 * an unknown id. A view that is not rendered yet answers 404 too (the viewer then draws the
 * features alone).
 */
export class GetRevisionViewUseCase {
  constructor(
    private readonly queries: ExecutionReadQueries,
    private readonly storage: ObjectStorage,
  ) {}

  async execute(input: {
    projectId: string;
    revisionId: string;
    scope: ExecutionScope;
  }): Promise<{ stream: Readable; sizeBytes: number }> {
    const drawings = await this.queries.publishedDrawings(input.projectId, input.scope);
    if (!drawings.some((d) => d.revision.id === input.revisionId)) {
      throw new AppError('NOT_FOUND', 'No published revision in your scope');
    }
    const view = await this.queries.revisionView(input.projectId, input.revisionId);
    if (!view) throw new AppError('NOT_FOUND', 'The drawing view is not ready');
    return { stream: await this.storage.get(view.storageKey), sizeBytes: view.sizeBytes };
  }
}
