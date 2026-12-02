import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { readSafeDocx } from './safe-docx.js';

const TYPES =
  '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="t"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
const rel = (type: string, rest: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="r"><Relationship Id="rId1" Type="http://x/${type}" ${rest}/></Relationships>`;

async function docx(extra: Record<string, string | Buffer> = {}): Promise<Buffer> {
  const zip = new JSZip();
  const parts: Record<string, string | Buffer> = {
    '[Content_Types].xml': TYPES,
    '_rels/.rels': rel('officeDocument', 'Target="word/document.xml"'),
    'word/document.xml': '<w:document><w:body><w:p/></w:body></w:document>',
    ...extra,
  };
  for (const [name, data] of Object.entries(parts)) zip.file(name, data);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
const RELS = 'word/_rels/document.xml.rels';

describe('safe docx', () => {
  it('takes a Word file, with hyperlinks and UTF-16 custom data', async () => {
    const file = await docx({
      [RELS]: rel('hyperlink', 'Target="http://x/" TargetMode="External"'),
      'customXml/item1.xml': Buffer.from('<a/>', 'utf16le'),
    });
    await expect(readSafeDocx(file)).resolves.toBeInstanceOf(Map);
  });

  it.each([
    ['a linked picture', { [RELS]: rel('image', 'Target="http://x/a.png" TargetMode="External"') }],
    [
      'a linked picture, other quotes',
      { [RELS]: rel('image', "Target='http://x/a.png' TargetMode='External'") },
    ],
    [
      'a linked picture, spaced',
      { [RELS]: rel('image', 'Target="http://x/a.png" TargetMode = "External"') },
    ],
    ['a linked picture without a mode', { [RELS]: rel('image', 'Target="file:///a.png"') }],
    ['UTF-16 relationships', { [RELS]: Buffer.from(rel('image', 'Target="a"'), 'utf16le') }],
    ['another main part', { '_rels/.rels': rel('officeDocument', 'Target="customXml/item1.xml"') }],
    ['an OpenDocument in disguise', { mimetype: 'application/vnd.oasis.opendocument.text' }],
    [
      'a spelled out field',
      { 'word/document.xml': '<w:p><w:fldSimple w:instr="&#68;DE x"/></w:p>' },
    ],
  ])('refuses %s', async (_what, extra) => {
    await expect(readSafeDocx(await docx(extra as Record<string, string>))).rejects.toMatchObject({
      reason: 'ACTIVE_CONTENT',
    });
  });
});
