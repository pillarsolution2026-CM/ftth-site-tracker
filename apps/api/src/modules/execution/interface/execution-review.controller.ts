import { Body, Controller, HttpCode, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  ReviewLinesRequestSchema,
  ReviewLinesResponseSchema,
  type ReviewLinesRequest,
  type ReviewLinesResponse,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import { ProjectIdParam } from '../../../common/http/params.js';
import { actorIdOf } from '../../../common/http/request-actor.js';
import { openApiSchema } from '../../../common/openapi.js';
import { PermissionGuard, RequirePermission } from '../../../common/permission.guard.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import { scopeForPermission } from '../../identity/domain/membership.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { ProjectScopeGuard } from '../../identity/interface/project-scope.guard.js';
import { ReviewLinesUseCase } from '../application/line-review.use-cases.js';
import type { ExecutionScope } from '../application/ports.js';
import { SyncRateLimit, SyncRateLimitGuard } from './sync-rate-limit.guard.js';

/** UUIDs are compared as text in SQL: one canonical case. */
const canonical = (uuid: string): string => uuid.toLowerCase();

/** ADR-063: QC / PM / admin review of the recorded work, per line. */
@ApiTags('execution-review')
@ApiBearerAuth()
@Controller('projects/:projectId/execution-review')
@UseGuards(JwtAuthGuard, SyncRateLimitGuard, ProjectScopeGuard, PermissionGuard)
export class ExecutionReviewController {
  constructor(@Inject(ReviewLinesUseCase) private readonly review: ReviewLinesUseCase) {}

  @Post('decisions')
  @HttpCode(200)
  @SyncRateLimit('sync')
  @RequirePermission('execution:review')
  @ApiOkResponse({ schema: openApiSchema(ReviewLinesResponseSchema) })
  decide(
    @ProjectIdParam() projectId: string,
    @Body(new ZodValidationPipe(ReviewLinesRequestSchema)) body: ReviewLinesRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<ReviewLinesResponse> {
    const access = request.projectAccess;
    if (!access) throw new AppError('FORBIDDEN', 'No access to this project');
    const reach = scopeForPermission(access, 'execution:review', request.auth?.isAdmin === true);
    if (!reach) throw new AppError('FORBIDDEN', 'Your role does not allow this action');
    const scope: ExecutionScope =
      reach.kind === 'project' ? { kind: 'project' } : { kind: 'sites', siteIds: reach.siteIds };
    return this.review.execute({
      projectId: canonical(projectId),
      reviewerId: actorIdOf(request),
      scope,
      request: {
        ...body,
        decisions: body.decisions.map((d) => ({ ...d, updateId: canonical(d.updateId) })),
      },
    });
  }
}
