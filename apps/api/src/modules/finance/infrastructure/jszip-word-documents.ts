import type { CertificateDocumentLabel } from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import { NotDocxError, readSafeDocx } from '../../../common/docx/safe-docx.js';
import { UnsafeFileError, writeStoredZip } from '../../../common/xlsx/safe-zip.js';
import type { WordDocuments } from '../application/certificate-document.ports.js';
import {
  fillPartXml,
  unionLabels,
  WordPartTooComplexError,
  type DocumentValues,
} from '../domain/word-document.js';

/** Parts that hold document text where the labels may be: the body, headers and footers. */
const TEXT_PART = /^word\/(document|header\d*|footer\d*)\.xml$/;

const notDocx = () =>
  new AppError('VALIDATION_FAILED', 'The file must be a Word document (.docx)', {
    reason: 'NOT_DOCX',
  });

/** The existing error shape (400 VALIDATION_FAILED); `details.reason` tells which refusal. */
function refusal(error: unknown): AppError {
  if (error instanceof UnsafeFileError) {
    return new AppError('VALIDATION_FAILED', error.message, { reason: error.reason });
  }
  if (error instanceof WordPartTooComplexError) {
    return new AppError('VALIDATION_FAILED', error.message, { reason: 'FILE_TOO_COMPLEX' });
  }
  return notDocx();
}

/** The checked entries of a .docx (see readSafeDocx); the external template link is removed. */
async function open(file: Buffer): Promise<Map<string, Buffer>> {
  try {
    return await readSafeDocx(file);
  } catch (error) {
    if (error instanceof NotDocxError) throw notDocx();
    throw refusal(error);
  }
}

const textParts = (files: Map<string, Buffer>): string[] =>
  [...files.keys()].filter((name) => TEXT_PART.test(name)).sort();

/**
 * A copy of the file that is safe to hand to another program (LibreOffice): checked again, the
 * external template link removed, repacked from exactly the entries that were checked.
 */
export async function cleanDocxCopy(file: Buffer): Promise<Buffer> {
  return writeStoredZip(await open(file));
}

/** Zip adapter of the Word side (ADR-064, ADR-069). */
export class JsZipWordDocuments implements WordDocuments {
  async inspect(file: Buffer): Promise<CertificateDocumentLabel[]> {
    const files = await open(file);
    const found: CertificateDocumentLabel[][] = [];
    try {
      for (const name of textParts(files)) {
        found.push(fillPartXml((files.get(name) as Buffer).toString('utf8'), {}).found);
      }
    } catch (error) {
      throw refusal(error);
    }
    return unionLabels(found);
  }

  async fill(template: Buffer, values: DocumentValues): Promise<Buffer> {
    const files = await open(template);
    try {
      for (const name of textParts(files)) {
        const xml = (files.get(name) as Buffer).toString('utf8');
        const filled = fillPartXml(xml, values);
        if (filled.xml !== xml) files.set(name, Buffer.from(filled.xml, 'utf8'));
      }
    } catch (error) {
      throw refusal(error);
    }
    return writeStoredZip(files, 'DEFLATE');
  }
}
