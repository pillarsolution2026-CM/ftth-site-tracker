import { FileRateLimitGuard } from '../../identity/interface/file-rate-limit.guard.js';
import { Controller, Get, Inject, Param, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  ContractorOwnCertificateListResponseSchema,
  ContractorOwnCertificateSchema,
  type ContractorOwnCertificate,
  type ContractorOwnCertificateListResponse,
} from '@ftth/shared';
import type { Response } from 'express';
import { AppError } from '../../../common/app-error.js';
import { sendDownload } from '../../../common/http/download.js';
import { actorIdOf } from '../../../common/http/request-actor.js';
import { UuidParamPipe } from '../../../common/http/uuid-param.pipe.js';
import { openApiSchema } from '../../../common/openapi.js';
import {
  ContractorAccountGuard,
  type ContractorPortalRequest,
} from '../../contractors/interface/contractor-portal.guard.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { ContractorCertificateFileUseCase } from '../application/contractor-certificate-file.use-case.js';
import { ContractorOwnCertificateUseCases } from '../application/contractor-certificate.use-cases.js';

/** The contractor id of the logged-in account: the only filter of these pages. */
function contractorIdOf(request: ContractorPortalRequest): string {
  // ContractorAccountGuard guarantees `contractorAccount`.
  if (!request.contractorAccount) throw new AppError('FORBIDDEN', 'Contractor accounts only');
  return request.contractorAccount.contractorId;
}

/**
 * ADR-063 part 6: a contractor's own certificates, from his account. Issued ones only, the latest
 * version; a draft, another contractor's or an unknown one is the same 404.
 */
@ApiTags('contractor')
@ApiBearerAuth()
@Controller('contractor/me/certificates')
@UseGuards(JwtAuthGuard, ContractorAccountGuard)
export class ContractorOwnCertificatesController {
  constructor(
    @Inject(ContractorOwnCertificateUseCases)
    private readonly certificates: ContractorOwnCertificateUseCases,
    @Inject(ContractorCertificateFileUseCase)
    private readonly files: ContractorCertificateFileUseCase,
  ) {}

  @Get()
  @ApiOkResponse({ schema: openApiSchema(ContractorOwnCertificateListResponseSchema) })
  list(@Req() request: ContractorPortalRequest): Promise<ContractorOwnCertificateListResponse> {
    return this.certificates.list(contractorIdOf(request));
  }

  @Get(':certificateId')
  @ApiOkResponse({ schema: openApiSchema(ContractorOwnCertificateSchema) })
  get(
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Req() request: ContractorPortalRequest,
  ): Promise<ContractorOwnCertificate> {
    return this.certificates.get(contractorIdOf(request), certificateId.toLowerCase());
  }

  @Get(':certificateId/certificate.xlsx')
  @UseGuards(FileRateLimitGuard)
  async xlsx(
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Req() request: ContractorPortalRequest,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.files.forContractor({
      contractorId: contractorIdOf(request),
      certificateId: certificateId.toLowerCase(),
      format: 'xlsx',
      actorId: actorIdOf(request),
    });
    sendDownload(response, file);
  }

  @Get(':certificateId/certificate.pdf')
  @UseGuards(FileRateLimitGuard)
  async pdf(
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Req() request: ContractorPortalRequest,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.files.forContractor({
      contractorId: contractorIdOf(request),
      certificateId: certificateId.toLowerCase(),
      format: 'pdf',
      actorId: actorIdOf(request),
    });
    sendDownload(response, file);
  }
}
