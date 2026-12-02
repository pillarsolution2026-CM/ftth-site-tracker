import { FileRateLimitGuard } from '../../identity/interface/file-rate-limit.guard.js';
import {
  Controller,
  Get,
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
import { Readable } from 'node:stream';
import type { Response } from 'express';
import { ApiBearerAuth, ApiConsumes, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  CERTIFICATE_DOCUMENT_MAX_BYTES,
  CertificateDocumentStatusSchema,
  CertificateDocumentTypeSchema,
  CertificateDocumentsQuerySchema,
  CertificateDocumentsResponseSchema,
  type CertificateDocumentStatus,
  type CertificateDocumentType,
  type CertificateDocumentsQuery,
  type CertificateDocumentsResponse,
} from '@ftth/shared';
import { sendDownload } from '../../../common/http/download.js';
import { receiveBufferedFile } from '../../../common/http/multipart.js';
import { ProjectIdParam } from '../../../common/http/params.js';
import { actorIdOf } from '../../../common/http/request-actor.js';
import { UuidParamPipe } from '../../../common/http/uuid-param.pipe.js';
import { openApiSchema } from '../../../common/openapi.js';
import { PermissionGuard, RequirePermission } from '../../../common/permission.guard.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { ProjectScopeGuard } from '../../identity/interface/project-scope.guard.js';
import {
  CertificateDocumentUseCases,
  DOCX_CONTENT_TYPE,
  PDF_CONTENT_TYPE,
} from '../application/certificate-document.use-cases.js';

const canonical = (uuid: string): string => uuid.toLowerCase();
const TypeParam = () => Param('type', new ZodValidationPipe(CertificateDocumentTypeSchema));
const QueryParam = () => Query(new ZodValidationPipe(CertificateDocumentsQuerySchema));

/** ADR-064: the Word documents and frozen PDFs of an issued certificate version. */
@ApiTags('finance')
@ApiBearerAuth()
@Controller('projects/:projectId/certificates/:certificateId/documents')
@UseGuards(JwtAuthGuard, ProjectScopeGuard, PermissionGuard)
export class CertificateDocumentsController {
  constructor(
    @Inject(CertificateDocumentUseCases) private readonly documents: CertificateDocumentUseCases,
  ) {}

  @Get()
  @RequirePermission('certificates:read')
  @ApiOkResponse({ schema: openApiSchema(CertificateDocumentsResponseSchema) })
  list(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @QueryParam() query: CertificateDocumentsQuery,
  ): Promise<CertificateDocumentsResponse> {
    return this.documents.list({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      version: query.version,
    });
  }

  @Get(':type.docx')
  @UseGuards(FileRateLimitGuard)
  @RequirePermission('certificates:read')
  async word(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @TypeParam() type: CertificateDocumentType,
    @QueryParam() query: CertificateDocumentsQuery,
    @Res() response: Response,
  ): Promise<void> {
    const { file, fileName } = await this.documents.word({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      type,
      version: query.version,
    });
    sendDownload(response, {
      stream: Readable.from([file]),
      contentType: DOCX_CONTENT_TYPE,
      fileName,
      sizeBytes: file.length,
    });
  }

  @Put(':type.docx')
  @UseGuards(FileRateLimitGuard)
  @RequirePermission('certificates:write')
  @ApiConsumes('multipart/form-data')
  @ApiOkResponse({ schema: openApiSchema(CertificateDocumentStatusSchema) })
  async uploadEdited(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @TypeParam() type: CertificateDocumentType,
    @QueryParam() query: CertificateDocumentsQuery,
    @Req() request: AuthenticatedRequest,
  ): Promise<CertificateDocumentStatus> {
    const { file } = await receiveBufferedFile(request, CERTIFICATE_DOCUMENT_MAX_BYTES);
    return this.documents.uploadEdited({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      type,
      version: query.version,
      actorId: actorIdOf(request),
      file: { fileName: file.fileName, buffer: file.buffer },
    });
  }

  @Post(':type/pdf')
  @UseGuards(FileRateLimitGuard)
  @HttpCode(200)
  @RequirePermission('certificates:write')
  @ApiOkResponse({ schema: openApiSchema(CertificateDocumentStatusSchema) })
  freezePdf(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @TypeParam() type: CertificateDocumentType,
    @QueryParam() query: CertificateDocumentsQuery,
    @Req() request: AuthenticatedRequest,
  ): Promise<CertificateDocumentStatus> {
    return this.documents.freezePdf({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      type,
      version: query.version,
      actorId: actorIdOf(request),
    });
  }

  @Get(':type.pdf')
  @UseGuards(FileRateLimitGuard)
  @RequirePermission('certificates:read')
  async pdf(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @TypeParam() type: CertificateDocumentType,
    @QueryParam() query: CertificateDocumentsQuery,
    @Res() response: Response,
  ): Promise<void> {
    const { stream, fileName, sizeBytes } = await this.documents.pdf({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      type,
      version: query.version,
    });
    sendDownload(response, { stream, contentType: PDF_CONTENT_TYPE, fileName, sizeBytes });
  }
}
