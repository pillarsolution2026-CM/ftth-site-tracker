import { describe, expect, it } from 'vitest';
import { assertPlainXml, relationshipsOf } from './plain-xml.js';

const check = (xml: string) => assertPlainXml('part', Buffer.from(xml));

describe('plain XML', () => {
  it('takes what Office writes', async () => {
    await check(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a b="1" c="it's"><d/>x = 'y'</a>`,
    );
    await check(`<?xml version='1.0' encoding='utf-8'?><a>&gt; &#10;</a>`);
  });

  it.each([
    [`<a ref='A1:XFD1048576'/>`],
    ['<a ref = "A1"/>'],
    ['<a x=">" ref="A1:XFD1048576"/>'],
    ['<a><!-- --></a>'],
    ['<a><![CDATA[x]]></a>'],
    ['<!DOCTYPE a><a/>'],
    ['<a b="1'],
    ['<?xml version="1.0" encoding="UTF-16"?><a/>'],
    ['<?xml version="1.0" encoding="UTF-7"?><a/>'],
  ])('refuses %s', async (xml) => {
    await expect(check(xml)).rejects.toMatchObject({ reason: 'ACTIVE_CONTENT' });
  });

  it('refuses UTF-16 bytes', async () => {
    await expect(assertPlainXml('part', Buffer.from('<a/>', 'utf16le'))).rejects.toThrow(
      'encoding',
    );
  });

  it('is linear on a large part', async () => {
    const big = Buffer.from(`<a>${'<b c="1"/>'.repeat(1_000_000)}</a>`);
    const started = Date.now();
    await assertPlainXml('part', big);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});

describe('relationships', () => {
  const rels = (attrs: string) => `<Relationships><Relationship ${attrs}/></Relationships>`;

  it('reads type and mode', () => {
    const image = 'Id="a" Type="t/image"';
    expect(relationshipsOf('r', rels(`${image} Target="http://x/" TargetMode="External"`))).toEqual(
      [{ type: 't/image', target: 'http://x/', external: true }],
    );
    expect(relationshipsOf('r', rels(`${image} Target="media/a.png"`))[0]?.external).toBe(false);
  });

  it.each([
    ['Id="a" Type="t/image" Target="http://x/a.png"'],
    ['Id="a" Type="t/image" Target="file:///etc/x"'],
    ['Id="a" Type="t/image" Target="x" TargetMode="external"'],
    ['Id="a" Type="t/image" Target="x" TargetMode="&#69;xternal"'],
    ['Id="a" Type="t/ole&#79;bject" Target="x"'],
  ])('refuses %s', (attrs) => {
    expect(() => relationshipsOf('r', rels(attrs))).toThrow();
  });

  it('refuses a prefixed relationship', () => {
    expect(() =>
      relationshipsOf('r', '<r:Relationships xmlns:r="u"><r:Relationship Id="a"/>'),
    ).toThrow();
  });
});
