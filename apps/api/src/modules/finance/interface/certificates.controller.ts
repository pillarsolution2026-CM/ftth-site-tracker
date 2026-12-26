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
import { Readable } from 'node:stream';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  CertificateListResponseSchema,
  CertificateMaterialsResponseSchema,
  CertificateNumbersResponseSchema,
  CertificateOptionsResponseSchema,
  CertificateSchema,
  CreateCertificateRequestSchema,
  InvoiceFileQuerySchema,
  TakeoffSheetKindSchema,
  TakeoffSheetsQuerySchema,
  type TakeoffSheetKind,
  type TakeoffSheetsQuery,
  XLSX_CONTENT_TYPE,
  type InvoiceFileQuery,
  IssueCertificateRequestSchema,
  RecordClientApprovalRequestSchema,
  ReviseCertificateRequestSchema,
  SaveCertificateNumbersRequestSchema,
  UpdateCertificateDraftRequestSchema,
  type Certificate,
  type CertificateListResponse,
  type CertificateMaterialsResponse,
  type CertificateNumbersResponse,
  type CertificateOptionsResponse,
  type CreateCertificateRequest,
  type IssueCertificateRequest,
  type RecordClientApprovalRequest,
  type ReviseCertificateRequest,
  type SaveCertificateNumbersRequest,
  type UpdateCertificateDraftRequest,
} from '@ftth/shared';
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
import { CertificateRateLimitGuard } from './certificate-rate-limit.guard.js';
import {
  GetCertificateMaterialsFileUseCase,
  GetCertificateMaterialsUseCase,
} from '../application/certificate-materials.use-cases.js';
import { ClientCertificateUseCases } from '../application/certificate.use-cases.js';
import { GetInvoiceFileUseCase } from '../application/invoice-template.use-cases.js';
import { GetTakeoffSheetsUseCase } from '../application/takeoff-sheets.use-case.js';

/** DELETE …/certificates/:id?expectedVersion=n — the draft's version, as on every write. */
const DeleteDraftQuerySchema = z.object({ expectedVersion: z.coerce.number().int().min(1) });
type DeleteDraftQuery = z.infer<typeof DeleteDraftQuerySchema>;

/** UUIDs are compared as text in the stored scope: one canonical case. */
const canonical = (uuid: string): string => uuid.toLowerCase();

/** ADR-063 part 4: the client certificate (مستخلص العميل). PM and admin only. */
@ApiTags('finance')
@ApiBearerAuth()
@Controller('projects/:projectId/certificates')
@UseGuards(JwtAuthGuard, CertificateRateLimitGuard, ProjectScopeGuard, PermissionGuard)
export class CertificatesController {
  constructor(
    @Inject(ClientCertificateUseCases) private readonly certificates: ClientCertificateUseCases,
    @Inject(GetInvoiceFileUseCase) private readonly invoiceFile: GetInvoiceFileUseCase,
    @Inject(GetTakeoffSheetsUseCase) private readonly sheets: GetTakeoffSheetsUseCase,
    @Inject(GetCertificateMaterialsUseCase)
    private readonly getMaterials: GetCertificateMaterialsUseCase,
    @Inject(GetCertificateMaterialsFileUseCase)
    private readonly getMaterialsFile: GetCertificateMaterialsFileUseCase,
  ) {}

  @Get('options')
  @RequirePermission('certificates:read')
  @ApiOkResponse({ schema: openApiSchema(CertificateOptionsResponseSchema) })
  options(@ProjectIdParam() projectId: string): Promise<CertificateOptionsResponse> {
    return this.certificates.options(canonical(projectId));
  }

  @Get()
  @RequirePermission('certificates:read')
  @ApiOkResponse({ schema: openApiSchema(CertificateListResponseSchema) })
  list(@ProjectIdParam() projectId: string): Promise<CertificateListResponse> {
    return this.certificates.list(canonical(projectId));
  }

  @Get(':certificateId')
  @RequirePermission('certificates:read')
  @ApiOkResponse({ schema: openApiSchema(CertificateSchema) })
  get(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
  ): Promise<Certificate> {
    return this.certificates.get(canonical(projectId), canonical(certificateId));
  }

  /**
   * ADR-063 part 5-A: the works invoice on the client's template. `X-Invoice-Text-Cells` lists
   * quantity / price cells written as exact text (more digits than an Excel number keeps).
   */
  @Get(':certificateId/invoice.xlsx')
  @UseGuards(FileRateLimitGuard)
  @RequirePermission('certificates:read')
  async invoice(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Query(new ZodValidationPipe(InvoiceFileQuerySchema)) query: InvoiceFileQuery,
    @Res() response: Response,
  ): Promise<void> {
    const { file, fileName, textCells } = await this.invoiceFile.execute({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      version: query.version,
    });
    if (textCells.length > 0) {
      response.setHeader('X-Invoice-Text-Cells', encodeURIComponent(textCells.join(',')));
    }
    sendDownload(response, {
      stream: Readable.from([file]),
      contentType: XLSX_CONTENT_TYPE,
      fileName,
      sizeBytes: file.length,
    });
  }

  /** ADR-063 part 5-B: the civil / installations takeoff sheets of an issued version. */
  @Get(':certificateId/sheets/:kind.xlsx')
  @UseGuards(FileRateLimitGuard)
  @RequirePermission('certificates:read')
  async takeoffSheets(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Param('kind', new ZodValidationPipe(TakeoffSheetKindSchema)) kind: TakeoffSheetKind,
    @Query(new ZodValidationPipe(TakeoffSheetsQuerySchema)) query: TakeoffSheetsQuery,
    @Res() response: Response,
  ): Promise<void> {
    const { file, fileName } = await this.sheets.execute({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      kind,
      version: query.version,
    });
    sendDownload(response, {
      stream: Readable.from([file]),
      contentType: XLSX_CONTENT_TYPE,
      fileName,
      sizeBytes: file.length,
    });
  }

  /** ADR-065 part 7-C: the materials, live on a draft and frozen on an issued version. */
  @Get(':certificateId/materials')
  @RequirePermission('certificates:read')
  @ApiOkResponse({ schema: openApiSchema(CertificateMaterialsResponseSchema) })
  materials(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Query(new ZodValidationPipe(TakeoffSheetsQuerySchema)) query: TakeoffSheetsQuery,
  ): Promise<CertificateMaterialsResponse> {
    return this.getMaterials.execute({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      version: query.version,
    });
  }

  /** ADR-065 part 7-C: the materials sheet of an issued version. */
  @Get(':certificateId/materials.xlsx')
  @UseGuards(FileRateLimitGuard)
  @RequirePermission('certificates:read')
  async materialsFile(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Query(new ZodValidationPipe(TakeoffSheetsQuerySchema)) query: TakeoffSheetsQuery,
    @Res() response: Response,
  ): Promise<void> {
    const { file, fileName } = await this.getMaterialsFile.execute({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      version: query.version,
    });
    sendDownload(response, {
      stream: Readable.from([file]),
      contentType: XLSX_CONTENT_TYPE,
      fileName,
      sizeBytes: file.length,
    });
  }

  @Post()
  @RequirePermission('certificates:write')
  @ApiOkResponse({ schema: openApiSchema(CertificateSchema) })
  create(
    @ProjectIdParam() projectId: string,
    @Body(new ZodValidationPipe(CreateCertificateRequestSchema)) body: CreateCertificateRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<Certificate> {
    return this.certificates.create({
      projectId: canonical(projectId),
      userId: actorIdOf(request),
      request: body,
    });
  }

  @Put(':certificateId/scope')
  @RequirePermission('certificates:write')
  @ApiOkResponse({ schema: openApiSchema(CertificateSchema) })
  updateScope(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Body(new ZodValidationPipe(UpdateCertificateDraftRequestSchema))
    body: UpdateCertificateDraftRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<Certificate> {
    return this.certificates.updateScope({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      userId: actorIdOf(request),
      request: body,
    });
  }

  /** ADR-097: the As-Built numbers of the boxes and رينج of its cabinets. */
  @Get(':certificateId/numbers')
  @RequirePermission('certificates:read')
  @ApiOkResponse({ schema: openApiSchema(CertificateNumbersResponseSchema) })
  numbers(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
  ): Promise<CertificateNumbersResponse> {
    return this.certificates.numbers(canonical(projectId), canonical(certificateId));
  }

  @Put(':certificateId/numbers')
  @RequirePermission('certificates:write')
  @ApiOkResponse({ schema: openApiSchema(CertificateNumbersResponseSchema) })
  saveNumbers(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Body(new ZodValidationPipe(SaveCertificateNumbersRequestSchema))
    body: SaveCertificateNumbersRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<CertificateNumbersResponse> {
    return this.certificates.saveNumbers({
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
    @Param('certificateId', UuidParamPipe) certificateId: string,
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
  @ApiOkResponse({ schema: openApiSchema(CertificateSchema) })
  issue(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Body(new ZodValidationPipe(IssueCertificateRequestSchema)) body: IssueCertificateRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<Certificate> {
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
  @ApiOkResponse({ schema: openApiSchema(CertificateSchema) })
  revise(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Body(new ZodValidationPipe(ReviseCertificateRequestSchema)) body: ReviseCertificateRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<Certificate> {
    return this.certificates.revise({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      userId: actorIdOf(request),
      request: body,
    });
  }

  @Post(':certificateId/client-approval')
  @HttpCode(200)
  @RequirePermission('certificates:write')
  @ApiOkResponse({ schema: openApiSchema(CertificateSchema) })
  approve(
    @ProjectIdParam() projectId: string,
    @Param('certificateId', UuidParamPipe) certificateId: string,
    @Body(new ZodValidationPipe(RecordClientApprovalRequestSchema))
    body: RecordClientApprovalRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<Certificate> {
    return this.certificates.recordClientApproval({
      projectId: canonical(projectId),
      certificateId: canonical(certificateId),
      userId: actorIdOf(request),
      request: body,
    });
  }
}
