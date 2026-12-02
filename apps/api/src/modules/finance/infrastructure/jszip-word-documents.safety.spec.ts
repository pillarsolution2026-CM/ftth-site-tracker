import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildDocx, FIXTURES, paragraph, readPart } from '../testing/document-template-fixture.js';
import { cleanDocxCopy, JsZipWordDocuments } from './jszip-word-documents.js';

const words = new JsZipWordDocuments();
const RELS_HEAD =
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

async function with_(
  change: (zip: JSZip) => Promise<void> | void,
  parts = FIXTURES.warranty,
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await buildDocx(parts));
  await change(zip);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const refused = (reason: string) =>
  expect.objectContaining({ code: 'VALIDATION_FAILED', details: { reason } });

describe('JsZipWordDocuments: what a Word file may hold (ADR-069)', () => {
  it('refuses macros, embedded objects, other formats and altChunk', async () => {
    for (const name of [
      'word/vbaProject.bin',
      'word/embeddings/oleObject1.bin',
      'word/activeX/activeX1.xml',
      'mimetype',
      'content.xml',
      'META-INF/manifest.xml',
    ]) {
      const file = await with_((zip) => void zip.file(name, 'x'));
      await expect(words.inspect(file)).rejects.toEqual(refused('ACTIVE_CONTENT'));
    }
    const macro = await with_(async (zip) => {
      const types = await zip.file('[Content_Types].xml')?.async('string');
      zip.file(
        '[Content_Types].xml',
        (types ?? '').replace('document.main+xml', 'document.macroEnabled.main+xml'),
      );
    });
    await expect(words.inspect(macro)).rejects.toEqual(refused('ACTIVE_CONTENT'));
    const alt = await buildDocx({
      document: ['<w:altChunk r:id="rId9"/>', paragraph('مستخلص رقم (1)')],
    });
    await expect(words.inspect(alt)).rejects.toEqual(refused('ACTIVE_CONTENT'));
  });

  it('refuses a DTD and external resources other than hyperlinks', async () => {
    const dtd = await with_(async (zip) => {
      const xml = await zip.file('word/document.xml')?.async('string');
      zip.file('word/document.xml', `<!DOCTYPE x [<!ENTITY a "b">]>${xml ?? ''}`);
    });
    await expect(words.inspect(dtd)).rejects.toEqual(refused('ACTIVE_CONTENT'));
    const external = await with_((zip) => {
      zip.file(
        'word/_rels/document.xml.rels',
        `${RELS_HEAD}<Relationship Id="rId5" Type="${REL}/image" Target="http://canary.invalid/a.png" TargetMode="External"/></Relationships>`,
      );
    });
    await expect(words.inspect(external)).rejects.toEqual(refused('ACTIVE_CONTENT'));
    const hyperlink = await with_((zip) => {
      zip.file(
        'word/_rels/document.xml.rels',
        `${RELS_HEAD}<Relationship Id="rId5" Type="${REL}/hyperlink" Target="https://example.com/" TargetMode="External"/></Relationships>`,
      );
    });
    await expect(words.inspect(hyperlink)).resolves.toContain('certificateNumber');
  });

  it('refuses DDE and include fields, also split across runs', async () => {
    const split = await buildDocx({
      document: [
        '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>DD</w:instrText></w:r>' +
          '<w:r><w:instrText>EAUTO c:\\windows\\system32\\cmd.exe</w:instrText></w:r>' +
          '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>x</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>',
      ],
    });
    await expect(words.inspect(split)).rejects.toEqual(refused('ACTIVE_CONTENT'));
    const simple = await buildDocx({
      document: [
        '<w:p><w:fldSimple w:instr=" INCLUDETEXT &quot;file:///etc/passwd&quot; "><w:r><w:t>x</w:t></w:r></w:fldSimple></w:p>',
      ],
    });
    await expect(words.inspect(simple)).rejects.toEqual(refused('ACTIVE_CONTENT'));
    const page = await buildDocx({
      document: [
        '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>',
        paragraph('مستخلص رقم (1)'),
      ],
    });
    await expect(words.inspect(page)).resolves.toContain('certificateNumber');
  });

  it('keeps the NOT_DOCX error for a package without the Word main type', async () => {
    const file = await with_(async (zip) => {
      const types = await zip.file('[Content_Types].xml')?.async('string');
      zip.file(
        '[Content_Types].xml',
        (types ?? '').replace('document.main+xml', 'template.main+xml'),
      );
    });
    await expect(words.inspect(file)).rejects.toEqual(refused('NOT_DOCX'));
  });

  it('refuses a bomb', async () => {
    const file = await with_((zip) => {
      zip.file('word/media/big.bin', Buffer.alloc(40 * 1024 * 1024));
    });
    await expect(words.inspect(file)).rejects.toEqual(refused('FILE_TOO_COMPLEX'));
  });

  it('refuses a part that is too large to scan', async () => {
    const huge = await buildDocx({ document: [`<w:p>${'<w:r/>'.repeat(1_000_000)}</w:p>`] });
    await expect(words.inspect(huge)).rejects.toEqual(refused('FILE_TOO_COMPLEX'));
  });

  describe('the external template link of real Word files', () => {
    const withTemplate = () =>
      with_((zip) => {
        zip.file(
          'word/_rels/settings.xml.rels',
          `${RELS_HEAD}<Relationship Id="rId1" Type="${REL}/attachedTemplate" Target="file:///C:/Users/x/Normal.dotm" TargetMode="External"/></Relationships>`,
        );
        zip.file(
          'word/settings.xml',
          '<w:settings xmlns:w="w" xmlns:r="r"><w:zoom w:percent="100"/><w:attachedTemplate r:id="rId1"/></w:settings>',
        );
      });

    it('is accepted on upload', async () => {
      await expect(words.inspect(await withTemplate())).resolves.toContain('certificateNumber');
    });

    it('is removed from the filled file and from the conversion copy', async () => {
      const template = await withTemplate();
      for (const out of [
        await words.fill(template, { workOrder: '15' }),
        await cleanDocxCopy(template),
      ]) {
        expect(await readPart(out, 'word/settings.xml')).not.toContain('attachedTemplate');
        expect(await readPart(out, 'word/_rels/settings.xml.rels')).not.toContain('Normal.dotm');
        expect(await readPart(out, 'word/document.xml')).toContain('w:t');
      }
    });
  });
});
