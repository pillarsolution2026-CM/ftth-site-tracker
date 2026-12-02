import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { prepareXlsx } from './safe-xlsx.js';
import { inflateBounded, listZipEntries, OFFICE_ZIP_LIMITS, UnsafeFileError } from './safe-zip.js';

// Building the hostile files takes seconds on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

async function baseline(): Promise<JSZip> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');
  sheet.getCell('A1').value = 'x';
  sheet.getCell('B2').value = 5;
  return JSZip.loadAsync(Buffer.from(await workbook.xlsx.writeBuffer()));
}

async function edited(change: (zip: JSZip) => Promise<void> | void): Promise<Buffer> {
  const zip = await baseline();
  await change(zip);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const editXml =
  (name: string, change: (xml: string) => string) =>
  async (zip: JSZip): Promise<void> => {
    const file = zip.file(name);
    if (!file) throw new Error(`missing ${name}`);
    zip.file(name, change(await file.async('string')));
  };
const sheet = (change: (xml: string) => string) => editXml('xl/worksheets/sheet1.xml', change);
const afterData = (xml: string) => sheet((s) => s.replace('</sheetData>', `</sheetData>${xml}`));
const names = (defined: string) =>
  editXml('xl/workbook.xml', (s) =>
    s.replace('</workbook>', `<definedNames>${defined}</definedNames></workbook>`),
  );

async function load(file: Buffer): Promise<{ ms: number; workbook: ExcelJS.Workbook }> {
  const checked = await prepareXlsx(file);
  const workbook = new ExcelJS.Workbook();
  const started = Date.now();
  await workbook.xlsx.load(checked as unknown as ArrayBuffer);
  return { ms: Date.now() - started, workbook };
}

const refused = (reason: 'FILE_TOO_COMPLEX' | 'ACTIVE_CONTENT') =>
  expect.objectContaining({ name: 'UnsafeFileError', reason });

describe('prepareXlsx: legit files still load', () => {
  it('loads a plain workbook and keeps its values', async () => {
    const { workbook } = await load(await edited(() => undefined));
    expect(workbook.getWorksheet('Sheet1')?.getCell('B2').value).toBe(5);
  });

  it('loads whole-column / whole-row titles, areas, validations and filters in a short time', async () => {
    const file = await edited(async (zip) => {
      await names(
        `<definedName name="_xlnm.Print_Titles" localSheetId="0">Sheet1!$A:$A,Sheet1!$1:$3</definedName>` +
          `<definedName name="_xlnm.Print_Area" localSheetId="0">Sheet1!$A$1:$XFD$1048576</definedName>` +
          `<definedName name="Prices">Sheet1!$A$1:$A$1048576</definedName>` +
          `<definedName name="Whole">Sheet1!$1:$1048576</definedName>`,
      )(zip);
      await afterData(
        '<autoFilter ref="A1:XFD1048576"/>' +
          '<dataValidations count="2"><dataValidation type="list" sqref="A1:A1048576"><formula1>"a,b"</formula1></dataValidation>' +
          '<dataValidation type="list" sqref="C:C"><formula1>"a,b"</formula1></dataValidation></dataValidations>' +
          '<conditionalFormatting sqref="A1:XFD1048576"><cfRule type="expression" priority="1"><formula>A1=1</formula></cfRule></conditionalFormatting>',
      )(zip);
      await sheet((s) =>
        s.replace('<sheetData>', '<cols><col min="2" max="16384" width="9"/></cols><sheetData>'),
      )(zip);
    });
    const { ms, workbook } = await load(file);
    expect(ms).toBeLessThan(5_000);
    expect(workbook.getWorksheet('Sheet1')?.getCell('A1').value).toBe('x');
  });

  it('keeps a plain external workbook link', async () => {
    const file = await edited((zip) => {
      zip.file(
        'xl/externalLinks/externalLink1.xml',
        '<externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><externalBook/></externalLink>',
      );
      zip.file(
        'xl/externalLinks/_rels/externalLink1.xml.rels',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLinkPath" Target="file:///C:/Other.xlsx" TargetMode="External"/></Relationships>',
      );
    });
    await expect(prepareXlsx(file)).resolves.toBeInstanceOf(Buffer);
  });
});

describe('prepareXlsx: hostile files are refused or clipped fast', () => {
  it('refuses a merge over the whole sheet', async () => {
    const file = await edited(
      afterData('<mergeCells count="1"><mergeCell ref="A1:XFD1048576"/></mergeCells>'),
    );
    await expect(prepareXlsx(file)).rejects.toEqual(refused('FILE_TOO_COMPLEX'));
  });

  it('refuses a cell beyond the column cap and a row beyond Excel', async () => {
    const wide = await edited(
      sheet((s) =>
        s.replace('</sheetData>', '<row r="9"><c r="XFD9"><v>1</v></c></row></sheetData>'),
      ),
    );
    await expect(prepareXlsx(wide)).rejects.toEqual(refused('FILE_TOO_COMPLEX'));
    const deep = await edited(
      sheet((s) =>
        s.replace(
          '</sheetData>',
          '<row r="2000000"><c r="A2000000"><v>1</v></c></row></sheetData>',
        ),
      ),
    );
    await expect(prepareXlsx(deep)).rejects.toEqual(refused('FILE_TOO_COMPLEX'));
  });

  it('refuses too many cells', async () => {
    const cells = Array.from({ length: 600 }, (_, row) => {
      const cols = Array.from(
        { length: 1_000 },
        (_c, col) => `<c r="${String.fromCharCode(65 + (col % 26))}${row + 10}"/>`,
      );
      return `<row r="${row + 10}">${cols.join('')}</row>`;
    }).join('');
    const file = await edited(sheet((s) => s.replace('</sheetData>', `${cells}</sheetData>`)));
    await expect(prepareXlsx(file)).rejects.toEqual(refused('FILE_TOO_COMPLEX'));
  });

  it('clips a column range of 4 billion', async () => {
    const file = await edited(
      sheet((s) =>
        s.replace(
          '<sheetData>',
          '<cols><col min="1" max="4000000000" width="9"/></cols><sheetData>',
        ),
      ),
    );
    const { ms } = await load(file);
    expect(ms).toBeLessThan(5_000);
  });

  it('clips a huge defined name instead of expanding it', async () => {
    const file = await edited(
      names('<definedName name="Huge">Sheet1!$A$1:$XFD$1048576</definedName>'),
    );
    const { ms } = await load(file);
    expect(ms).toBeLessThan(5_000);
  });

  it('refuses a macro workbook, embeddings, DDE and a DTD', async () => {
    const macro = await edited((zip) => {
      zip.file('xl/vbaProject.bin', Buffer.from('x'));
    });
    await expect(prepareXlsx(macro)).rejects.toEqual(refused('ACTIVE_CONTENT'));
    const typed = await edited(
      editXml('[Content_Types].xml', (s) =>
        s.replace(
          '</Types>',
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/></Types>',
        ),
      ),
    );
    await expect(prepareXlsx(typed)).rejects.toEqual(refused('ACTIVE_CONTENT'));
    const embedded = await edited((zip) => {
      zip.file('xl/embeddings/oleObject1.bin', Buffer.from('x'));
    });
    await expect(prepareXlsx(embedded)).rejects.toEqual(refused('ACTIVE_CONTENT'));
    const dde = await edited((zip) => {
      zip.file(
        'xl/externalLinks/externalLink1.xml',
        '<externalLink><externalBook><ddeLink ddeService="cmd" ddeTopic="/c calc"/></externalBook></externalLink>',
      );
    });
    await expect(prepareXlsx(dde)).rejects.toEqual(refused('ACTIVE_CONTENT'));
    const dtd = await edited(
      editXml('xl/workbook.xml', (s) => `<!DOCTYPE x [<!ENTITY a "b">]>${s}`),
    );
    await expect(prepareXlsx(dtd)).rejects.toEqual(refused('ACTIVE_CONTENT'));
    const link = await edited((zip) => {
      zip.file(
        'xl/worksheets/_rels/sheet1.xml.rels',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="http://canary.invalid/x.png" TargetMode="External"/></Relationships>',
      );
    });
    await expect(prepareXlsx(link)).rejects.toEqual(refused('ACTIVE_CONTENT'));
  });
});

describe('zip walking', () => {
  it('stops a decompression bomb at the budget and quickly', async () => {
    const bomb = deflateRawSync(Buffer.alloc(200 * 1024 * 1024));
    const started = Date.now();
    await expect(inflateBounded(bomb, 30 * 1024 * 1024)).rejects.toBeInstanceOf(UnsafeFileError);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('refuses a bomb whose directory lies about the size', async () => {
    const zip = await baseline();
    zip.file('xl/big.bin', Buffer.alloc(40 * 1024 * 1024), { compression: 'DEFLATE' });
    const file = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    // central directory: claim 10 bytes unpacked
    const at = file.indexOf(
      Buffer.from('xl/big.bin'),
      file.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])),
    );
    const header = file.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), at);
    file.writeUInt32LE(10, header + 24);
    await expect(prepareXlsx(file)).rejects.toEqual(refused('FILE_TOO_COMPLEX'));
  });

  it('refuses duplicate names, too many entries and encrypted entries', async () => {
    const zip = await baseline();
    zip.file('a.txt', 'x');
    zip.file('A.txt', 'x');
    const file = await zip.generateAsync({ type: 'nodebuffer' });
    expect(() => listZipEntries(file, OFFICE_ZIP_LIMITS)).toThrow(/same name/);
    expect(() => listZipEntries(file, { ...OFFICE_ZIP_LIMITS, maxEntries: 3 })).toThrow(
      /more than 3/,
    );
    const plain = await (await baseline()).generateAsync({ type: 'nodebuffer' });
    const header = plain.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    plain.writeUInt16LE(plain.readUInt16LE(header + 8) | 1, header + 8);
    expect(() => listZipEntries(plain, OFFICE_ZIP_LIMITS)).toThrow(/encrypted/);
  });

  it('refuses a zip64 end record', async () => {
    const file = await (await baseline()).generateAsync({ type: 'nodebuffer' });
    const end = file.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    file.writeUInt16LE(0xffff, end + 10);
    expect(() => listZipEntries(file, OFFICE_ZIP_LIMITS)).toThrow(/zip64/);
  });
});
