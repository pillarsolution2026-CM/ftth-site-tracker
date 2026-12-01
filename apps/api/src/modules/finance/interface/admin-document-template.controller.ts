import { FileRateLimitGuard } from '../../identity/interface/file-rate-limit.guard.js';
import { Controller, Get, Inject, Param, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  CERTIFICATE_DOCUMENT_MAX_BYTES,
  CertificateDocumentTemplateSchema,
  CertificateDocumentTemplatesResponseSchema,
  CertificateDocumentTypeSchema,
  type CertificateDocumentTemplate,
  type CertificateDocumentTemplatesResponse,
  type CertificateDocumentType,
} from '@ftth/shared';
import { receiveBufferedFile } from '../../../common/http/multipart.js';
import { actorIdOf } from '../../../common/http/request-actor.js';
import { UuidParamPipe } from '../../../common/http/uuid-param.pipe.js';
import { openApiSchema } from '../../../common/openapi.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { PlatformAdminGuard } from '../../identity/interface/platform-admin.guard.js';
import {
  GetDocumentTemplatesUseCase,
  UploadDocumentTemplateUseCase,
} from '../application/certificate-document.use-cases.js';

/** ADR-064: the Word templates of the certificate documents of a contract (admin). */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin/contracts/:contractId/document-templates')
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class AdminDocumentTemplateController {
  constructor(
    @Inject(UploadDocumentTemplateUseCase) private readonly upload: UploadDocumentTemplateUseCase,
    @Inject(GetDocumentTemplatesUseCase) private readonly templates: GetDocumentTemplatesUseCase,
  ) {}

  @Put(':type')
  @UseGuards(FileRateLimitGuard)
  @ApiConsumes('multipart/form-data')
  @ApiOkResponse({ schema: openApiSchema(CertificateDocumentTemplateSchema) })
  async put(
    @Param('contractId', UuidParamPipe) contractId: string,
    @Param('type', new ZodValidationPipe(CertificateDocumentTypeSchema))
    type: CertificateDocumentType,
    @Req() request: AuthenticatedRequest,
  ): Promise<CertificateDocumentTemplate> {
    const { file } = await receiveBufferedFile(request, CERTIFICATE_DOCUMENT_MAX_BYTES);
    return this.upload.execute({
      contractId: contractId.toLowerCase(),
      type,
      actorId: actorIdOf(request),
      file: { fileName: file.fileName, buffer: file.buffer },
    });
  }

  @Get()
  @ApiOkResponse({ schema: openApiSchema(CertificateDocumentTemplatesResponseSchema) })
  get(
    @Param('contractId', UuidParamPipe) contractId: string,
  ): Promise<CertificateDocumentTemplatesResponse> {
    return this.templates.execute(contractId.toLowerCase());
  }
}
