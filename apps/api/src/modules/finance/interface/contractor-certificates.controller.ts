import { FileRateLimitGuard } from '../../identity/interface/file-rate-limit.guard.js';
import {
  Body,
  Controller,
  Delete,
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
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  ContractorCertificateFileQuerySchema,
  ContractorCertificateListResponseSchema,
  ContractorCertificateOptionsQuerySchema,
  ContractorCertificateOptionsResponseSchema,
  ContractorCertificateSchema,
  CreateContractorCertificateRequestSchema,
  IssueContractorCertificateRequestSchema,
  ReviseContractorCertificateRequestSchema,
  UpdateContractorCertificateDraftRequestSchema,
  type ContractorCertificate,
  type ContractorCertificateFileQuery,
  type ContractorCertificateListResponse,
  type ContractorCertificateOptionsQuery,
  type ContractorCertificateOptionsResponse,
  type CreateContractorCertificateRequest,
  type IssueContractorCertificateRequest,
  type ReviseContractorCertificateRequest,
  type UpdateContractorCertificateDraftRequest,
} from '@ftth/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { sendDownload } from '../../../common/http/download.js';
import { ProjectIdParam } from '../../../common/http/params.js';
import { actorIdOf } from '../../../common/http/request-actor.js';
import { UuidParamPipe } from '../../../common/http/uuid-param.pipe.js';
import { openApiSchema } from '../../../common/openapi.js';
import { PermissionGuard, RequirePermission } from '../../../common/permission.guard.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import { JwtAuthGuard } from '../../identity/interface/jwt-auth.guard.js';
import { ProjectScopeGuard } from '../../identity/interface/project-scope.guard.js';
import { ContractorCertificateFileUseCase } from '../application/contractor-certificate-file.use-case.js';
import { ContractorCertificateUseCases } from '../application/contractor-certificate.use-cases.js';

/** DELETE …/contractor-certificates/:id?expectedVersion=n — the draft's version. */
const DeleteDraftQuerySchema = z.object({ expectedVersion: z.coerce.number().int().min(1) });
type DeleteDraftQuery = z.infer<typeof DeleteDraftQuerySchema>;

const canonical = (uuid: string): string => uuid.toLowerCase();
const CertificateIdParam = () => Param('certificateId', UuidParamPipe);
const FileQuery = () => Query(new ZodValidationPipe(ContractorCertificateFileQuerySchema));

/** ADR-063 part 6: the contractor certificate (مستخلص المقاول). PM and admin only. */
@ApiTags('finance')
@ApiBearerAuth()
@Controller('projects/:projectId/contractor-certificates')
@UseGuards(JwtAuthGuard, ProjectScopeGuard, PermissionGuard)
export class ContractorCertificatesController {
  constructor(
    @Inject(ContractorCertificateUseCases)
    private readonly certificates: ContractorCertificateUseCases,
    @Inject(ContractorCertificateFileUseCase)
    private readonly files: ContractorCertificateFileUseCase,
  ) {}

  @Get('options')
  @RequirePermission('certificates:read')
  @ApiOkResponse({ schema: openApiSchema(ContractorCertificateOptionsResponseSchema) })
  options(
    @ProjectIdParam() projectId: string,
    @Query(new ZodValidationPipe(ContractorCertificateOptionsQuerySchema))
    query: ContractorCertificateOptionsQuery,
  ): Promise<ContractorCertificateOptionsResponse> {
    return this.certificates.options(canonical(projectId), query.contractorId);
  }

  @Get()
  @RequirePermission('certificates:read')
  @ApiOkResponse({ schema: openApiSchema(ContractorCertificateListResponseSchema) })
  list(@ProjectIdParam() projectId: string): Promise<ContractorCertificateListResponse> {
    return this.certificates.list(canonical(projectId));
  }

  @Get(':certificateId')
  @RequirePermission('certificates:read')
  @ApiOkResponse({ schema: openApiSchema(ContractorCertificateSchema) })
  get(
    @ProjectIdParam() projectId: string,
    @CertificateIdParam() certificateId: string,
  ): Promise<ContractorCertificate> {
    return this.certificates.get(canonical(projectId), canonical(certificateId));
  }

  @Get(':certificateId/certificate.xlsx')
  @UseGuards(FileRateLimitGuard)
  @RequirePermission('certificates:read')
  async xlsx(
    @ProjectIdParam() projectId: string,
    @CertificateIdParam() certificateId: string,
    @FileQuery() query: ContractorCertificateFileQuery,
    @Req() request: AuthenticatedRequest,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.files.forProject({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      version: query.version,
      format: 'xlsx',
      actorId: actorIdOf(request),
    });
    sendDownload(response, file);
  }

  /** Made once per version, then served as stored. */
  @Get(':certificateId/certificate.pdf')
  @UseGuards(FileRateLimitGuard)
  @RequirePermission('certificates:read')
  async pdf(
    @ProjectIdParam() projectId: string,
    @CertificateIdParam() certificateId: string,
    @FileQuery() query: ContractorCertificateFileQuery,
    @Req() request: AuthenticatedRequest,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.files.forProject({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      version: query.version,
      format: 'pdf',
      actorId: actorIdOf(request),
    });
    sendDownload(response, file);
  }

  @Post()
  @RequirePermission('certificates:write')
  @ApiOkResponse({ schema: openApiSchema(ContractorCertificateSchema) })
  create(
    @ProjectIdParam() projectId: string,
    @Body(new ZodValidationPipe(CreateContractorCertificateRequestSchema))
    body: CreateContractorCertificateRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<ContractorCertificate> {
    return this.certificates.create({
      projectId: canonical(projectId),
      userId: actorIdOf(request),
      request: body,
    });
  }

  @Put(':certificateId/scope')
  @RequirePermission('certificates:write')
  @ApiOkResponse({ schema: openApiSchema(ContractorCertificateSchema) })
  updateScope(
    @ProjectIdParam() projectId: string,
    @CertificateIdParam() certificateId: string,
    @Body(new ZodValidationPipe(UpdateContractorCertificateDraftRequestSchema))
    body: UpdateContractorCertificateDraftRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<ContractorCertificate> {
    return this.certificates.updateScope({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      userId: actorIdOf(request),
      request: body,
    });
  }

  @Delete(':certificateId')
  @HttpCode(204)
  @RequirePermission('certificates:write')
  async deleteDraft(
    @ProjectIdParam() projectId: string,
    @CertificateIdParam() certificateId: string,
    @Query(new ZodValidationPipe(DeleteDraftQuerySchema)) query: DeleteDraftQuery,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    await this.certificates.deleteDraft({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      userId: actorIdOf(request),
      expectedVersion: query.expectedVersion,
    });
  }

  @Post(':certificateId/issue')
  @HttpCode(200)
  @RequirePermission('certificates:write')
  @ApiOkResponse({ schema: openApiSchema(ContractorCertificateSchema) })
  issue(
    @ProjectIdParam() projectId: string,
    @CertificateIdParam() certificateId: string,
    @Body(new ZodValidationPipe(IssueContractorCertificateRequestSchema))
    body: IssueContractorCertificateRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<ContractorCertificate> {
    return this.certificates.issue({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      userId: actorIdOf(request),
      request: body,
    });
  }

  @Post(':certificateId/revisions')
  @HttpCode(200)
  @RequirePermission('certificates:write')
  @ApiOkResponse({ schema: openApiSchema(ContractorCertificateSchema) })
  revise(
    @ProjectIdParam() projectId: string,
    @CertificateIdParam() certificateId: string,
    @Body(new ZodValidationPipe(ReviseContractorCertificateRequestSchema))
    body: ReviseContractorCertificateRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<ContractorCertificate> {
    return this.certificates.revise({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      userId: actorIdOf(request),
      request: body,
    });
  }
}
