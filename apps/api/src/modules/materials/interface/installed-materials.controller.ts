import { Controller, Get, Inject, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  CabinetMaterialWarningsResponseSchema,
  type CabinetMaterialWarningsResponse,
} from '@ftth/shared';
import { ProjectIdParam } from '../../../common/http/params.js';
import { openApiSchema } from '../../../common/openapi.js';
import { PermissionGuard, RequirePermission } from '../../../common/permission.guard.js';
import { canonical, scopeOf } from '../../execution/interface/request-scope.js';
import {
  SyncRateLimit,
  SyncRateLimitGuard,
} from '../../execution/interface/sync-rate-limit.guard.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { ProjectScopeGuard } from '../../identity/interface/project-scope.guard.js';
import { ListCabinetMaterialWarningsUseCase } from '../application/installed-materials.use-cases.js';

/** ADR-065: the cabinets short of patch cords. */
@ApiTags('installed-materials')
@ApiBearerAuth()
@Controller('projects/:projectId')
@UseGuards(JwtAuthGuard, SyncRateLimitGuard, ProjectScopeGuard, PermissionGuard)
export class InstalledMaterialsController {
  constructor(
    @Inject(ListCabinetMaterialWarningsUseCase)
    private readonly cabinetWarnings: ListCabinetMaterialWarningsUseCase,
  ) {}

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
