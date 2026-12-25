import { Module, type Provider } from '@nestjs/common';
import { systemClock, uuidGenerator } from '../../common/clock.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../common/object-storage.port.js';
import { PermissionGuard } from '../../common/permission.guard.js';
import { DB, type Database } from '../../db/db.module.js';
import { ExecutionModule } from '../execution/execution.module.js';
import { SyncRateLimitGuard } from '../execution/interface/sync-rate-limit.guard.js';
import { IdentityModule } from '../identity/identity.module.js';
import type { WorkbookReader } from '../work-orders/application/ports.js';
import { ExcelJsWorkbookReader } from '../work-orders/infrastructure/exceljs-workbook-reader.js';
import {
  GetContractMaterialsUseCase,
  GetMaterialsAdminUseCase,
  RemoveContractMaterialsUseCase,
  SetBaseMaterialUseCase,
  SetMaterialChoiceUseCase,
  UploadContractMaterialsUseCase,
} from './application/materials.use-cases.js';
import type { CabinetMaterialsQueries } from './application/installed-materials.ports.js';
import { ListCabinetMaterialWarningsUseCase } from './application/installed-materials.use-cases.js';
import type {
  CrossConnectionQueries,
  CrossConnectionWorkbook,
} from './application/cross-connection.ports.js';
import {
  GetCrossConnectionFileUseCase,
  GetCrossConnectionSheetUseCase,
  ListCrossConnectionUseCase,
} from './application/cross-connection.use-cases.js';
import type { MaterialsQueries, MaterialsUnitOfWork } from './application/ports.js';
import { DrizzleCrossConnectionQueries } from './infrastructure/drizzle-cross-connection.queries.js';
import { ExcelJsCrossConnection } from './infrastructure/exceljs-cross-connection.js';
import { DrizzleCabinetMaterialsQueries } from './infrastructure/drizzle-cabinet-materials.queries.js';
import {
  DrizzleMaterialsQueries,
  DrizzleMaterialsUnitOfWork,
} from './infrastructure/drizzle-materials.repository.js';
import { AdminMaterialsController } from './interface/admin-materials.controller.js';
import { CrossConnectionController } from './interface/cross-connection.controller.js';
import { InstalledMaterialsController } from './interface/installed-materials.controller.js';
import {
  CABINET_MATERIALS_QUERIES,
  CROSS_CONNECTION_QUERIES,
  CROSS_CONNECTION_WORKBOOK,
  MATERIALS_QUERIES,
  MATERIALS_UNIT_OF_WORK,
  MATERIALS_WORKBOOK_READER,
} from './materials.tokens.js';

const providers: Provider[] = [
  {
    provide: MATERIALS_QUERIES,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleMaterialsQueries(db),
  },
  {
    provide: MATERIALS_UNIT_OF_WORK,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleMaterialsUnitOfWork(db),
  },
  { provide: MATERIALS_WORKBOOK_READER, useValue: new ExcelJsWorkbookReader() },
  {
    provide: GetMaterialsAdminUseCase,
    inject: [MATERIALS_QUERIES],
    useFactory: (queries: MaterialsQueries) => new GetMaterialsAdminUseCase(queries),
  },
  {
    provide: SetMaterialChoiceUseCase,
    inject: [MATERIALS_UNIT_OF_WORK, GetMaterialsAdminUseCase],
    useFactory: (uow: MaterialsUnitOfWork, get: GetMaterialsAdminUseCase) =>
      new SetMaterialChoiceUseCase(uow, systemClock, get),
  },
  {
    provide: SetBaseMaterialUseCase,
    inject: [MATERIALS_UNIT_OF_WORK, GetMaterialsAdminUseCase],
    useFactory: (uow: MaterialsUnitOfWork, get: GetMaterialsAdminUseCase) =>
      new SetBaseMaterialUseCase(uow, systemClock, get),
  },
  {
    provide: GetContractMaterialsUseCase,
    inject: [MATERIALS_QUERIES],
    useFactory: (queries: MaterialsQueries) => new GetContractMaterialsUseCase(queries),
  },
  {
    provide: UploadContractMaterialsUseCase,
    inject: [
      MATERIALS_QUERIES,
      MATERIALS_UNIT_OF_WORK,
      MATERIALS_WORKBOOK_READER,
      OBJECT_STORAGE,
      GetContractMaterialsUseCase,
    ],
    useFactory: (
      queries: MaterialsQueries,
      uow: MaterialsUnitOfWork,
      reader: WorkbookReader,
      storage: ObjectStorage,
      get: GetContractMaterialsUseCase,
    ) =>
      new UploadContractMaterialsUseCase(
        queries,
        uow,
        reader,
        storage,
        systemClock,
        uuidGenerator,
        get,
      ),
  },
  {
    provide: RemoveContractMaterialsUseCase,
    inject: [MATERIALS_UNIT_OF_WORK, GetContractMaterialsUseCase],
    useFactory: (uow: MaterialsUnitOfWork, get: GetContractMaterialsUseCase) =>
      new RemoveContractMaterialsUseCase(uow, systemClock, uuidGenerator, get),
  },
  // ADR-066: the execution module writes the materials with their works lines.
  PermissionGuard,
  SyncRateLimitGuard,
  {
    provide: CABINET_MATERIALS_QUERIES,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleCabinetMaterialsQueries(db),
  },
  {
    provide: ListCabinetMaterialWarningsUseCase,
    inject: [CABINET_MATERIALS_QUERIES],
    useFactory: (queries: CabinetMaterialsQueries) =>
      new ListCabinetMaterialWarningsUseCase(queries),
  },
  // ADR-068: the cross-connection sheet of a cabinet.
  {
    provide: CROSS_CONNECTION_QUERIES,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleCrossConnectionQueries(db),
  },
  { provide: CROSS_CONNECTION_WORKBOOK, useValue: new ExcelJsCrossConnection() },
  {
    provide: ListCrossConnectionUseCase,
    inject: [CROSS_CONNECTION_QUERIES],
    useFactory: (queries: CrossConnectionQueries) => new ListCrossConnectionUseCase(queries),
  },
  {
    provide: GetCrossConnectionSheetUseCase,
    inject: [CROSS_CONNECTION_QUERIES],
    useFactory: (queries: CrossConnectionQueries) => new GetCrossConnectionSheetUseCase(queries),
  },
  {
    provide: GetCrossConnectionFileUseCase,
    inject: [CROSS_CONNECTION_QUERIES, CROSS_CONNECTION_WORKBOOK],
    useFactory: (queries: CrossConnectionQueries, workbook: CrossConnectionWorkbook) =>
      new GetCrossConnectionFileUseCase(queries, workbook),
  },
];

/** Phase 5 part 7: the materials lists and the installed materials (ADR-065). */
@Module({
  imports: [IdentityModule, ExecutionModule],
  controllers: [AdminMaterialsController, InstalledMaterialsController, CrossConnectionController],
  providers,
})
export class MaterialsModule {}
