import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  DrawingStateSourceSchema,
  EXECUTION_LIMITS,
  OfflineBundleSchema,
  PhotoUploadStatusSchema,
  SyncBootstrapQuerySchema,
  SyncChangesQuerySchema,
  SyncChangesResponseSchema,
  SyncDrawingBackgroundSchema,
  SyncPushRequestSchema,
  SyncPushResponseSchema,
  UPLOAD_OFFSET_HEADER,
  type DrawingStateSource,
  type OfflineBundle,
  type Permission,
  type PhotoUploadStatus,
  type SyncBootstrapQuery,
  type SyncChangesQuery,
  type SyncChangesResponse,
  type SyncDrawingBackground,
  type SyncPushRequest,
  type SyncPushResponse,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock } from '../../../common/clock.js';
import { ProjectIdParam } from '../../../common/http/params.js';
import { actorIdOf } from '../../../common/http/request-actor.js';
import { UuidParamPipe } from '../../../common/http/uuid-param.pipe.js';
import { openApiSchema } from '../../../common/openapi.js';
import { PermissionGuard, RequirePermission } from '../../../common/permission.guard.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import { scopeForPermission } from '../../identity/domain/membership.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { ProjectScopeGuard } from '../../identity/interface/project-scope.guard.js';
import { GetDrawingBackgroundUseCase } from '../application/drawing-background.use-cases.js';
import type { ExecutionScope } from '../application/ports.js';
import {
  GetPhotoUploadStatusUseCase,
  PutPhotoChunkUseCase,
} from '../application/photo-upload.use-cases.js';
import { PushSyncUseCase, readsWholeDrawing } from '../application/push-sync.use-case.js';
import {
  GetOfflineBundleUseCase,
  GetRevisionViewUseCase,
  GetSyncChangesUseCase,
} from '../application/sync-queries.use-cases.js';
import { EXECUTION_CLOCK } from '../execution.tokens.js';
import { GetDrawingStateUseCase } from '../../asbuilt/application/query.use-cases.js';
import { ExpectedUserGuard } from './expected-user.guard.js';
import { SyncRateLimit, SyncRateLimitGuard } from './sync-rate-limit.guard.js';

/** The caller's reach for `permission` (per assignment: a read-only role never widens writes). */
function scopeOf(request: AuthenticatedRequest, permission: Permission): ExecutionScope {
  const access = request.projectAccess;
  if (!access) throw new AppError('FORBIDDEN', 'No access to this project');
  const scope = scopeForPermission(access, permission, request.auth?.isAdmin === true);
  if (!scope) throw new AppError('FORBIDDEN', 'Your role does not allow this action');
  return scope.kind === 'project' ? { kind: 'project' } : { kind: 'sites', siteIds: scope.siteIds };
}

/** Like `scopeOf`, but null (instead of 403) when no assignment grants `permission`. */
function scopeOrNull(request: AuthenticatedRequest, permission: Permission): ExecutionScope | null {
  try {
    return scopeOf(request, permission);
  } catch (error) {
    if (error instanceof AppError && error.code === 'FORBIDDEN') return null;
    throw error;
  }
}

/** UUIDs are compared as text in places (stored results, storage keys): one canonical case. */
const canonical = (uuid: string): string => uuid.toLowerCase();

/** Reads a raw chunk, refusing more than `max` bytes without buffering them. */
async function readChunk(request: AuthenticatedRequest, max: number): Promise<Buffer> {
  const declared = Number(request.headers['content-length'] ?? NaN);
  if (Number.isFinite(declared) && declared > max) {
    throw new AppError('FILE_TOO_LARGE', `A chunk may carry at most ${max} bytes`);
  }
  const parts: Buffer[] = [];
  let total = 0;
  for await (const part of request) {
    const buffer = part as Buffer;
    total += buffer.length;
    if (total > max) throw new AppError('FILE_TOO_LARGE', `A chunk may carry at most ${max} bytes`);
    parts.push(buffer);
  }
  return Buffer.concat(parts);
}

const OFFSET_PATTERN = /^(0|[1-9]\d{0,9})$/;

@ApiTags('sync')
@ApiBearerAuth()
@Controller('projects/:projectId/sync')
@UseGuards(JwtAuthGuard, ExpectedUserGuard, SyncRateLimitGuard, ProjectScopeGuard, PermissionGuard)
export class SyncController {
  constructor(
    @Inject(PushSyncUseCase) private readonly push: PushSyncUseCase,
    @Inject(GetOfflineBundleUseCase) private readonly bundle: GetOfflineBundleUseCase,
    @Inject(GetSyncChangesUseCase) private readonly changes: GetSyncChangesUseCase,
    @Inject(GetRevisionViewUseCase) private readonly revisionView: GetRevisionViewUseCase,
    @Inject(GetDrawingBackgroundUseCase) private readonly background: GetDrawingBackgroundUseCase,
    @Inject(GetDrawingStateUseCase) private readonly drawingState: GetDrawingStateUseCase,
    @Inject(GetPhotoUploadStatusUseCase) private readonly photoStatus: GetPhotoUploadStatusUseCase,
    @Inject(PutPhotoChunkUseCase) private readonly photoChunk: PutPhotoChunkUseCase,
    @Inject(EXECUTION_CLOCK) private readonly clock: Clock,
    @Inject(SyncRateLimitGuard) private readonly rateLimit: SyncRateLimitGuard,
  ) {}

  @Post('push')
  @SyncRateLimit('sync')
  @HttpCode(200)
  // Both kinds of operation arrive here; each operation is checked against its own permission
  // (and scope) in the use case, so a member with only one of them still gets the other kind
  // refused per operation.
  @RequirePermission('execution:write', 'asbuilt:write')
  @ApiOkResponse({ schema: openApiSchema(SyncPushResponseSchema) })
  async pushOps(
    @ProjectIdParam() projectId: string,
    @Body(new ZodValidationPipe(SyncPushRequestSchema)) body: SyncPushRequest,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SyncPushResponse> {
    const userId = actorIdOf(request);
    this.rateLimit.countDrawingOps(userId, body.ops.filter(readsWholeDrawing).length, response);
    const results = await this.push.execute({
      projectId: canonical(projectId),
      userId,
      deviceId: canonical(body.deviceId),
      scope: scopeOrNull(request, 'execution:write'),
      asBuiltScope: scopeOrNull(request, 'asbuilt:write'),
      ops: body.ops,
      asBuilt: body.asBuilt,
    });
    return { serverTime: this.clock.now().toISOString(), results };
  }

  @Get('bootstrap')
  @SyncRateLimit('sync')
  @RequirePermission('execution:read')
  @ApiOkResponse({ schema: openApiSchema(OfflineBundleSchema) })
  getBundle(
    @ProjectIdParam() projectId: string,
    @Query(new ZodValidationPipe(SyncBootstrapQuerySchema)) query: SyncBootstrapQuery,
    @Req() request: AuthenticatedRequest,
  ): Promise<OfflineBundle> {
    return this.bundle.execute({
      projectId: canonical(projectId),
      drawingId: query.drawingId,
      scope: scopeOf(request, 'execution:read'),
      asBuiltScope: scopeOrNull(request, 'asbuilt:read'),
      asBuilt: query.asBuilt,
    });
  }

  /**
   * ADR-097: a drawing of the caller's sites with everything recorded on it. The phone keeps it and
   * draws the As-Built offline with its own unsent work on top.
   */
  @Get('drawings/:drawingId/state')
  @SyncRateLimit('sync')
  @RequirePermission('execution:read')
  @ApiOkResponse({ schema: openApiSchema(DrawingStateSourceSchema) })
  getDrawingState(
    @ProjectIdParam() projectId: string,
    @Param('drawingId', UuidParamPipe) drawingId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<DrawingStateSource> {
    return this.drawingState.execute({
      projectId: canonical(projectId),
      drawingId: canonical(drawingId),
      scope: scopeOf(request, 'execution:read'),
    });
  }

  /**
   * The drawing view (ADR-039, gzip JSON `DrawingView`) under a revision the caller's bundle
   * carries, so the field viewers draw the drawing as the CAD screen does (owner, 2026-12-20).
   */
  @Get('revisions/:revisionId/view')
  @SyncRateLimit('sync')
  @RequirePermission('execution:read')
  async getRevisionView(
    @ProjectIdParam() projectId: string,
    @Param('revisionId', UuidParamPipe) revisionId: string,
    @Req() request: AuthenticatedRequest,
    @Res() response: Response,
  ): Promise<void> {
    const { stream, sizeBytes } = await this.revisionView.execute({
      projectId: canonical(projectId),
      revisionId: canonical(revisionId),
      scope: scopeOf(request, 'execution:read'),
    });
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Content-Encoding', 'gzip');
    response.setHeader('Content-Length', String(sizeBytes));
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    stream.on('error', (error) => response.destroy(error));
    stream.pipe(response);
  }

  /** The drawing under the features of «خريطة الموقع» (owner 2026-12-20). */
  @Get('drawings/:drawingId/background')
  @SyncRateLimit('sync')
  @RequirePermission('execution:read')
  @ApiOkResponse({ schema: openApiSchema(SyncDrawingBackgroundSchema) })
  getBackground(
    @ProjectIdParam() projectId: string,
    @Param('drawingId', UuidParamPipe) drawingId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<SyncDrawingBackground> {
    return this.background.meta({
      projectId: canonical(projectId),
      drawingId: canonical(drawingId),
      scope: scopeOf(request, 'execution:read'),
    });
  }

  /** The stored gzip JSON (`DrawingView`), streamed as is; the phone decodes `content-encoding`. */
  @Get('changes')
  @SyncRateLimit('sync')
  @RequirePermission('execution:read')
  @ApiOkResponse({ schema: openApiSchema(SyncChangesResponseSchema) })
  getChanges(
    @ProjectIdParam() projectId: string,
    @Query(new ZodValidationPipe(SyncChangesQuerySchema)) query: SyncChangesQuery,
    @Req() request: AuthenticatedRequest,
  ): Promise<SyncChangesResponse> {
    return this.changes.execute({
      projectId: canonical(projectId),
      scope: scopeOf(request, 'execution:read'),
      asBuiltScope: scopeOrNull(request, 'asbuilt:read'),
      ...query,
    });
  }

  @Get('photos/:photoId')
  @SyncRateLimit('upload')
  @RequirePermission('execution:write')
  @ApiOkResponse({ schema: openApiSchema(PhotoUploadStatusSchema) })
  getPhoto(
    @ProjectIdParam() projectId: string,
    @Param('photoId', UuidParamPipe) photoId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<PhotoUploadStatus> {
    return this.photoStatus.execute({
      projectId: canonical(projectId),
      userId: actorIdOf(request),
      photoId: canonical(photoId),
    });
  }

  @Put('photos/:photoId/content')
  @SyncRateLimit('upload')
  @RequirePermission('execution:write')
  @ApiOkResponse({ schema: openApiSchema(PhotoUploadStatusSchema) })
  async putPhotoChunk(
    @ProjectIdParam() projectId: string,
    @Param('photoId', UuidParamPipe) photoId: string,
    @Headers(UPLOAD_OFFSET_HEADER) offsetHeader: string | undefined,
    @Headers('content-type') contentType: string | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<PhotoUploadStatus> {
    if (contentType?.split(';')[0]?.trim().toLowerCase() !== 'application/octet-stream') {
      throw new AppError('UNSUPPORTED_FILE', 'Chunks must be application/octet-stream');
    }
    if (!offsetHeader || !OFFSET_PATTERN.test(offsetHeader)) {
      throw new AppError('VALIDATION_FAILED', 'Upload-Offset header is required');
    }
    const userId = actorIdOf(request);
    const data = await readChunk(request, EXECUTION_LIMITS.maxChunkBytes);
    return this.photoChunk.execute({
      projectId: canonical(projectId),
      userId,
      photoId: canonical(photoId),
      offset: Number(offsetHeader),
      data,
    });
  }
}
