import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  AsBuiltExportSchema,
  CertificateDrawingListResponseSchema,
  CertificateDrawingsQuerySchema,
  type AsBuiltExport,
  type CertificateDrawingListResponse,
  type CertificateDrawingsQuery,
} from '@ftth/shared';
import type { Response } from 'express';
import { sendDownload } from '../../../common/http/download.js';
import { ProjectIdParam } from '../../../common/http/params.js';
import { actorIdOf } from '../../../common/http/request-actor.js';
import { UuidParamPipe } from '../../../common/http/uuid-param.pipe.js';
import { openApiSchema } from '../../../common/openapi.js';
import { PermissionGuard, RequirePermission } from '../../../common/permission.guard.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import { FileRateLimitGuard } from '../../identity/interface/file-rate-limit.guard.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { ProjectScopeGuard } from '../../identity/interface/project-scope.guard.js';
import { CertificateRateLimitGuard } from './certificate-rate-limit.guard.js';
import { CertificateDrawingUseCases } from '../application/certificate-drawings.use-case.js';

const canonical = (uuid: string): string => uuid.toLowerCase();

/** ADR-097: the DXF drawings of an issued client certificate. PM and admin only. */
@ApiTags('finance')
@ApiBearerAuth()
@Controller('projects/:projectId/certificates/:certificateId/drawings')
@UseGuards(JwtAuthGuard, CertificateRateLimitGuard, ProjectScopeGuard, PermissionGuard)
export class CertificateDrawingsController {
  constructor(
    @Inject(CertificateDrawingUseCases) private readonly drawings: CertificateDrawingUseCases,
  ) {}

  @Get()
  @RequirePermission('certificates:read')
  @ApiOkResponse({ schema: openApiSchema(CertificateDrawingListResponseSchema) })
  list(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Query(new ZodValidationPipe(CertificateDrawingsQuerySchema)) query: CertificateDrawingsQuery,
  ): Promise<CertificateDrawingListResponse> {
    return this.drawings.list(canonical(projectId), canonical(certificateId), query.version);
  }

  /** Writes a failed file again from the same frozen drawing. */
  @Post(':exportId/retry')
  @HttpCode(202)
  @UseGuards(FileRateLimitGuard)
  @RequirePermission('certificates:write')
  @ApiOkResponse({ schema: openApiSchema(AsBuiltExportSchema) })
  retry(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Param('exportId', UuidParamPipe) exportId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<AsBuiltExport> {
    return this.drawings.retry({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      exportId: canonical(exportId),
      actorId: actorIdOf(request),
    });
  }

  @Get(':exportId/file')
  @UseGuards(FileRateLimitGuard)
  @RequirePermission('certificates:read')
  async file(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Param('exportId', UuidParamPipe) exportId: string,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.drawings.file(
      canonical(projectId),
      canonical(certificateId),
      canonical(exportId),
    );
    sendDownload(response, { ...file, contentType: 'application/dxf' });
  }
}
