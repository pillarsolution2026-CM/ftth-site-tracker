import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { invoiceTemplateFixture } from '../testing/invoice-template-fixture.js';
import { ExcelJsInvoiceWorkbook } from './exceljs-invoice-workbook.js';

const workbook = new ExcelJsInvoiceWorkbook();

async function withSheetEdit(change: (xml: string) => string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await invoiceTemplateFixture());
  const name = Object.keys(zip.files).find((file) => /^xl\/worksheets\/sheet\d+\.xml$/.test(file));
  if (!name) throw new Error('no sheet');
  zip.file(name, change(await (zip.file(name) as JSZip.JSZipObject).async('string')));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

describe('ExcelJsInvoiceWorkbook: template size bounds (ADR-069)', () => {
  it('scans a normal template', async () => {
    await expect(workbook.scan(await invoiceTemplateFixture())).resolves.toBeDefined();
  });

  it('refuses a template with a row far below the data, before any row is walked', async () => {
    const file = await withSheetEdit((xml) =>
      xml.replace('</sheetData>', '<row r="900000"><c r="A900000"><v>1</v></c></row></sheetData>'),
    );
    await expect(workbook.scan(file)).rejects.toMatchObject({
      code: 'UNSUPPORTED_FILE',
      details: { reason: 'FILE_TOO_COMPLEX' },
    });
  });

  it('refuses a template with a cell far to the right', async () => {
    const file = await withSheetEdit((xml) =>
      xml.replace('</sheetData>', '<row r="40"><c r="ZZ40"><v>1</v></c></row></sheetData>'),
    );
    await expect(workbook.scan(file)).rejects.toMatchObject({
      details: { reason: 'FILE_TOO_COMPLEX' },
    });
  });
});
