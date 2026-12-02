import { Readable } from 'node:stream';
import { verifiedStream } from '../../../common/storage/read-verified.js';
import {
  contractorCertificateFileName,
  XLSX_CONTENT_TYPE,
  type ContractorCertificateFileFormat,
} from '@ftth/shared';
import type { Clock, IdGenerator } from '../../../common/clock.js';
import { storageKeys, type ObjectStorage } from '../../../common/object-storage.port.js';
import { discardObject } from '../../../common/storage/discard-object.js';
import type { DocumentPdfConverter } from './certificate-document.ports.js';
import { PDF_CONTENT_TYPE } from './certificate-document.use-cases.js';
import type {
  ContractorCertificateRecord,
  ContractorCertificateUnitOfWork,
  ContractorCertificateWorkbook,
  ContractorPdfRecord,
  ContractorPdfRepository,
  FrozenContractorVersion,
} from './contractor-certificate.ports.js';
import {
  contractorCertificateNotFound,
  contractorConflict,
} from './contractor-certificate.use-cases.js';

/** A PDF of a few pages stays far below this; it only guards the storage write. */
const PDF_MAX_BYTES = 50 * 1024 * 1024;

export interface ContractorCertificateFile {
  stream: Readable;
  contentType: string;
  fileName: string;
  sizeBytes: number;
}

interface IssuedVersion {
  record: ContractorCertificateRecord;
  frozen: FrozenContractorVersion;
}

/**
 * The Excel and the PDF of an issued version, made from its frozen rows. The PDF is made once per
 * version and then served as stored.
 */
export class ContractorCertificateFileUseCase {
  /** Conversions running in this process: asking again for the same version waits for them. */
  private readonly making = new Map<string, Promise<ContractorPdfRecord>>();

  constructor(
    private readonly uow: ContractorCertificateUnitOfWork,
    private readonly workbook: ContractorCertificateWorkbook,
    private readonly converter: DocumentPdfConverter,
    private readonly pdfs: ContractorPdfRepository,
    private readonly storage: ObjectStorage,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** The PM's / admin's file: any frozen version, the latest by default. */
  async forProject(input: {
    projectId: string;
    certificateId: string;
    version: number | undefined;
    format: ContractorCertificateFileFormat;
    actorId: string;
  }): Promise<ContractorCertificateFile> {
    const issued = await this.uow.run(async (tx) => {
      const record = await tx.find(input.projectId, input.certificateId, false);
      if (!record) throw contractorCertificateNotFound();
      if (record.status === 'draft') throw contractorConflict('NOT_ISSUED');
      const version = input.version ?? record.version;
      if (version > record.version) throw contractorConflict('VERSION_NOT_FOUND', { version });
      return { record, frozen: await tx.frozenVersion(record.id, version) };
    });
    return this.file(issued, input.format, input.actorId);
  }

  /** The contractor's own file: his issued certificates, the latest version only. */
  async forContractor(input: {
    contractorId: string;
    certificateId: string;
    format: ContractorCertificateFileFormat;
    actorId: string;
  }): Promise<ContractorCertificateFile> {
    const issued = await this.uow.run(async (tx) => {
      const record = await tx.findIssuedOf(input.contractorId, input.certificateId);
      if (!record) throw contractorCertificateNotFound();
      return { record, frozen: await tx.frozenVersion(record.id, record.version) };
    });
    return this.file(issued, input.format, input.actorId);
  }

  private async file(
    issued: IssuedVersion,
    format: ContractorCertificateFileFormat,
    actorId: string,
  ): Promise<ContractorCertificateFile> {
    const { frozen } = issued;
    const fileName = contractorCertificateFileName(frozen.number, frozen.version, format);
    if (format === 'xlsx') {
      const file = await this.workbook.write(frozen);
      return {
        stream: Readable.from([file]),
        contentType: XLSX_CONTENT_TYPE,
        fileName,
        sizeBytes: file.length,
      };
    }
    const pdf =
      (await this.pdfs.find(issued.record.id, frozen.version)) ??
      (await this.makeOnce(issued, actorId));
    return {
      stream: await verifiedStream(this.storage, pdf),
      contentType: PDF_CONTENT_TYPE,
      fileName,
      sizeBytes: pdf.sizeBytes,
    };
  }

  private makeOnce(issued: IssuedVersion, actorId: string): Promise<ContractorPdfRecord> {
    const key = `${issued.record.id}:${issued.frozen.version}`;
    const running = this.making.get(key);
    if (running) return running;
    const made = this.make(issued, actorId).finally(() => this.making.delete(key));
    this.making.set(key, made);
    return made;
  }

  private async make(
    { record, frozen }: IssuedVersion,
    actorId: string,
  ): Promise<ContractorPdfRecord> {
    const pdf = await this.converter.toPdf(await this.workbook.write(frozen), 'xlsx');
    const storageKey = storageKeys.contractorCertificatePdf(
      record.projectId,
      record.id,
      frozen.version,
      this.ids.next(),
    );
    const stored = await this.storage.put(storageKey, Readable.from([pdf]), {
      contentType: PDF_CONTENT_TYPE,
      maxBytes: PDF_MAX_BYTES,
    });
    const made: ContractorPdfRecord = {
      certificateId: record.id,
      version: frozen.version,
      storageKey,
      sizeBytes: stored.sizeBytes,
      sha256: stored.sha256,
      createdById: actorId,
      createdAt: this.clock.now(),
    };
    let inserted = false;
    try {
      inserted = await this.pdfs.insert(made, {
        projectId: record.projectId,
        number: frozen.number,
      });
    } finally {
      if (!inserted) await discardObject(this.storage, storageKey);
    }
    if (inserted) return made;
    // Another process made it meanwhile: the stored one is the version's PDF.
    const winner = await this.pdfs.find(record.id, frozen.version);
    if (!winner) throw new Error('contractor certificate PDF vanished');
    return winner;
  }
}
