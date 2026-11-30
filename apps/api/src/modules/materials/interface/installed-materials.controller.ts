import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  CabinetMaterialWarningsResponseSchema,
  ReviewUpdateMaterialsRequestSchema,
  SaveUpdateMaterialsRequestSchema,
  UpdateMaterialsResponseSchema,
  type CabinetMaterialWarningsResponse,
  type Permission,
  type ReviewUpdateMaterialsRequest,
  type SaveUpdateMaterialsRequest,
  type UpdateMaterialsResponse,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import { ProjectIdParam } from '../../../common/http/params.js';
import { actorIdOf } from '../../../common/http/request-actor.js';
import { UuidParamPipe } from '../../../common/http/uuid-param.pipe.js';
import { openApiSchema } from '../../../common/openapi.js';
import { PermissionGuard, RequirePermission } from '../../../common/permission.guard.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import { canonical, optionalScopeOf, scopeOf } from '../../execution/interface/request-scope.js';
import {
  SyncRateLimit,
  SyncRateLimitGuard,
} from '../../execution/interface/sync-rate-limit.guard.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { ProjectScopeGuard } from '../../identity/interface/project-scope.guard.js';
import type { MaterialsCaller } from '../application/installed-materials.ports.js';
import {
  GetUpdateMaterialsUseCase,
  ListCabinetMaterialWarningsUseCase,
  ReviewUpdateMaterialsUseCase,
  SaveUpdateMaterialsUseCase,
} from '../application/installed-materials.use-cases.js';

const callerOf = (request: AuthenticatedRequest, permission: Permission): MaterialsCaller => ({
  userId: actorIdOf(request),
  reach: scopeOf(request, permission),
  write: optionalScopeOf(request, 'execution:write'),
  review: optionalScopeOf(request, 'execution:review'),
});

/** ADR-065 part 7-B: the materials installed with the recorded works. */
@ApiTags('installed-materials')
@ApiBearerAuth()
@Controller('projects/:projectId')
@UseGuards(JwtAuthGuard, SyncRateLimitGuard, ProjectScopeGuard, PermissionGuard)
export class InstalledMaterialsController {
  constructor(
    @Inject(GetUpdateMaterialsUseCase) private readonly getMaterials: GetUpdateMaterialsUseCase,
    @Inject(SaveUpdateMaterialsUseCase) private readonly saveMaterials: SaveUpdateMaterialsUseCase,
    @Inject(ReviewUpdateMaterialsUseCase)
    private readonly reviewMaterials: ReviewUpdateMaterialsUseCase,
    @Inject(ListCabinetMaterialWarningsUseCase)
    private readonly cabinetWarnings: ListCabinetMaterialWarningsUseCase,
  ) {}

  @Get('execution-updates/:updateId/materials')
  @SyncRateLimit('sync')
  @RequirePermission('execution:read')
  @ApiOkResponse({ schema: openApiSchema(UpdateMaterialsResponseSchema) })
  get(
    @ProjectIdParam() projectId: string,
    @Param('updateId', UuidParamPipe) updateId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<UpdateMaterialsResponse> {
    return this.getMaterials.execute({
      projectId: canonical(projectId),
      updateId: canonical(updateId),
      caller: callerOf(request, 'execution:read'),
    });
  }

  /** The supervisor's save: his own update, his sites only. */
  @Put('execution-updates/:updateId/materials')
  @SyncRateLimit('sync')
  @RequirePermission('execution:write')
  @ApiOkResponse({ schema: openApiSchema(UpdateMaterialsResponseSchema) })
  save(
    @ProjectIdParam() projectId: string,
    @Param('updateId', UuidParamPipe) updateId: string,
    @Body(new ZodValidationPipe(SaveUpdateMaterialsRequestSchema)) body: SaveUpdateMaterialsRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<UpdateMaterialsResponse> {
    return this.saveMaterials.execute({
      projectId: canonical(projectId),
      updateId: canonical(updateId),
      caller: callerOf(request, 'execution:write'),
      request: {
        ...body,
        lines: body.lines.map((line) => ({
          ...line,
          id: line.id === null ? null : canonical(line.id),
        })),
      },
    });
  }

  /** QC / PM / admin decision, per material line. */
  @Post('execution-review/updates/:updateId/materials')
  @HttpCode(200)
  @SyncRateLimit('sync')
  @RequirePermission('execution:review')
  @ApiOkResponse({ schema: openApiSchema(UpdateMaterialsResponseSchema) })
  review(
    @ProjectIdParam() projectId: string,
    @Param('updateId', UuidParamPipe) updateId: string,
    @Body(new ZodValidationPipe(ReviewUpdateMaterialsRequestSchema))
    body: ReviewUpdateMaterialsRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<UpdateMaterialsResponse> {
    const decisions = body.decisions.map((d) => ({ ...d, id: canonical(d.id) }));
    // The contract compares the ids as sent; the same id in another case is the same line.
    if (new Set(decisions.map((d) => d.id)).size !== decisions.length) {
      throw new AppError('VALIDATION_FAILED', 'A line appears twice');
    }
    return this.reviewMaterials.execute({
      projectId: canonical(projectId),
      updateId: canonical(updateId),
      caller: callerOf(request, 'execution:review'),
      request: { ...body, decisions },
    });
  }

  @Get('cabinet-materials')
  @SyncRateLimit('sync')
  @RequirePermission('execution:read')
  @ApiOkResponse({ schema: openApiSchema(CabinetMaterialWarningsResponseSchema) })
  cabinets(
    @ProjectIdParam() projectId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<CabinetMaterialWarningsResponse> {
    return this.cabinetWarnings.execute({
      projectId: canonical(projectId),
      scope: scopeOf(request, 'execution:read'),
    });
  }
}
