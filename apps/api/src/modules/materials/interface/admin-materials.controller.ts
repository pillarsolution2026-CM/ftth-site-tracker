import { FileRateLimitGuard } from '../../identity/interface/file-rate-limit.guard.js';
import { Body, Controller, Delete, Get, Inject, Param, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  ContractMaterialsResponseSchema,
  MATERIALS_SHEET_MAX_BYTES,
  MaterialsAdminResponseSchema,
  SetBaseMaterialRequestSchema,
  SetMaterialChoiceRequestSchema,
  type ContractMaterialsResponse,
  type MaterialsAdminResponse,
  type SetBaseMaterialRequest,
  type SetMaterialChoiceRequest,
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
  GetContractMaterialsUseCase,
  GetMaterialsAdminUseCase,
  RemoveContractMaterialsUseCase,
  SetBaseMaterialUseCase,
  SetMaterialChoiceUseCase,
  UploadContractMaterialsUseCase,
} from '../application/materials.use-cases.js';

/** ADR-065: the materials lists (platform admin only). */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class AdminMaterialsController {
  constructor(
    @Inject(GetMaterialsAdminUseCase) private readonly getAll: GetMaterialsAdminUseCase,
    @Inject(SetMaterialChoiceUseCase) private readonly setChoice: SetMaterialChoiceUseCase,
    @Inject(SetBaseMaterialUseCase) private readonly setBase: SetBaseMaterialUseCase,
    @Inject(GetContractMaterialsUseCase) private readonly getContract: GetContractMaterialsUseCase,
    @Inject(UploadContractMaterialsUseCase)
    private readonly upload: UploadContractMaterialsUseCase,
    @Inject(RemoveContractMaterialsUseCase)
    private readonly remove: RemoveContractMaterialsUseCase,
  ) {}

  @Get('materials')
  @ApiOkResponse({ schema: openApiSchema(MaterialsAdminResponseSchema) })
  list(): Promise<MaterialsAdminResponse> {
    return this.getAll.execute();
  }

  @Put('materials/choice')
  @ApiOkResponse({ schema: openApiSchema(MaterialsAdminResponseSchema) })
  choice(
    @Body(new ZodValidationPipe(SetMaterialChoiceRequestSchema)) body: SetMaterialChoiceRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<MaterialsAdminResponse> {
    return this.setChoice.execute({ actorId: actorIdOf(request), request: body });
  }

  @Put('materials/base')
  @ApiOkResponse({ schema: openApiSchema(MaterialsAdminResponseSchema) })
  base(
    @Body(new ZodValidationPipe(SetBaseMaterialRequestSchema)) body: SetBaseMaterialRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<MaterialsAdminResponse> {
    return this.setBase.execute({ actorId: actorIdOf(request), request: body });
  }

  @Get('contracts/:contractId/materials')
  @ApiOkResponse({ schema: openApiSchema(ContractMaterialsResponseSchema) })
  contract(
    @Param('contractId', UuidParamPipe) contractId: string,
  ): Promise<ContractMaterialsResponse> {
    return this.getContract.execute(contractId.toLowerCase());
  }

  @Put('contracts/:contractId/materials/sheet')
  @UseGuards(FileRateLimitGuard)
  @ApiConsumes('multipart/form-data')
  @ApiOkResponse({ schema: openApiSchema(ContractMaterialsResponseSchema) })
  async putSheet(
    @Param('contractId', UuidParamPipe) contractId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<ContractMaterialsResponse> {
    const { file } = await receiveBufferedFile(request, MATERIALS_SHEET_MAX_BYTES);
    return this.upload.execute({
      contractId: contractId.toLowerCase(),
      actorId: actorIdOf(request),
      file: { fileName: file.fileName, buffer: file.buffer },
    });
  }

  @Delete('contracts/:contractId/materials/sheet')
  @ApiOkResponse({ schema: openApiSchema(ContractMaterialsResponseSchema) })
  deleteSheet(
    @Param('contractId', UuidParamPipe) contractId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<ContractMaterialsResponse> {
    return this.remove.execute({
      contractId: contractId.toLowerCase(),
      actorId: actorIdOf(request),
    });
  }
}
