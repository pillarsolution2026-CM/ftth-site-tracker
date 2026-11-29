import { Readable } from 'node:stream';
import {
  EVENT_TYPES,
  INVOICE_TEMPLATE_MAX_BYTES,
  XLSX_CONTENT_TYPE,
  type InvoiceFileConflictReason,
  type InvoiceTemplate,
  type InvoiceTemplateResponse,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock, IdGenerator } from '../../../common/clock.js';
import { storageKeys, type ObjectStorage } from '../../../common/object-storage.port.js';
import { discardObject } from '../../../common/storage/discard-object.js';
import { extensionOf } from '../../work-orders/domain/file-signatures.js';
import { invoiceDate } from '../domain/invoice-formula.js';
import type { CertificateUnitOfWork } from './certificate.ports.js';
import type {
  InvoiceTemplateRecord,
  InvoiceTemplateRepository,
  InvoiceWorkbook,
} from './invoice-template.ports.js';

/** Event of an upload (entity `contract`, project_id NULL like every contract event). */
export const INVOICE_TEMPLATE_UPLOADED = EVENT_TYPES.contractInvoiceTemplateUploaded;

const MESSAGES: Record<InvoiceFileConflictReason, string> = {
  NOT_ISSUED: 'A draft has no invoice file',
  TEMPLATE_MISSING: 'The contract has no invoice template',
  TEMPLATE_LABELS_MISSING: 'The invoice template lacks labels',
  VERSION_NOT_FOUND: 'The certificate has no such version',
};

const conflict = (reason: InvoiceFileConflictReason, details: Record<string, unknown> = {}) =>
  new AppError('CONFLICT', MESSAGES[reason], { reason, ...details });

export function toInvoiceTemplateDto(record: InvoiceTemplateRecord): InvoiceTemplate {
  return {
    id: record.id,
    contractId: record.contractId,
    fileName: record.fileName,
    sizeBytes: record.sizeBytes,
    uploadedAt: record.uploadedAt.toISOString(),
    uploadedByName: record.uploadedByName,
    found: record.found,
    missing: record.missing,
  };
}

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

/** ADR-063 part 5-A: the admin uploads the client's empty invoice template of a contract. */
export class UploadInvoiceTemplateUseCase {
  constructor(
    private readonly templates: InvoiceTemplateRepository,
    private readonly workbook: InvoiceWorkbook,
    private readonly storage: ObjectStorage,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(input: {
    contractId: string;
    actorId: string;
    file: { fileName: string; buffer: Buffer };
  }): Promise<InvoiceTemplate> {
    const { contractId, actorId, file } = input;
    if (!(await this.templates.contractExists(contractId))) {
      throw new AppError('NOT_FOUND', 'Contract not found');
    }
    if (file.buffer.length > INVOICE_TEMPLATE_MAX_BYTES) {
      throw new AppError('FILE_TOO_LARGE', `Upload exceeds ${INVOICE_TEMPLATE_MAX_BYTES} bytes`);
    }
    if (extensionOf(file.fileName) !== 'xlsx') {
      throw new AppError(
        'UNSUPPORTED_FILE',
        'The invoice template must be an Excel workbook (.xlsx)',
        { reason: 'NOT_XLSX' },
        422,
      );
    }
    const scanned = await this.workbook.scan(file.buffer);
    const id = this.ids.next();
    const storageKey = storageKeys.contractInvoiceTemplate(contractId, id);
    const stored = await this.storage.put(storageKey, Readable.from([file.buffer]), {
      contentType: XLSX_CONTENT_TYPE,
      maxBytes: INVOICE_TEMPLATE_MAX_BYTES,
    });
    const record = {
      id,
      contractId,
      storageKey,
      fileName: file.fileName,
      sizeBytes: stored.sizeBytes,
      sha256: stored.sha256,
      found: scanned.found,
      missing: scanned.missing,
      uploadedById: actorId,
      uploadedAt: this.clock.now(),
    };
    try {
      await this.templates.insert(record);
    } catch (error) {
      await discardObject(this.storage, storageKey);
      throw error;
    }
    const saved = await this.templates.byId(id);
    if (!saved) throw new Error('invoice template vanished');
    return toInvoiceTemplateDto(saved);
  }
}

export class GetInvoiceTemplateUseCase {
  constructor(private readonly templates: InvoiceTemplateRepository) {}

  async execute(contractId: string): Promise<InvoiceTemplateResponse> {
    if (!(await this.templates.contractExists(contractId))) {
      throw new AppError('NOT_FOUND', 'Contract not found');
    }
    const current = await this.templates.current(contractId);
    return { template: current ? toInvoiceTemplateDto(current) : null };
  }
}

/**
 * The works invoice of an issued certificate version, written on the template the version was
 * issued with (or, for a version issued before templates existed, the contract's current one).
 */
export class GetInvoiceFileUseCase {
  constructor(
    private readonly certificates: CertificateUnitOfWork,
    private readonly templates: InvoiceTemplateRepository,
    private readonly workbook: InvoiceWorkbook,
    private readonly storage: ObjectStorage,
  ) {}

  async execute(input: {
    projectId: string;
    certificateId: string;
    version: number | undefined;
  }): Promise<{ file: Buffer; fileName: string; textCells: string[] }> {
    const { record, frozen } = await this.certificates.run(async (tx) => {
      const found = await tx.find(input.projectId, input.certificateId, false);
      if (!found) throw new AppError('NOT_FOUND', 'Certificate not found');
      if (found.status === 'draft') throw conflict('NOT_ISSUED');
      const version = input.version ?? found.version;
      if (version > found.version) throw conflict('VERSION_NOT_FOUND', { version });
      return { record: found, frozen: await tx.latestVersion(found.id, version) };
    });
    const ownTemplate = await this.templates.versionTemplateId(record.id, frozen.version);
    if (ownTemplate === undefined) throw conflict('VERSION_NOT_FOUND', { version: frozen.version });
    const template = ownTemplate
      ? await this.templates.byId(ownTemplate)
      : await this.templates.current(record.contractId);
    if (!template) throw conflict('TEMPLATE_MISSING');
    if (template.missing.length > 0) {
      throw conflict('TEMPLATE_LABELS_MISSING', { missing: template.missing });
    }
    const facts = await this.templates.headerFacts(record.projectId, frozen.scope.siteIds);
    if (!facts) throw new AppError('NOT_FOUND', 'The project has no work order');
    const central = [facts.central ?? '', facts.governorate ? `محافظة ${facts.governorate}` : '']
      .filter((part) => part !== '')
      .join(' - ');
    const { file, textCells } = await this.workbook.fill(
      await readAll(await this.storage.get(template.storageKey)),
      {
        invoiceNumber: String(frozen.number),
        workOrderNumber: facts.workOrderNumber,
        issueDate: invoiceDate(frozen.issueDate),
        site: facts.siteNames.join('، '),
        central,
        lines: frozen.lines,
        totals: frozen.totals,
        allowancePercent: frozen.allowancePercent,
        vatPercent: frozen.vatPercent,
      },
    );
    return {
      file,
      fileName: `certificate-${frozen.number}-v${frozen.version}.xlsx`,
      textCells,
    };
  }
}
