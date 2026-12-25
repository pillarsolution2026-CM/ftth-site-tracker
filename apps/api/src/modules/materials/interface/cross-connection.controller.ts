import { FileRateLimitGuard } from '../../identity/interface/file-rate-limit.guard.js';
import { Controller, Get, Inject, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import {
  CrossConnectionFileQuerySchema,
  CrossConnectionListResponseSchema,
  CrossConnectionSheetResponseSchema,
  XLSX_CONTENT_TYPE,
  type CrossConnectionFileQuery,
  type CrossConnectionListResponse,
  type CrossConnectionSheetResponse,
} from '@ftth/shared';
import { sendDownload } from '../../../common/http/download.js';
import { ProjectIdParam } from '../../../common/http/params.js';
import { UuidParamPipe } from '../../../common/http/uuid-param.pipe.js';
import { openApiSchema } from '../../../common/openapi.js';
import { PermissionGuard, RequirePermission } from '../../../common/permission.guard.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import { canonical, scopeOf } from '../../execution/interface/request-scope.js';
import {
  SyncRateLimit,
  SyncRateLimitGuard,
} from '../../execution/interface/sync-rate-limit.guard.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { ProjectScopeGuard } from '../../identity/interface/project-scope.guard.js';
import {
  GetCrossConnectionFileUseCase,
  GetCrossConnectionSheetUseCase,
  ListCrossConnectionUseCase,
} from '../application/cross-connection.use-cases.js';

/** ADR-068: the cross-connection sheet of a cabinet, read live. A supervisor: his sites only. */
@ApiTags('cross-connection')
@ApiBearerAuth()
@Controller('projects/:projectId/cross-connection')
@UseGuards(JwtAuthGuard, SyncRateLimitGuard, ProjectScopeGuard, PermissionGuard)
export class CrossConnectionController {
  constructor(
    @Inject(ListCrossConnectionUseCase) private readonly list: ListCrossConnectionUseCase,
    @Inject(GetCrossConnectionFileUseCase) private readonly file: GetCrossConnectionFileUseCase,
    @Inject(GetCrossConnectionSheetUseCase) private readonly values: GetCrossConnectionSheetUseCase,
  ) {}

  /** Every cabinet of the published Secondary drawings with what its sheet is missing. */
  @Get()
  @SyncRateLimit('sync')
  @RequirePermission('execution:read')
  @ApiOkResponse({ schema: openApiSchema(CrossConnectionListResponseSchema) })
  cabinets(
    @ProjectIdParam() projectId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<CrossConnectionListResponse> {
    return this.list.execute({
      projectId: canonical(projectId),
      scope: scopeOf(request, 'execution:read'),
    });
  }

  /** ADR-089: the values of one cabinet's sheet (`?cabinet=` its key) for the web page; 404 likewise. */
  @Get(':siteId/sheet')
  @SyncRateLimit('sync')
  @RequirePermission('execution:read')
  @ApiOkResponse({ schema: openApiSchema(CrossConnectionSheetResponseSchema) })
  sheetValues(
    @ProjectIdParam() projectId: string,
    @Param('siteId', UuidParamPipe) siteId: string,
    @Query(new ZodValidationPipe(CrossConnectionFileQuerySchema)) query: CrossConnectionFileQuery,
    @Req() request: AuthenticatedRequest,
  ): Promise<CrossConnectionSheetResponse> {
    return this.values.execute({
      projectId: canonical(projectId),
      scope: scopeOf(request, 'execution:read'),
      siteId: canonical(siteId),
      cabinetKey: query.cabinet,
    });
  }

  /** The Excel sheet of one cabinet (`?cabinet=` its key): 404 when it is not found or not his. */
  @Get(':siteId/sheet.xlsx')
  @UseGuards(FileRateLimitGuard)
  @SyncRateLimit('sync')
  @RequirePermission('execution:read')
  @ApiProduces(XLSX_CONTENT_TYPE)
  @ApiOkResponse({ description: 'The cross-connection workbook (xlsx).' })
  async sheet(
    @ProjectIdParam() projectId: string,
    @Param('siteId', UuidParamPipe) siteId: string,
    @Query(new ZodValidationPipe(CrossConnectionFileQuerySchema)) query: CrossConnectionFileQuery,
    @Req() request: AuthenticatedRequest,
    @Res() response: Response,
  ): Promise<void> {
    const { file, fileName } = await this.file.execute({
      projectId: canonical(projectId),
      scope: scopeOf(request, 'execution:read'),
      siteId: canonical(siteId),
      cabinetKey: query.cabinet,
    });
    sendDownload(response, {
      stream: Readable.from([file]),
      contentType: XLSX_CONTENT_TYPE,
      fileName,
      sizeBytes: file.length,
    });
  }
}
