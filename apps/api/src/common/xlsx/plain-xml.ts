import { UnsafeFileError, yieldToLoop } from './safe-zip.js';

const LT = 0x3c;
const GT = 0x3e;
const EQ = 0x3d;
const DQ = 0x22;
const SQ = 0x27;
const isSpace = (c: number | undefined) => c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;
const YIELD_EVERY = 4 * 1024 * 1024;

const odd = (name: string, what: string) =>
  new UnsafeFileError('ACTIVE_CONTENT', `${name} is written in an unusual way (${what})`);

/**
 * The checks of a package read its XML with simple patterns, so a part must be written the way
 * Office writes it (ADR-069): UTF-8, attributes as name="value" with no < or > inside, no
 * comments, CDATA or DTD. Anything else could say one thing to the checks and another to the
 * reader. Linear; yields while it walks a large part.
 */
export async function assertPlainXml(name: string, data: Buffer): Promise<void> {
  if (data.includes(0)) throw odd(name, 'encoding');
  const encoding = /encoding\s*=\s*["']([^"']*)/i.exec(data.toString('latin1', 0, 300))?.[1];
  if (data.indexOf('<?xml') >= 0 && encoding !== undefined && !/^utf-?8$/i.test(encoding)) {
    throw odd(name, 'encoding');
  }
  let at = data.indexOf(LT);
  let yielded = 0;
  while (at >= 0) {
    const next = data[at + 1];
    let end: number;
    if (next === 0x3f) {
      end = data.indexOf('?>', at);
      if (end < 0) throw odd(name, 'instruction');
      end += 1;
    } else if (next === 0x21) {
      throw odd(name, 'comment or declaration');
    } else {
      end = tagEnd(name, data, at + 1);
    }
    if (end - yielded > YIELD_EVERY) {
      yielded = end;
      await yieldToLoop();
    }
    at = data.indexOf(LT, end + 1);
  }
}

function tagEnd(name: string, data: Buffer, from: number): number {
  for (let i = from; i < data.length; i += 1) {
    const c = data[i];
    if (c === GT) return i;
    if (c === LT || c === SQ || c === DQ) throw odd(name, 'tag');
    if (c !== EQ) continue;
    if (isSpace(data[i - 1]) || data[i + 1] !== DQ) throw odd(name, 'attribute');
    const close = data.indexOf(DQ, i + 2);
    if (close < 0) throw odd(name, 'attribute');
    for (let k = i + 2; k < close; k += 1) {
      if (data[k] === LT || data[k] === GT) throw odd(name, 'attribute value');
    }
    i = close;
  }
  throw odd(name, 'tag');
}

export interface PlainRelationship {
  type: string;
  target: string;
  external: boolean;
}

/** The relationships of a plain .rels part; one that is not written as Office does is refused. */
export function relationshipsOf(name: string, xml: string): PlainRelationship[] {
  if (/<\w+:/.test(xml)) throw odd(name, 'relationship');
  const tags = xml.match(/<Relationship\s[^<>]*>/g) ?? [];
  if (tags.length !== (xml.match(/<Relationship[\s/>]/gi) ?? []).length) {
    throw odd(name, 'relationship');
  }
  return tags.map((tag) => {
    const value = (key: string) => new RegExp(`\\s${key}="([^"]*)"`).exec(tag)?.[1];
    const mode = value('TargetMode');
    const type = value('Type') ?? '';
    if ((mode !== undefined && !/^(Ex|In)ternal$/.test(mode)) || type.includes('&')) {
      throw odd(name, 'relationship');
    }
    const external = mode === 'External';
    // An internal target is a path inside the package.
    const target = value('Target') ?? '';
    if (!external && (target.includes('&#') || /^\s*(\w[\w+.-]*:|\/\/|\\)/.test(target))) {
      throw odd(name, 'target');
    }
    return { type, target, external };
  });
}

/** Custom data parts (often UTF-16): no reader of ours looks inside; their .rels are checked. */
export const isCustomXml = (name: string): boolean => /^customXml\/[^/]+\.xml$/i.test(name);
