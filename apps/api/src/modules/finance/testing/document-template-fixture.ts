import JSZip from 'jszip';
import type { CertificateDocumentType } from '@ftth/shared';

/**
 * TEST DATA ONLY: synthetic Word templates with the shape of the owner's three samples (ADR-064):
 * fixed text, labels followed by brackets holding an old value or by dots, labels split across
 * runs, Persian letter forms. Placeholder texts only.
 */

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

const esc = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A paragraph from its runs; every run is one `<w:r>` with its own formatting properties. */
export function paragraph(...runs: string[]): string {
  const body = runs
    .map(
      (text) =>
        `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:cs="Arial"/><w:rtl/></w:rPr>` +
        `<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`,
    )
    .join('');
  return `<w:p><w:pPr><w:bidi/></w:pPr>${body}</w:p>`;
}

const part = (...paragraphs: string[]): string =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<w:document ${NS}><w:body>${paragraphs.join('')}</w:body></w:document>`;

const headerPart = (...paragraphs: string[]): string =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}>${paragraphs.join('')}</w:hdr>`;

export interface DocxParts {
  document: string[];
  header?: string[];
  footer?: string[];
}

/** A minimal valid .docx package. */
export async function buildDocx(parts: DocxParts): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  zip.file('word/document.xml', part(...parts.document));
  if (parts.header) zip.file('word/header1.xml', headerPart(...parts.header));
  if (parts.footer) {
    zip.file(
      'word/footer1.xml',
      `<?xml version="1.0" encoding="UTF-8"?><w:ftr ${NS}>${parts.footer.join('')}</w:ftr>`,
    );
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** The text of every paragraph of a part, runs joined (test assertions). */
export function paragraphTexts(xml: string): string[] {
  return [...xml.matchAll(/<w:p(?=[\s>])[^>]*?(?<!\/)>[\s\S]*?<\/w:p>/g)].map((p) =>
    [...p[0].matchAll(/<w:t(?:\s[^>]*?)?(?<!\/)>([^<]*)<\/w:t>/g)]
      .map((t) => (t[1] ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'))
      .join(''),
  );
}

/** Reads one part of a .docx. */
export async function readPart(docx: Buffer, name: string): Promise<string> {
  const zip = await JSZip.loadAsync(docx);
  const file = zip.file(name);
  if (!file) throw new Error(`no ${name}`);
  return file.async('string');
}

/** «شهادة الضمان»: label split across runs, an old value in brackets, a governorate in brackets. */
export const WARRANTY_PARAGRAPHS = [
  paragraph('شهادة ضمان'),
  // «أمر تكليف رقم (15)» split in the middle of words
  paragraph(
    'نشهد بأن الاعمال الخاصة بأ',
    'مر تك',
    'ليف ر',
    'قم (',
    '15',
    ') ',
    'محافظة (شمال سيناء)',
  ),
  paragraph('وذلك بالمستخلص رقم (71) ', 'بموقع ام شيحان – العوجة'),
  paragraph('التاريخ في: '),
];

/** «الخطاب لرئيس القطاع»: Persian ی in «قیمة», dots, the central after «:», total in dots. */
export const SECTOR_LETTER_PARAGRAPHS = [
  paragraph('السيد المهندس / رئيس القطاع'),
  paragraph('بالإشارة الى مستخلص الأعمال رقم ( ) عن أعمال سنترال: (  ) لمواقع ', '(ام شیحان)'),
  paragraph('بأجمالي ق', 'یمة ', '…… جنيه مصري'),
  paragraph('بأجمالي قیمة ........ جنيه'),
];

/** «شهادة التسليم الابتدائي»: header and footer hold labels too. */
export const HANDOVER = {
  document: [
    paragraph('محضر تسليم ابتدائي'),
    paragraph('لمواقع (   ) بسنترال  ( ) محافظة ......'),
    paragraph('مستخلص رقم (0)'),
  ],
  header: [paragraph('العقد رقم (123) – مستخلص رقم ( )')],
};

export const FIXTURES: Record<CertificateDocumentType, DocxParts> = {
  warranty: { document: WARRANTY_PARAGRAPHS },
  sectorLetter: { document: SECTOR_LETTER_PARAGRAPHS },
  handover: HANDOVER,
};

/** A warranty template that has no governorate label (a required label is missing). */
export const WARRANTY_WITHOUT_GOVERNORATE: DocxParts = {
  document: [
    paragraph('شهادة ضمان'),
    paragraph('أمر تكليف رقم (15) ', 'محافظة شمال سيناء'),
    paragraph('بالمستخلص رقم (71)'),
  ],
};
