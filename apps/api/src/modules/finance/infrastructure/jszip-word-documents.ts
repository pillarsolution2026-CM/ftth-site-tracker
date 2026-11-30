import JSZip from 'jszip';
import type { CertificateDocumentLabel } from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { WordDocuments } from '../application/certificate-document.ports.js';
import { fillPartXml, unionLabels, type DocumentValues } from '../domain/word-document.js';

/** Parts that hold document text where the labels may be: the body, headers and footers. */
const TEXT_PART = /^word\/(document|header\d*|footer\d*)\.xml$/;

const notDocx = () =>
  new AppError('VALIDATION_FAILED', 'The file must be a Word document (.docx)', {
    reason: 'NOT_DOCX',
  });

async function open(file: Buffer): Promise<JSZip> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw notDocx();
  }
  if (!zip.file('word/document.xml')) throw notDocx();
  return zip;
}

const textParts = (zip: JSZip): string[] =>
  Object.keys(zip.files)
    .filter((name) => TEXT_PART.test(name) && !zip.files[name]?.dir)
    .sort();

/** JSZip adapter of the Word side (ADR-064). */
export class JsZipWordDocuments implements WordDocuments {
  async inspect(file: Buffer): Promise<CertificateDocumentLabel[]> {
    const zip = await open(file);
    const found: CertificateDocumentLabel[][] = [];
    for (const name of textParts(zip)) {
      const xml = await zip.file(name)?.async('string');
      if (xml !== undefined) found.push(fillPartXml(xml, {}).found);
    }
    return unionLabels(found);
  }

  async fill(template: Buffer, values: DocumentValues): Promise<Buffer> {
    const zip = await open(template);
    for (const name of textParts(zip)) {
      const xml = await zip.file(name)?.async('string');
      if (xml === undefined) continue;
      const filled = fillPartXml(xml, values);
      if (filled.xml !== xml) zip.file(name, filled.xml);
    }
    return zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  }
}
