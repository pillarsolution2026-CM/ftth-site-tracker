import { describe, expect, it } from 'vitest';
import { escapeXml, fillPartXml, findPlaces, WordPartTooComplexError } from './word-document.js';

const MB = 1024 * 1024;

function timed(run: () => unknown): { ms: number; error?: unknown } {
  const started = performance.now();
  try {
    run();
    return { ms: performance.now() - started };
  } catch (error) {
    return { ms: performance.now() - started, error };
  }
}

describe('word-document: hostile parts run in bounded time', () => {
  it('1 MB of unclosed <w:p> elements', () => {
    const xml = '<w:p>'.repeat(MB / 5);
    expect(timed(() => fillPartXml(xml, {})).ms).toBeLessThan(3_000);
  });

  it('1 MB of unclosed <w:p openings and no ">" at all', () => {
    const xml = '<w:p '.repeat(MB / 5);
    expect(timed(() => fillPartXml(xml, {})).ms).toBeLessThan(3_000);
  });

  it('1 MB of unclosed <w:t elements inside a paragraph', () => {
    const xml = `<w:p>${'<w:t '.repeat(MB / 5)}</w:p>`;
    expect(timed(() => fillPartXml(xml, {})).ms).toBeLessThan(3_000);
  });

  it('100k repeated labels in one paragraph', () => {
    const text = 'مستخلص ( '.repeat(100_000 / 2);
    const xml = `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
    const first = timed(() => fillPartXml(xml, { certificateNumber: '1' }));
    const second = timed(() => findPlaces('مستخلص '.repeat(100_000)));
    expect(first.ms).toBeLessThan(3_000);
    expect(second.ms).toBeLessThan(3_000);
    expect(first.error).toBeInstanceOf(WordPartTooComplexError);
  });

  it('many small runs and many places stay fast', () => {
    const run = '<w:r><w:t>مستخلص رقم (</w:t></w:r><w:r><w:t>1</w:t></w:r><w:r><w:t>)</w:t></w:r>';
    const xml = `<w:p>${run.repeat(3_000)}</w:p>`;
    expect(timed(() => fillPartXml(xml, { certificateNumber: '72' })).ms).toBeLessThan(3_000);
  });

  it('refuses a part over 5 MB', () => {
    expect(() => fillPartXml('x'.repeat(5 * MB + 1), {})).toThrow(/too large|too complex/i);
  });
});

describe('escapeXml', () => {
  it('drops characters XML cannot hold and lone surrogates, keeps the rest', () => {
    expect(escapeXml('a\u0000b\u000bc￾d\ud800e\udc00f')).toBe('abcdef');
    expect(escapeXml('tab\there\nline & <x>')).toBe('tab\there\nline &amp; &lt;x&gt;');
    expect(escapeXml('😀 عربي')).toBe('😀 عربي');
  });
});
