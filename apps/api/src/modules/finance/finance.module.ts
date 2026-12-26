import { Module, type Provider } from '@nestjs/common';
import type { ApiEnv } from '@ftth/shared';
import { systemClock, uuidGenerator } from '../../common/clock.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../common/object-storage.port.js';
import { PermissionGuard } from '../../common/permission.guard.js';
import { APP_ENV } from '../../config/config.module.js';
import { DB, type Database } from '../../db/db.module.js';
import { CertificateDrawingFiles } from '../asbuilt/application/export.use-cases.js';
import { AsBuiltModule } from '../asbuilt/asbuilt.module.js';
import { ContractorsModule } from '../contractors/contractors.module.js';
import { FixedWindowRateLimiter } from '../identity/application/fixed-window-rate-limiter.js';
import { IdentityModule } from '../identity/identity.module.js';
import type {
  CertificateDocumentRepository,
  DocumentPdfConverter,
  DocumentTemplateRepository,
  WordDocuments,
} from './application/certificate-document.ports.js';
import {
  CertificateDocumentUseCases,
  GetDocumentTemplatesUseCase,
  UploadDocumentTemplateUseCase,
} from './application/certificate-document.use-cases.js';
import { CertificateDrawingUseCases } from './application/certificate-drawings.use-case.js';
import type {
  CertificateDrawings,
  CertificateUnitOfWork,
} from './application/certificate.ports.js';
import { ClientCertificateUseCases } from './application/certificate.use-cases.js';
import { ContractorCertificateFileUseCase } from './application/contractor-certificate-file.use-case.js';
import type { ContractorCertificateUnitOfWork } from './application/contractor-certificate.ports.js';
import {
  ContractorCertificateUseCases,
  ContractorOwnCertificateUseCases,
} from './application/contractor-certificate.use-cases.js';
import { GetTakeoffUseCase } from './application/get-takeoff.use-case.js';
import type {
  InvoiceTemplateRepository,
  InvoiceWorkbook,
} from './application/invoice-template.ports.js';
import {
  GetInvoiceFileUseCase,
  GetInvoiceTemplateUseCase,
  UploadInvoiceTemplateUseCase,
} from './application/invoice-template.use-cases.js';
import type { InvoicedQuantitiesPort, TakeoffQueries } from './application/ports.js';
import {
  CERTIFICATE_DOCUMENT_REPOSITORY,
  CERTIFICATE_RATE_LIMIT,
  CERTIFICATE_RATE_LIMITER,
  CERTIFICATE_UNIT_OF_WORK,
  CONTRACTOR_CERTIFICATE_UNIT_OF_WORK,
  DOCUMENT_PDF_CONVERTER,
  DOCUMENT_TEMPLATE_REPOSITORY,
  INVOICED_QUANTITIES,
  INVOICE_TEMPLATE_REPOSITORY,
  INVOICE_WORKBOOK,
  TAKEOFF_QUERIES,
  WORD_DOCUMENTS,
} from './finance.tokens.js';
import {
  DrizzleCertificateDocumentRepository,
  DrizzleDocumentTemplateRepository,
} from './infrastructure/drizzle-certificate-document.repository.js';
import {
  DrizzleContractorCertificateUnitOfWork,
  DrizzleContractorPdfRepository,
} from './infrastructure/drizzle-contractor-certificate.repository.js';
import { ExcelJsContractorCertificate } from './infrastructure/exceljs-contractor-certificate.js';
import { JsZipWordDocuments } from './infrastructure/jszip-word-documents.js';
import { SofficePdfConverter } from './infrastructure/soffice-pdf-converter.js';
import { DrizzleCertificateUnitOfWork } from './infrastructure/drizzle-certificate.repository.js';
import { DrizzleInvoicedQuantities } from './infrastructure/drizzle-invoiced-quantities.js';
import { DrizzleInvoiceTemplateRepository } from './infrastructure/drizzle-invoice-template.repository.js';
import { DrizzleTakeoffQueries } from './infrastructure/drizzle-takeoff.queries.js';
import { ExcelJsInvoiceWorkbook } from './infrastructure/exceljs-invoice-workbook.js';
import { DrizzleTakeoffSheetQueries } from './infrastructure/drizzle-takeoff-sheet.queries.js';
import { a4RowsPerPage, ExcelJsTakeoffSheets } from './infrastructure/exceljs-takeoff-sheets.js';
import {
  GetCertificateMaterialsFileUseCase,
  GetCertificateMaterialsUseCase,
} from './application/certificate-materials.use-cases.js';
import { ExcelJsCertificateMaterials } from './infrastructure/exceljs-certificate-materials.js';
import { GetTakeoffSheetsUseCase } from './application/takeoff-sheets.use-case.js';
import { AdminDocumentTemplateController } from './interface/admin-document-template.controller.js';
import { CertificateDocumentsController } from './interface/certificate-documents.controller.js';
import { AdminInvoiceTemplateController } from './interface/admin-invoice-template.controller.js';
import { CertificateDrawingsController } from './interface/certificate-drawings.controller.js';
import { CertificateRateLimitGuard } from './interface/certificate-rate-limit.guard.js';
import { CertificatesController } from './interface/certificates.controller.js';
import { ContractorCertificatesController } from './interface/contractor-certificates.controller.js';
import { ContractorOwnCertificatesController } from './interface/contractor-own-certificates.controller.js';
import { TakeoffController } from './interface/takeoff.controller.js';

const providers: Provider[] = [
  PermissionGuard,
  CertificateRateLimitGuard,
  {
    provide: CERTIFICATE_RATE_LIMITER,
    useFactory: () => new FixedWindowRateLimiter(systemClock, 60_000),
  },
  {
    provide: CERTIFICATE_RATE_LIMIT,
    inject: [APP_ENV],
    useFactory: (env: ApiEnv) => env.SYNC_RATE_LIMIT,
  },
  {
    provide: TAKEOFF_QUERIES,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleTakeoffQueries(db),
  },
  // ADR-063 part 4: the issued client certificates (latest version of each).
  {
    provide: INVOICED_QUANTITIES,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleInvoicedQuantities(db),
  },
  {
    provide: GetTakeoffUseCase,
    inject: [TAKEOFF_QUERIES, INVOICED_QUANTITIES],
    useFactory: (queries: TakeoffQueries, invoiced: InvoicedQuantitiesPort) =>
      new GetTakeoffUseCase(queries, invoiced),
  },
  {
    provide: CERTIFICATE_UNIT_OF_WORK,
    inject: [DB, APP_ENV],
    // The line review's per-project lock and timeout (ADR-063: decisions and certificates).
    useFactory: (db: Database, env: ApiEnv) =>
      new DrizzleCertificateUnitOfWork(db, env.SYNC_LOCK_TIMEOUT_MS),
  },
  {
    provide: ClientCertificateUseCases,
    inject: [CERTIFICATE_UNIT_OF_WORK, CertificateDrawingFiles],
    useFactory: (uow: CertificateUnitOfWork, drawings: CertificateDrawings) =>
      new ClientCertificateUseCases(uow, systemClock, uuidGenerator, drawings),
  },
  // ADR-097: the DXF drawings an issued version froze.
  {
    provide: CertificateDrawingUseCases,
    inject: [CERTIFICATE_UNIT_OF_WORK, CertificateDrawingFiles],
    useFactory: (uow: CertificateUnitOfWork, drawings: CertificateDrawings) =>
      new CertificateDrawingUseCases(uow, drawings),
  },
  // ADR-063 part 5-A: the client's invoice template and the invoice file.
  {
    provide: INVOICE_TEMPLATE_REPOSITORY,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleInvoiceTemplateRepository(db),
  },
  { provide: INVOICE_WORKBOOK, useValue: new ExcelJsInvoiceWorkbook() },
  {
    provide: UploadInvoiceTemplateUseCase,
    inject: [INVOICE_TEMPLATE_REPOSITORY, INVOICE_WORKBOOK, OBJECT_STORAGE],
    useFactory: (
      templates: InvoiceTemplateRepository,
      workbook: InvoiceWorkbook,
      storage: ObjectStorage,
    ) => new UploadInvoiceTemplateUseCase(templates, workbook, storage, systemClock, uuidGenerator),
  },
  {
    provide: GetInvoiceTemplateUseCase,
    inject: [INVOICE_TEMPLATE_REPOSITORY],
    useFactory: (templates: InvoiceTemplateRepository) => new GetInvoiceTemplateUseCase(templates),
  },
  {
    provide: GetInvoiceFileUseCase,
    inject: [
      CERTIFICATE_UNIT_OF_WORK,
      INVOICE_TEMPLATE_REPOSITORY,
      INVOICE_WORKBOOK,
      OBJECT_STORAGE,
    ],
    useFactory: (
      uow: CertificateUnitOfWork,
      templates: InvoiceTemplateRepository,
      workbook: InvoiceWorkbook,
      storage: ObjectStorage,
    ) => new GetInvoiceFileUseCase(uow, templates, workbook, storage),
  },
  // ADR-063 part 5-B: the civil / installations takeoff sheets.
  {
    provide: GetTakeoffSheetsUseCase,
    inject: [CERTIFICATE_UNIT_OF_WORK, DB],
    useFactory: (uow: CertificateUnitOfWork, db: Database) =>
      new GetTakeoffSheetsUseCase(
        uow,
        new DrizzleTakeoffSheetQueries(db),
        new ExcelJsTakeoffSheets(),
        a4RowsPerPage,
      ),
  },
  // ADR-065 part 7-C: the certificate's materials and their sheet.
  {
    provide: GetCertificateMaterialsUseCase,
    inject: [CERTIFICATE_UNIT_OF_WORK],
    useFactory: (uow: CertificateUnitOfWork) => new GetCertificateMaterialsUseCase(uow),
  },
  {
    provide: GetCertificateMaterialsFileUseCase,
    inject: [CERTIFICATE_UNIT_OF_WORK],
    useFactory: (uow: CertificateUnitOfWork) =>
      new GetCertificateMaterialsFileUseCase(uow, new ExcelJsCertificateMaterials()),
  },
  // ADR-064 part 5-C: Word documents of a certificate and their frozen PDFs.
  {
    provide: DOCUMENT_TEMPLATE_REPOSITORY,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleDocumentTemplateRepository(db),
  },
  {
    provide: CERTIFICATE_DOCUMENT_REPOSITORY,
    inject: [DB],
    useFactory: (db: Database) => new DrizzleCertificateDocumentRepository(db),
  },
  { provide: WORD_DOCUMENTS, useValue: new JsZipWordDocuments() },
  {
    provide: DOCUMENT_PDF_CONVERTER,
    // The LibreOffice binary: SOFFICE_PATH, else `soffice` on the PATH.
    useFactory: () => new SofficePdfConverter(process.env['SOFFICE_PATH'] || 'soffice'),
  },
  {
    provide: UploadDocumentTemplateUseCase,
    inject: [DOCUMENT_TEMPLATE_REPOSITORY, WORD_DOCUMENTS, OBJECT_STORAGE],
    useFactory: (
      templates: DocumentTemplateRepository,
      words: WordDocuments,
      storage: ObjectStorage,
    ) => new UploadDocumentTemplateUseCase(templates, words, storage, systemClock, uuidGenerator),
  },
  {
    provide: GetDocumentTemplatesUseCase,
    inject: [DOCUMENT_TEMPLATE_REPOSITORY],
    useFactory: (templates: DocumentTemplateRepository) =>
      new GetDocumentTemplatesUseCase(templates),
  },
  {
    provide: CertificateDocumentUseCases,
    inject: [
      CERTIFICATE_UNIT_OF_WORK,
      DOCUMENT_TEMPLATE_REPOSITORY,
      CERTIFICATE_DOCUMENT_REPOSITORY,
      WORD_DOCUMENTS,
      DOCUMENT_PDF_CONVERTER,
      OBJECT_STORAGE,
    ],
    useFactory: (
      uow: CertificateUnitOfWork,
      templates: DocumentTemplateRepository,
      files: CertificateDocumentRepository,
      words: WordDocuments,
      converter: DocumentPdfConverter,
      storage: ObjectStorage,
    ) =>
      new CertificateDocumentUseCases(
        uow,
        templates,
        files,
        words,
        converter,
        storage,
        systemClock,
        uuidGenerator,
      ),
  },
  // ADR-063 part 6: contractor certificates (same per-project lock), their Excel and stored PDF.
  {
    provide: CONTRACTOR_CERTIFICATE_UNIT_OF_WORK,
    inject: [DB, APP_ENV],
    useFactory: (db: Database, env: ApiEnv) =>
      new DrizzleContractorCertificateUnitOfWork(db, env.SYNC_LOCK_TIMEOUT_MS),
  },
  {
    provide: ContractorCertificateUseCases,
    inject: [CONTRACTOR_CERTIFICATE_UNIT_OF_WORK],
    useFactory: (uow: ContractorCertificateUnitOfWork) =>
      new ContractorCertificateUseCases(uow, systemClock, uuidGenerator),
  },
  {
    provide: ContractorOwnCertificateUseCases,
    inject: [CONTRACTOR_CERTIFICATE_UNIT_OF_WORK],
    useFactory: (uow: ContractorCertificateUnitOfWork) => new ContractorOwnCertificateUseCases(uow),
  },
  {
    provide: ContractorCertificateFileUseCase,
    inject: [CONTRACTOR_CERTIFICATE_UNIT_OF_WORK, DOCUMENT_PDF_CONVERTER, DB, OBJECT_STORAGE],
    useFactory: (
      uow: ContractorCertificateUnitOfWork,
      converter: DocumentPdfConverter,
      db: Database,
      storage: ObjectStorage,
    ) =>
      new ContractorCertificateFileUseCase(
        uow,
        new ExcelJsContractorCertificate(),
        converter,
        new DrizzleContractorPdfRepository(db),
        storage,
        systemClock,
        uuidGenerator,
      ),
  },
];

/** Phase 5: takeoff, client and contractor certificates, and invoices (ADR-063). */
@Module({
  imports: [IdentityModule, ContractorsModule, AsBuiltModule],
  controllers: [
    TakeoffController,
    CertificatesController,
    CertificateDocumentsController,
    CertificateDrawingsController,
    ContractorCertificatesController,
    ContractorOwnCertificatesController,
    AdminInvoiceTemplateController,
    AdminDocumentTemplateController,
  ],
  providers,
})
export class FinanceModule {}
