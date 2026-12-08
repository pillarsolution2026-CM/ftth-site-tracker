import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  buildDocx,
  FIXTURES,
  paragraph,
  paragraphTexts,
  readPart,
} from '../testing/document-template-fixture.js';
import { JsZipWordDocuments } from './jszip-word-documents.js';

const words = new JsZipWordDocuments();

describe('JsZipWordDocuments', () => {
  it('inspects the body, headers and footers', async () => {
    const docx = await buildDocx({
      document: [paragraph('مواقع (  )')],
      header: [paragraph('مستخلص رقم ( )')],
      footer: [paragraph('سنترال ...')],
    });
    expect(await words.inspect(docx)).toEqual(['certificateNumber', 'central', 'sites']);
  });

  it('fills the handover sample in the body and in the header, other parts untouched', async () => {
    const template = await buildDocx(FIXTURES.handover);
    const filled = await words.fill(template, {
      certificateNumber: '72',
      sites: 'موقع أ',
      central: 'سنترال-س',
      governorate: 'محافظة-ص',
    });
    expect(paragraphTexts(await readPart(filled, 'word/document.xml'))).toEqual([
      'محضر تسليم ابتدائي',
      'لمواقع (موقع أ) بسنترال  (سنترال-س) محافظة محافظة-ص',
      'مستخلص رقم (72)',
    ]);
    expect(paragraphTexts(await readPart(filled, 'word/header1.xml'))).toEqual([
      'العقد رقم (123) – مستخلص رقم (72)',
    ]);
    for (const name of ['[Content_Types].xml', '_rels/.rels']) {
      expect(await readPart(filled, name)).toBe(await readPart(template, name));
    }
  });

  it('switches «مواقع» / «موقع» by the number of sites (ADR-076)', async () => {
    const one = await words.fill(await buildDocx(FIXTURES.handover), {
      sites: 'موقع أ',
      siteCount: 1,
    });
    expect(paragraphTexts(await readPart(one, 'word/document.xml'))[1]).toBe(
      'لموقع (موقع أ) بسنترال  ( ) محافظة ......',
    );
    const template = await buildDocx({ document: [paragraph('في موقع ......')] });
    const two = await words.fill(template, { sites: 'أ – ب', siteCount: 2 });
    expect(paragraphTexts(await readPart(two, 'word/document.xml'))).toEqual(['في مواقع أ – ب']);
    expect(await words.inspect(template)).toEqual(['sites']);
  });

  it('writes a package that can be opened again', async () => {
    const filled = await words.fill(await buildDocx(FIXTURES.warranty), { workOrder: '15' });
    const zip = await JSZip.loadAsync(filled);
    expect(Object.keys(zip.files)).toContain('word/document.xml');
    expect(await words.inspect(filled)).toEqual(['certificateNumber', 'workOrder', 'governorate']);
  });

  it('refuses a file that is not a Word package', async () => {
    const empty = new JSZip();
    empty.file('hello.txt', 'hi');
    for (const file of [
      Buffer.from('not a zip'),
      await empty.generateAsync({ type: 'nodebuffer' }),
    ]) {
      await expect(words.inspect(file)).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
        details: { reason: 'NOT_DOCX' },
      });
      await expect(words.fill(file, {})).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }
  });
});
