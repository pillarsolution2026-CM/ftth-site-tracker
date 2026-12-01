import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { ConfigModule } from './config/config.module.js';
import { DbModule } from './db/db.module.js';
import { HealthController } from './health/health.controller.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { ProjectsModule } from './modules/projects/projects.module.js';
import { ContractsModule } from './modules/contracts/contracts.module.js';
import { ContractorsModule } from './modules/contractors/contractors.module.js';
import { CadModule } from './modules/cad/cad.module.js';
import { AsBuiltModule } from './modules/asbuilt/asbuilt.module.js';
import { ExecutionModule } from './modules/execution/execution.module.js';
import { WorkOrdersModule } from './modules/work-orders/work-orders.module.js';
import { FinanceModule } from './modules/finance/finance.module.js';
import { MaterialsModule } from './modules/materials/materials.module.js';
import { FileRateLimitModule } from './modules/identity/file-rate-limit.module.js';
import { StorageModule } from './common/storage/storage.module.js';

@Module({
  imports: [
    ConfigModule,
    DbModule,
    StorageModule,
    FileRateLimitModule,
    AdminModule,
    IdentityModule,
    ProjectsModule,
    WorkOrdersModule,
    ContractsModule,
    ContractorsModule,
    CadModule,
    ExecutionModule,
    AsBuiltModule,
    FinanceModule,
    MaterialsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
