import { Readable } from 'node:stream';
import {
  CERTIFICATE_DOCUMENT_MAX_BYTES,
  CertificateDocumentTypeSchema,
  formatDocumentTotal,
  type CertificateDocumentConflictReason,
  type CertificateDocumentStatus,
  type CertificateDocumentTemplate,
  type CertificateDocumentTemplatesResponse,
  type CertificateDocumentType,
  type CertificateDocumentsResponse,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock, IdGenerator } from '../../../common/clock.js';
import { storageKeys, type ObjectStorage } from '../../../common/object-storage.port.js';
import { discardObject } from '../../../common/storage/discard-object.js';
import { extensionOf } from '../../work-orders/domain/file-signatures.js';
import { documentFileName, documentValues, missingLabels } from '../domain/word-document.js';
import type {
  CertificateDocumentRepository,
  DocumentFileRecord,
  DocumentPdfConverter,
  DocumentTemplateRecord,
  DocumentTemplateRepository,
  WordDocuments,
} from './certificate-document.ports.js';
import type { CertificateUnitOfWork, FrozenVersion } from './certificate.ports.js';

export const DOCX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const PDF_CONTENT_TYPE = 'application/pdf';
/** A PDF of a few pages stays far below this; it only guards the storage write. */
const PDF_MAX_BYTES = 50 * 1024 * 1024;

const MESSAGES: Record<CertificateDocumentConflictReason, string> = {
  NOT_ISSUED: 'A draft has no documents',
  VERSION_NOT_FOUND: 'The certificate has no such version',
  DOCUMENT_TEMPLATE_MISSING: 'The contract has no Word template of this document',
  DOCUMENT_TEMPLATE_LABELS_MISSING: 'The Word template lacks labels',
  PDF_MISSING: 'No PDF has been made yet',
};

const conflict = (
  reason: CertificateDocumentConflictReason,
  details: Record<string, unknown> = {},
) => new AppError('CONFLICT', MESSAGES[reason], { reason, ...details });

const notDocx = () =>
  new AppError('VALIDATION_FAILED', 'The file must be a Word document (.docx)', {
    reason: 'NOT_DOCX',
  });

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

export function toDocumentTemplateDto(record: DocumentTemplateRecord): CertificateDocumentTemplate {
  return {
    id: record.id,
    contractId: record.contractId,
    type: record.type,
    fileName: record.fileName,
    sizeBytes: record.sizeBytes,
    uploadedAt: record.uploadedAt.toISOString(),
    uploadedByName: record.uploadedByName,
    found: record.found,
    missing: record.missing,
  };
}

/** ADR-064: the admin uploads the Word template of a document type of a contract. */
export class UploadDocumentTemplateUseCase {
  constructor(
    private readonly templates: DocumentTemplateRepository,
    private readonly words: WordDocuments,
    private readonly storage: ObjectStorage,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(input: {
    contractId: string;
    type: CertificateDocumentType;
    actorId: string;
    file: { fileName: string; buffer: Buffer };
  }): Promise<CertificateDocumentTemplate> {
    const { contractId, type, actorId, file } = input;
    if (!(await this.templates.contractExists(contractId))) {
      throw new AppError('NOT_FOUND', 'Contract not found');
    }
    if (file.buffer.length > CERTIFICATE_DOCUMENT_MAX_BYTES) {
      throw new AppError(
        'FILE_TOO_LARGE',
        `Upload exceeds ${CERTIFICATE_DOCUMENT_MAX_BYTES} bytes`,
      );
    }
    if (extensionOf(file.fileName) !== 'docx') throw notDocx();
    const found = await this.words.inspect(file.buffer);
    const id = this.ids.next();
    const storageKey = storageKeys.contractDocumentTemplate(
      contractId,
      type === 'sectorLetter' ? 'sector-letter' : type,
      id,
    );
    const stored = await this.storage.put(storageKey, Readable.from([file.buffer]), {
      contentType: DOCX_CONTENT_TYPE,
      maxBytes: CERTIFICATE_DOCUMENT_MAX_BYTES,
    });
    try {
      await this.templates.insert({
        id,
        contractId,
        type,
        storageKey,
        fileName: file.fileName,
        sizeBytes: stored.sizeBytes,
        sha256: stored.sha256,
        found,
        missing: missingLabels(type, found),
        uploadedById: actorId,
        uploadedAt: this.clock.now(),
      });
    } catch (error) {
      await discardObject(this.storage, storageKey);
      throw error;
    }
    const saved = await this.templates.byId(id);
    if (!saved) throw new Error('document template vanished');
    return toDocumentTemplateDto(saved);
  }
}

export class GetDocumentTemplatesUseCase {
  constructor(private readonly templates: DocumentTemplateRepository) {}

  async execute(contractId: string): Promise<CertificateDocumentTemplatesResponse> {
    if (!(await this.templates.contractExists(contractId))) {
      throw new AppError('NOT_FOUND', 'Contract not found');
    }
    const [warranty, sectorLetter, handover] = await Promise.all(
      CertificateDocumentTypeSchema.options.map((type) => this.templates.current(contractId, type)),
    );
    const dto = (record: DocumentTemplateRecord | null | undefined) =>
      record ? toDocumentTemplateDto(record) : null;
    return {
      templates: {
        warranty: dto(warranty),
        sectorLetter: dto(sectorLetter),
        handover: dto(handover),
      },
    };
  }
}

interface IssuedVersion {
  projectId: string;
  certificateId: string;
  contractId: string;
  frozen: FrozenVersion;
}

interface VersionRef {
  projectId: string;
  certificateId: string;
  version: number | undefined;
}

/** The documents of an issued certificate version: Word, edited Word, frozen PDF (ADR-064). */
export class CertificateDocumentUseCases {
  constructor(
    private readonly certificates: CertificateUnitOfWork,
    private readonly templates: DocumentTemplateRepository,
    private readonly files: CertificateDocumentRepository,
    private readonly words: WordDocuments,
    private readonly converter: DocumentPdfConverter,
    private readonly storage: ObjectStorage,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  private resolve(input: VersionRef): Promise<IssuedVersion> {
    return this.certificates.run(async (tx) => {
      const found = await tx.find(input.projectId, input.certificateId, false);
      if (!found) throw new AppError('NOT_FOUND', 'Certificate not found');
      if (found.status === 'draft') throw conflict('NOT_ISSUED');
      const version = input.version ?? found.version;
      if (version > found.version) throw conflict('VERSION_NOT_FOUND', { version });
      return {
        projectId: found.projectId,
        certificateId: found.id,
        contractId: found.contractId,
        frozen: await tx.latestVersion(found.id, version),
      };
    });
  }

  /** The version's own template, else (none pinned) the contract's current one. */
  private async templateOf(
    issued: IssuedVersion,
    type: CertificateDocumentType,
  ): Promise<DocumentTemplateRecord | null> {
    return (
      (await this.templates.ofVersion(issued.certificateId, issued.frozen.version, type)) ??
      (await this.templates.current(issued.contractId, type))
    );
  }

  private statusOf(
    type: CertificateDocumentType,
    template: DocumentTemplateRecord | null,
    files: readonly DocumentFileRecord[],
  ): CertificateDocumentStatus {
    const edited = files.find((f) => f.type === type && f.kind === 'edited');
    const pdf = files.find((f) => f.type === type && f.kind === 'pdf');
    return {
      type,
      templateReady: template !== null && template.missing.length === 0,
      templateMissing: template?.missing ?? [],
      edited: edited
        ? {
            fileName: edited.fileName,
            uploadedAt: edited.createdAt.toISOString(),
            uploadedByName: edited.createdByName,
          }
        : null,
      pdf: pdf
        ? {
            createdAt: pdf.createdAt.toISOString(),
            createdByName: pdf.createdByName,
            fromEdited: pdf.fromEdited ?? false,
            sha256: pdf.sha256,
          }
        : null,
    };
  }

  private async status(
    issued: IssuedVersion,
    type: CertificateDocumentType,
  ): Promise<CertificateDocumentStatus> {
    const files = await this.files.latestFiles(issued.certificateId, issued.frozen.version);
    return this.statusOf(type, await this.templateOf(issued, type), files);
  }

  async list(input: VersionRef): Promise<CertificateDocumentsResponse> {
    const issued = await this.resolve(input);
    const files = await this.files.latestFiles(issued.certificateId, issued.frozen.version);
    const documents = await Promise.all(
      CertificateDocumentTypeSchema.options.map(async (type) =>
        this.statusOf(type, await this.templateOf(issued, type), files),
      ),
    );
    return { version: issued.frozen.version, documents };
  }

  /** The Word to download or to freeze: the latest edited upload, else the system's filled one. */
  private async currentWord(
    issued: IssuedVersion,
    type: CertificateDocumentType,
  ): Promise<{ file: Buffer; fromEdited: boolean; templateId: string | null }> {
    const edited = await this.files.latest(
      issued.certificateId,
      issued.frozen.version,
      type,
      'edited',
    );
    if (edited) {
      return {
        file: await readAll(await this.storage.get(edited.storageKey)),
        fromEdited: true,
        templateId: null,
      };
    }
    const template = await this.templateOf(issued, type);
    if (!template) throw conflict('DOCUMENT_TEMPLATE_MISSING');
    if (template.missing.length > 0) {
      throw conflict('DOCUMENT_TEMPLATE_LABELS_MISSING', { missing: template.missing });
    }
    const { header } = issued.frozen;
    const file = await this.words.fill(
      await readAll(await this.storage.get(template.storageKey)),
      documentValues({
        certificateNumber: issued.frozen.number,
        workOrderNumber: header.workOrderNumber,
        central: header.central,
        governorate: header.governorate,
        siteNames: header.sites.map((site) => site.name),
        totalBeforeVat: issued.frozen.totals.totalBeforeVat,
        formatTotal: formatDocumentTotal,
      }),
    );
    return { file, fromEdited: false, templateId: template.id };
  }

  async word(
    input: VersionRef & { type: CertificateDocumentType },
  ): Promise<{ file: Buffer; fileName: string }> {
    const issued = await this.resolve(input);
    const { file } = await this.currentWord(issued, input.type);
    return { file, fileName: documentFileName(input.type, issued.frozen.number, 'docx') };
  }

  async uploadEdited(
    input: VersionRef & {
      type: CertificateDocumentType;
      actorId: string;
      file: { fileName: string; buffer: Buffer };
    },
  ): Promise<CertificateDocumentStatus> {
    const issued = await this.resolve(input);
    const { file } = input;
    if (file.buffer.length > CERTIFICATE_DOCUMENT_MAX_BYTES) {
      throw new AppError(
        'FILE_TOO_LARGE',
        `Upload exceeds ${CERTIFICATE_DOCUMENT_MAX_BYTES} bytes`,
      );
    }
    if (extensionOf(file.fileName) !== 'docx') throw notDocx();
    await this.words.inspect(file.buffer); // NOT_DOCX when it is not a readable Word file
    const id = this.ids.next();
    const storageKey = storageKeys.certificateDocumentFile(
      issued.projectId,
      issued.certificateId,
      id,
      'docx',
    );
    const stored = await this.storage.put(storageKey, Readable.from([file.buffer]), {
      contentType: DOCX_CONTENT_TYPE,
      maxBytes: CERTIFICATE_DOCUMENT_MAX_BYTES,
    });
    try {
      await this.files.insert({
        id,
        projectId: issued.projectId,
        certificateId: issued.certificateId,
        version: issued.frozen.version,
        type: input.type,
        kind: 'edited',
        storageKey,
        fileName: file.fileName,
        sizeBytes: stored.sizeBytes,
        sha256: stored.sha256,
        fromEdited: null,
        templateId: null,
        createdById: input.actorId,
        createdAt: this.clock.now(),
      });
    } catch (error) {
      await discardObject(this.storage, storageKey);
      throw error;
    }
    return this.status(issued, input.type);
  }

  /** Freezes a PDF from the current Word (the edited upload when present). */
  async freezePdf(
    input: VersionRef & { type: CertificateDocumentType; actorId: string },
  ): Promise<CertificateDocumentStatus> {
    const issued = await this.resolve(input);
    const word = await this.currentWord(issued, input.type);
    const pdf = await this.converter.toPdf(word.file);
    const id = this.ids.next();
    const storageKey = storageKeys.certificateDocumentFile(
      issued.projectId,
      issued.certificateId,
      id,
      'pdf',
    );
    const stored = await this.storage.put(storageKey, Readable.from([pdf]), {
      contentType: PDF_CONTENT_TYPE,
      maxBytes: PDF_MAX_BYTES,
    });
    try {
      await this.files.insert({
        id,
        projectId: issued.projectId,
        certificateId: issued.certificateId,
        version: issued.frozen.version,
        type: input.type,
        kind: 'pdf',
        storageKey,
        fileName: documentFileName(input.type, issued.frozen.number, 'pdf'),
        sizeBytes: stored.sizeBytes,
        sha256: stored.sha256,
        fromEdited: word.fromEdited,
        templateId: word.templateId,
        createdById: input.actorId,
        createdAt: this.clock.now(),
      });
    } catch (error) {
      await discardObject(this.storage, storageKey);
      throw error;
    }
    return this.status(issued, input.type);
  }

  async pdf(
    input: VersionRef & { type: CertificateDocumentType },
  ): Promise<{ stream: Readable; fileName: string; sizeBytes: number }> {
    const issued = await this.resolve(input);
    const latest = await this.files.latest(
      issued.certificateId,
      issued.frozen.version,
      input.type,
      'pdf',
    );
    if (!latest) throw conflict('PDF_MISSING');
    return {
      stream: await this.storage.get(latest.storageKey),
      fileName: documentFileName(input.type, issued.frozen.number, 'pdf'),
      sizeBytes: latest.sizeBytes,
    };
  }
}
