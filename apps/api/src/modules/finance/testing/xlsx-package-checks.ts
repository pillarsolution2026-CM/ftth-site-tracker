import { readZipEntries } from '../../../common/xlsx/zip-entries.js';

/**
 * TEST ONLY: structural checks of an .xlsx package, the causes of Excel's «We found a problem
 * with some content» that can be seen without Excel — XML that is not well formed, broken shared
 * formulas, duplicate defined names, overlapping merges. Returns the problems found (none = []).
 */
export function xlsxPackageProblems(file: Buffer): string[] {
  const problems: string[] = [];
  const entries = readZipEntries(file);
  for (const [name, content] of entries) {
    if (!/\.(xml|rels)$/.test(name)) continue;
    const xml = content.toString('utf8');
    const problem = wellFormedProblem(xml);
    if (problem) problems.push(`${name}: ${problem}`);
    if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) {
      problems.push(...sharedFormulaProblems(xml).map((p) => `${name}: ${p}`));
      problems.push(...mergeProblems(xml).map((p) => `${name}: ${p}`));
    }
  }
  const workbook = entries.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const names = [...workbook.matchAll(/<definedName\b([^>]*)>/g)].map((match) => {
    const attrs = match[1] ?? '';
    return `${/\bname="([^"]*)"/.exec(attrs)?.[1]}@${/\blocalSheetId="(\d+)"/.exec(attrs)?.[1] ?? ''}`;
  });
  const seen = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) problems.push(`xl/workbook.xml: duplicate defined name ${name}`);
    seen.add(name);
  }
  return problems;
}

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g;

export function wellFormedProblem(xml: string): string | null {
  const stack: string[] = [];
  let roots = 0;
  for (const match of xml.matchAll(TOKEN)) {
    const [whole, closing, name, attrs, selfClosing] = match;
    if (whole === '<') return `stray «<» at ${match.index}`;
    if (whole.startsWith('&')) return `bad entity at ${match.index}`;
    if (name === undefined) continue; // comment, CDATA, declaration
    const attributeNames = [...(attrs ?? '').matchAll(/([\w.:-]+)\s*=/g)].map((m) => m[1]);
    if (new Set(attributeNames).size !== attributeNames.length)
      return `duplicate attribute in <${name}>`;
    if (closing) {
      if (stack.pop() !== name) return `mismatched </${name}> at ${match.index}`;
    } else if (!selfClosing) {
      if (stack.length === 0) roots += 1;
      stack.push(name);
    } else if (stack.length === 0) {
      roots += 1;
    }
  }
  if (stack.length > 0) return `unclosed <${stack.at(-1)}>`;
  return roots === 1 ? null : `${roots} root elements`;
}

const cellRef = (ref: string) => {
  const match = /^([A-Z]+)(\d+)$/.exec(ref);
  const col = [...(match?.[1] ?? '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  return { col, row: Number(match?.[2]) };
};

export function sharedFormulaProblems(xml: string): string[] {
  const problems: string[] = [];
  const masters = new Map<string, { top: number; left: number; bottom: number; right: number }>();
  const followers: { si: string; cell: string }[] = [];
  for (const match of xml.matchAll(
    /<c r="([A-Z]+\d+)"[^>]*>(?:(?!<\/c>)[\s\S])*?<f\b([^>]*?)(\/?)>/g,
  )) {
    const [, cell = '', attrs = '', selfClosing] = match;
    if (!/\bt="shared"/.test(attrs)) continue;
    const si = /\bsi="(\d+)"/.exec(attrs)?.[1];
    if (si === undefined) {
      problems.push(`shared formula without si at ${cell}`);
      continue;
    }
    const ref = /\bref="([A-Z]+\d+)(?::([A-Z]+\d+))?"/.exec(attrs);
    if (ref && !selfClosing) {
      if (masters.has(si)) problems.push(`two masters for shared formula ${si}`);
      const from = cellRef(ref[1] ?? '');
      const to = cellRef(ref[2] ?? ref[1] ?? '');
      masters.set(si, { top: from.row, left: from.col, bottom: to.row, right: to.col });
    } else {
      followers.push({ si, cell });
    }
  }
  for (const { si, cell } of followers) {
    const area = masters.get(si);
    const { col, row } = cellRef(cell);
    if (!area) problems.push(`shared formula ${si} at ${cell} has no master`);
    else if (row < area.top || row > area.bottom || col < area.left || col > area.right) {
      problems.push(`shared formula ${si} at ${cell} is outside its master's range`);
    }
  }
  return problems;
}

export function mergeProblems(xml: string): string[] {
  const boxes = [...xml.matchAll(/<mergeCell ref="([A-Z]+\d+):([A-Z]+\d+)"\/>/g)].map((m) => {
    const from = cellRef(m[1] ?? '');
    const to = cellRef(m[2] ?? '');
    return { ref: `${m[1]}:${m[2]}`, top: from.row, left: from.col, bottom: to.row, right: to.col };
  });
  const problems: string[] = [];
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1)) {
      if (a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom) {
        problems.push(`merges ${a.ref} and ${b.ref} overlap`);
      }
    }
  });
  return problems;
}
