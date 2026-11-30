import { Module, type Provider } from '@nestjs/common';
import type { ApiEnv } from '@ftth/shared';
import { systemClock, uuidGenerator } from '../../common/clock.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../common/object-storage.port.js';
import { PermissionGuard } from '../../common/permission.guard.js';
import { APP_ENV } from '../../config/config.module.js';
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
import type { InstalledMaterialsUnitOfWork } from './application/installed-materials.ports.js';
import {
  GetUpdateMaterialsUseCase,
  ListCabinetMaterialWarningsUseCase,
  ReviewUpdateMaterialsUseCase,
  SaveUpdateMaterialsUseCase,
} from './application/installed-materials.use-cases.js';
import type { MaterialsQueries, MaterialsUnitOfWork } from './application/ports.js';
import { DrizzleInstalledMaterialsUnitOfWork } from './infrastructure/drizzle-installed-materials.repository.js';
import {
  DrizzleMaterialsQueries,
  DrizzleMaterialsUnitOfWork,
} from './infrastructure/drizzle-materials.repository.js';
import { AdminMaterialsController } from './interface/admin-materials.controller.js';
import { InstalledMaterialsController } from './interface/installed-materials.controller.js';
import {
  INSTALLED_MATERIALS_UNIT_OF_WORK,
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
  // Part 7-B: materials installed with the recorded works.
  PermissionGuard,
  SyncRateLimitGuard,
  {
    provide: INSTALLED_MATERIALS_UNIT_OF_WORK,
    inject: [DB, APP_ENV],
    useFactory: (db: Database, env: ApiEnv) =>
      new DrizzleInstalledMaterialsUnitOfWork(db, env.SYNC_LOCK_TIMEOUT_MS),
  },
  {
    provide: GetUpdateMaterialsUseCase,
    inject: [INSTALLED_MATERIALS_UNIT_OF_WORK],
    useFactory: (uow: InstalledMaterialsUnitOfWork) => new GetUpdateMaterialsUseCase(uow),
  },
  {
    provide: SaveUpdateMaterialsUseCase,
    inject: [INSTALLED_MATERIALS_UNIT_OF_WORK],
    useFactory: (uow: InstalledMaterialsUnitOfWork) =>
      new SaveUpdateMaterialsUseCase(uow, systemClock, uuidGenerator),
  },
  {
    provide: ReviewUpdateMaterialsUseCase,
    inject: [INSTALLED_MATERIALS_UNIT_OF_WORK],
    useFactory: (uow: InstalledMaterialsUnitOfWork) =>
      new ReviewUpdateMaterialsUseCase(uow, systemClock),
  },
  {
    provide: ListCabinetMaterialWarningsUseCase,
    inject: [INSTALLED_MATERIALS_UNIT_OF_WORK],
    useFactory: (uow: InstalledMaterialsUnitOfWork) => new ListCabinetMaterialWarningsUseCase(uow),
  },
];

/** Phase 5 part 7: the materials lists and the installed materials (ADR-065). */
@Module({
  imports: [IdentityModule, ExecutionModule],
  controllers: [AdminMaterialsController, InstalledMaterialsController],
  providers,
})
export class MaterialsModule {}
