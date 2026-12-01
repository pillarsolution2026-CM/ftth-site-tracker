import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { buildDocx, FIXTURES } from '../testing/document-template-fixture.js';
import { HARDENED_PROFILE, MAX_WAITING, SofficePdfConverter } from './soffice-pdf-converter.js';

const tempDirs = () => readdirSync(tmpdir()).filter((name) => name.startsWith('ftth-pdf-'));
const docx = () => buildDocx(FIXTURES.warranty);

describe('SofficePdfConverter without LibreOffice', () => {
  it('answers 503 CONVERTER_UNAVAILABLE and leaves no temporary directory', async () => {
    const before = tempDirs().length;
    const converter = new SofficePdfConverter('definitely-not-a-soffice-binary');
    const error = await converter.toPdf(await docx()).catch((e: unknown) => e);
    expect(error).toMatchObject({ details: { reason: 'CONVERTER_UNAVAILABLE' }, httpStatus: 503 });
    expect(tempDirs().length).toBe(before);
  });

  it('keeps working after a failure (the queue does not stay broken)', async () => {
    const converter = new SofficePdfConverter('definitely-not-a-soffice-binary');
    const file = await docx();
    const results = await Promise.allSettled([converter.toPdf(file), converter.toPdf(file)]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
  });

  it('refuses a file that is not what it claims before starting anything', async () => {
    const converter = new SofficePdfConverter('definitely-not-a-soffice-binary');
    await expect(converter.toPdf(Buffer.from('x'))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { reason: 'NOT_DOCX' },
    });
    await expect(converter.toPdf(Buffer.from('x'), 'xlsx')).rejects.toMatchObject({
      code: 'UNSUPPORTED_FILE',
    });
  });

  it('puts a short queue in front of the converter: the next one is told it is busy', async () => {
    const converter = new SofficePdfConverter('definitely-not-a-soffice-binary');
    const file = await docx();
    const results = await Promise.allSettled(
      Array.from({ length: MAX_WAITING + 4 }, () => converter.toPdf(file)),
    );
    const why = results.map((r) =>
      r.status === 'rejected' ? (r.reason as { details?: { why?: string } }).details?.why : 'ok',
    );
    expect(why.filter((value) => value === 'busy').length).toBe(3);
    expect(why.filter((value) => value === 'spawn').length).toBe(MAX_WAITING + 1);
  });
});

describe('the LibreOffice profile', () => {
  it('turns macros and link updates off', () => {
    expect(HARDENED_PROFILE).toContain('DisableMacrosExecution');
    expect(HARDENED_PROFILE).toContain('BlockUntrustedRefererLinks');
    expect(HARDENED_PROFILE).toMatch(/Calc\/Content\/Update[\s\S]*?<value>2<\/value>/);
  });
});
