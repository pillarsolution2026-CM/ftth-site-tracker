import { FileRateLimitGuard } from '../../identity/interface/file-rate-limit.guard.js';
import { Controller, Get, Inject, Param, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  INVOICE_TEMPLATE_MAX_BYTES,
  InvoiceTemplateResponseSchema,
  InvoiceTemplateSchema,
  type InvoiceTemplate,
  type InvoiceTemplateResponse,
} from '@ftth/shared';
import { receiveBufferedFile } from '../../../common/http/multipart.js';
import { actorIdOf } from '../../../common/http/request-actor.js';
import { UuidParamPipe } from '../../../common/http/uuid-param.pipe.js';
import { openApiSchema } from '../../../common/openapi.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { PlatformAdminGuard } from '../../identity/interface/platform-admin.guard.js';
import {
  GetInvoiceTemplateUseCase,
  UploadInvoiceTemplateUseCase,
} from '../application/invoice-template.use-cases.js';

/** ADR-063 part 5-A: the client's empty invoice template of a contract (contract writes: admin). */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin/contracts/:contractId/invoice-template')
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class AdminInvoiceTemplateController {
  constructor(
    @Inject(UploadInvoiceTemplateUseCase) private readonly upload: UploadInvoiceTemplateUseCase,
    @Inject(GetInvoiceTemplateUseCase) private readonly current: GetInvoiceTemplateUseCase,
  ) {}

  @Put()
  @UseGuards(FileRateLimitGuard)
  @ApiConsumes('multipart/form-data')
  @ApiOkResponse({ schema: openApiSchema(InvoiceTemplateSchema) })
  async put(
    @Param('contractId', UuidParamPipe) contractId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<InvoiceTemplate> {
    const { file } = await receiveBufferedFile(request, INVOICE_TEMPLATE_MAX_BYTES);
    return this.upload.execute({
      contractId: contractId.toLowerCase(),
      actorId: actorIdOf(request),
      file: { fileName: file.fileName, buffer: file.buffer },
    });
  }

  @Get()
  @ApiOkResponse({ schema: openApiSchema(InvoiceTemplateResponseSchema) })
  get(@Param('contractId', UuidParamPipe) contractId: string): Promise<InvoiceTemplateResponse> {
    return this.current.execute(contractId.toLowerCase());
  }
}
