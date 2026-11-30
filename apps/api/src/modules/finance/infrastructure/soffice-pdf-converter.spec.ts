import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { SofficePdfConverter } from './soffice-pdf-converter.js';

const tempDirs = () => readdirSync(tmpdir()).filter((name) => name.startsWith('ftth-pdf-'));

describe('SofficePdfConverter without LibreOffice', () => {
  it('answers 503 CONVERTER_UNAVAILABLE and leaves no temporary directory', async () => {
    const before = tempDirs().length;
    const converter = new SofficePdfConverter('definitely-not-a-soffice-binary');
    const error = await converter.toPdf(Buffer.from('x')).catch((e: unknown) => e);
    expect(error).toMatchObject({ details: { reason: 'CONVERTER_UNAVAILABLE' }, httpStatus: 503 });
    expect(tempDirs().length).toBe(before);
  });

  it('keeps working after a failure (the queue does not stay broken)', async () => {
    const converter = new SofficePdfConverter('definitely-not-a-soffice-binary');
    const results = await Promise.allSettled([
      converter.toPdf(Buffer.from('a')),
      converter.toPdf(Buffer.from('b')),
    ]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
  });
});
