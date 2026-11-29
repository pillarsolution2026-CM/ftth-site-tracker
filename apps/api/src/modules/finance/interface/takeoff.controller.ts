import { Controller, Get, Inject, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  TakeoffQuerySchema,
  TakeoffResponseSchema,
  type TakeoffQuery,
  type TakeoffResponse,
} from '@ftth/shared';
import { ProjectIdParam } from '../../../common/http/params.js';
import { UuidParamPipe } from '../../../common/http/uuid-param.pipe.js';
import { openApiSchema } from '../../../common/openapi.js';
import { PermissionGuard, RequirePermission } from '../../../common/permission.guard.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { ProjectScopeGuard } from '../../identity/interface/project-scope.guard.js';
import { GetTakeoffUseCase } from '../application/get-takeoff.use-case.js';

/** ADR-063 part 3: the takeoff (الحصر) of a work order. */
@ApiTags('finance')
@ApiBearerAuth()
@Controller('projects/:projectId/work-orders/:workOrderId/takeoff')
@UseGuards(JwtAuthGuard, ProjectScopeGuard, PermissionGuard)
export class TakeoffController {
  constructor(@Inject(GetTakeoffUseCase) private readonly takeoff: GetTakeoffUseCase) {}

  @Get()
  @RequirePermission('certificates:read')
  @ApiOkResponse({ schema: openApiSchema(TakeoffResponseSchema) })
  get(
    @ProjectIdParam() projectId: string,
    @Param('workOrderId', UuidParamPipe) workOrderId: string,
    @Query(new ZodValidationPipe(TakeoffQuerySchema)) query: TakeoffQuery,
  ): Promise<TakeoffResponse> {
    return this.takeoff.execute(projectId, workOrderId, query);
  }
}
