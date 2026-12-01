import {
  addExact,
  compareExact,
  multiplyExact,
  roundForDisplay,
  subtractExact,
} from '@ftth/shared';

/**
 * ADR-063 part 5-A: the pieces of the client's invoice template the system rewrites — row moves,
 * formula references that follow them, and the cached results of the client's own formulas —
 * as pure functions over text (no Excel library, no float arithmetic on money).
 */

// ---------- columns and addresses ----------

export function columnLetters(column: number): string {
  let n = column;
  let letters = '';
  while (n > 0) {
    const rest = (n - 1) % 26;
    letters = String.fromCharCode(65 + rest) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

export function columnNumber(letters: string): number {
  let n = 0;
  for (const char of letters.toUpperCase()) n = n * 26 + (char.charCodeAt(0) - 64);
  return n;
}

export const addressOf = (column: number, row: number): string => `${columnLetters(column)}${row}`;

// ---------- the row plan ----------

/**
 * Old rows `[oldFirst, oldFirst + oldCount − 1]` are replaced by `newCount` new rows (oldCount 0 =
 * rows inserted before `oldFirst`). Replacements are sorted and never overlap.
 */
export interface RowReplacement {
  oldFirst: number;
  oldCount: number;
  newCount: number;
}

export interface RowPlan {
  /** Where a kept old row goes; null for a replaced one. */
  keptRow(old: number): number | null;
  /** A single reference: a replaced row goes to the matching new row (clamped). */
  point(old: number): number;
  /** The first row of a range: a replaced row goes to the first new row of its block. */
  start(old: number): number;
  /** The last row of a range: a replaced row goes to the last new row of its block, so a range
   * that ended on the template's last item row ends on the last written row. */
  end(old: number): number;
  /** First new row of replacement `index`. */
  newFirst(index: number): number;
  /** Last row of the sheet after the plan. */
  newLastRow(oldLastRow: number): number;
}

export function rowPlan(replacements: readonly RowReplacement[]): RowPlan {
  const sorted = [...replacements].sort((a, b) => a.oldFirst - b.oldFirst);
  for (let i = 1; i < sorted.length; i += 1) {
    const previous = sorted[i - 1];
    const current = sorted[i];
    if (previous && current && previous.oldFirst + previous.oldCount > current.oldFirst) {
      throw new RangeError('row replacements overlap');
    }
  }
  const firsts: number[] = [];
  let delta = 0;
  for (const replacement of sorted) {
    firsts.push(replacement.oldFirst + delta);
    delta += replacement.newCount - replacement.oldCount;
  }
  const totalDelta = delta;
  /** Shift of the kept rows from the replacements that end before `old`. */
  const shiftBefore = (old: number): number =>
    sorted
      .filter((r) => r.oldFirst + r.oldCount <= old)
      .reduce((sum, r) => sum + r.newCount - r.oldCount, 0);
  const inside = (old: number): number =>
    sorted.findIndex((r) => r.oldCount > 0 && old >= r.oldFirst && old < r.oldFirst + r.oldCount);
  const block = (index: number) => {
    const replacement = sorted[index];
    const first = firsts[index];
    if (!replacement || first === undefined) throw new RangeError('no such replacement');
    return { replacement, first, last: first + Math.max(replacement.newCount, 1) - 1 };
  };
  return {
    keptRow: (old) => (inside(old) >= 0 ? null : old + shiftBefore(old)),
    point: (old) => {
      const index = inside(old);
      if (index < 0) return old + shiftBefore(old);
      const { replacement, first, last } = block(index);
      return Math.min(first + (old - replacement.oldFirst), last);
    },
    start: (old) => {
      const index = inside(old);
      return index < 0 ? old + shiftBefore(old) : block(index).first;
    },
    end: (old) => {
      const index = inside(old);
      return index < 0 ? old + shiftBefore(old) : block(index).last;
    },
    newFirst: (index) => block(index).first,
    newLastRow: (oldLastRow) => oldLastRow + totalDelta,
  };
}

// ---------- formula references ----------

/** One token of a formula: text kept as is, or a reference. */
type Token =
  | { kind: 'text'; text: string }
  | {
      kind: 'ref';
      sheet: string | null;
      /** The sheet prefix as written, with its «!». */
      prefix: string;
      body: string;
    };

const STRING = String.raw`"(?:[^"]|"")*"`;
const BRACKETS = String.raw`\[(?:[^\[\]]|\[[^\]]*\])*\]`;
const SHEET = String.raw`(?:'(?:[^']|'')+'|[A-Za-z_\u0080-￿][\w.\u0080-￿]*)!`;
const CELL = String.raw`\$?[A-Z]{1,3}\$?\d+`;
const REF_BODY = String.raw`${CELL}(?::${CELL})?|\$?\d+:\$?\d+|\$?[A-Z]{1,3}:\$?[A-Z]{1,3}`;
const TOKEN = new RegExp(
  String.raw`(${STRING})|(${BRACKETS})|(?<![\w.$\u0080-￿])(${SHEET})?(${REF_BODY})(?![\w(!\u0080-￿])`,
  'g',
);

function unquoteSheet(prefix: string): string {
  const name = prefix.slice(0, -1);
  return name.startsWith("'") ? name.slice(1, -1).replaceAll("''", "'") : name;
}

/** Excel's own limit for a formula; a longer text is not scanned (ADR-069), only kept as it is. */
export const MAX_FORMULA_CHARS = 8_192;

function tokenize(formula: string): Token[] {
  if (formula.length > MAX_FORMULA_CHARS) return [{ kind: 'text', text: formula }];
  const tokens: Token[] = [];
  let last = 0;
  for (const match of formula.matchAll(TOKEN)) {
    const index = match.index;
    if (index > last) tokens.push({ kind: 'text', text: formula.slice(last, index) });
    const [whole, string, brackets, sheet, body] = match;
    if (string !== undefined || brackets !== undefined || body === undefined) {
      tokens.push({ kind: 'text', text: whole });
    } else {
      tokens.push({
        kind: 'ref',
        sheet: sheet ? unquoteSheet(sheet) : null,
        prefix: sheet ?? '',
        body,
      });
    }
    last = index + whole.length;
  }
  if (last < formula.length) tokens.push({ kind: 'text', text: formula.slice(last) });
  return tokens;
}

const join = (tokens: readonly Token[]): string =>
  tokens.map((token) => (token.kind === 'text' ? token.text : token.prefix + token.body)).join('');

const CELL_PARTS = /^(\$?)([A-Z]{1,3})(\$?)(\d+)$/;
const ROW_PARTS = /^(\$?)(\d+)$/;

function mapCell(cell: string, map: (row: number) => number): string {
  const parts = CELL_PARTS.exec(cell);
  if (!parts) return cell;
  const [, colAbs = '', col = '', rowAbs = '', row = ''] = parts;
  return `${colAbs}${col}${rowAbs}${map(Number(row))}`;
}

function mapRowOnly(part: string, map: (row: number) => number): string {
  const parts = ROW_PARTS.exec(part);
  if (!parts) return part;
  const [, abs = '', row = ''] = parts;
  return `${abs}${map(Number(row))}`;
}

function shiftBody(body: string, plan: RowPlan): string {
  const [first = '', second] = body.split(':');
  if (second === undefined) return mapCell(first, plan.point);
  if (/^\$?[A-Z]+$/.test(first)) return body; // whole columns: no row
  if (ROW_PARTS.test(first)) {
    return `${mapRowOnly(first, plan.start)}:${mapRowOnly(second, plan.end)}`;
  }
  return `${mapCell(first, plan.start)}:${mapCell(second, plan.end)}`;
}

/**
 * The formula with every reference to `targetSheet` moved by the plan (a reference without a sheet
 * prefix is on the formula's own sheet, `ownSheet`). Ranges keep covering the rows they covered:
 * a range over the template's item rows covers the written rows. String literals are untouched.
 */
export function shiftFormulaRows(
  formula: string,
  plan: RowPlan,
  targetSheet: string,
  ownSheet: string,
): string {
  return join(
    tokenize(formula).map((token) => {
      if (token.kind === 'text') return token;
      if ((token.sheet ?? ownSheet) !== targetSheet) return token;
      return { ...token, body: shiftBody(token.body, plan) };
    }),
  );
}

/**
 * Adds `term` to the first single reference to (column, row) of the own sheet — «G18+G29» →
 * «G18+(G29+G33)» — so the term joins exactly where that subtotal is counted; when the formula
 * does not name the cell the whole formula is wrapped: «(formula)+term».
 */
export function addToReference(formula: string, column: number, row: number, term: string): string {
  const tokens = tokenize(formula);
  const target = `${columnLetters(column)}${row}`;
  const index = tokens.findIndex(
    (token) =>
      token.kind === 'ref' &&
      token.sheet === null &&
      !token.body.includes(':') &&
      token.body.replaceAll('$', '') === target,
  );
  const found = tokens[index];
  if (!found || found.kind !== 'ref') return `(${formula})+${term}`;
  tokens[index] = { kind: 'text', text: `(${found.body}+${term})` };
  return join(tokens);
}

// ---------- the percentages of the client's علاوة / VAT formulas ----------

/** A number literal outside references, strings and names (e.g. «15» in «G17*15/100»). */
const NUMBER_LITERAL = /(?<![A-Za-z_\d.$\u0080-￿])(\d+(?:\.\d+)?|\.\d+)(?![\d.A-Za-z_(])/g;

interface PercentLiteral {
  /** Position of the literal in its text token. */
  index: number;
  length: number;
  /** «15%» or «15/100»: written as the percentage; «0.15» (a factor): written as percent ÷ 100. */
  kind: 'percent' | 'factor';
  /** The percentage it stands for. */
  percent: string;
}

function percentLiterals(text: string): PercentLiteral[] {
  const found: PercentLiteral[] = [];
  for (const match of text.matchAll(NUMBER_LITERAL)) {
    const literal = match[0];
    const index = match.index;
    const after = text.slice(index + literal.length);
    const before = text.slice(0, index);
    const value = addExact(literal.startsWith('.') ? `0${literal}` : literal);
    if (/^\s*%/.test(after) || /^\s*\/\s*100(?![\d.])/.test(after)) {
      found.push({ index, length: literal.length, kind: 'percent', percent: value });
    } else if (
      literal.includes('.') &&
      compareExact(value, '1') < 0 &&
      compareExact(value, '0') > 0 &&
      (/\*\s*$/.test(before) || /^\s*\*/.test(after))
    ) {
      found.push({
        index,
        length: literal.length,
        kind: 'factor',
        percent: multiplyExact(value, '100'),
      });
    }
  }
  return found;
}

/**
 * The client's علاوة / VAT formula with its percentage set to `percent` (ADR-063 part 5-A): the
 * literal written as «N%», «N/100» or a factor «0.N» after / before «*» is rewritten in place, the
 * rest of the formula (its references, its rounding) is the client's. Null when the formula holds
 * no such literal, or several with different values — the system cannot tell which is the rate.
 */
export function withFormulaPercent(formula: string, percent: string): string | null {
  const tokens = tokenize(formula);
  const literals = tokens.flatMap((token, tokenIndex) =>
    token.kind === 'text' && !token.text.startsWith('"') && !token.text.startsWith('[')
      ? percentLiterals(token.text).map((literal) => ({ ...literal, tokenIndex }))
      : [],
  );
  const first = literals[0];
  if (!first || literals.some((literal) => compareExact(literal.percent, first.percent) !== 0)) {
    return null;
  }
  const factor = divideExact(percent, '100') ?? '0';
  for (const tokenIndex of new Set(literals.map((literal) => literal.tokenIndex))) {
    const token = tokens[tokenIndex];
    if (!token || token.kind !== 'text') continue;
    let text = token.text;
    const own = literals.filter((literal) => literal.tokenIndex === tokenIndex).reverse();
    for (const literal of own) {
      const written = literal.kind === 'percent' ? percent : factor;
      text = text.slice(0, literal.index) + written + text.slice(literal.index + literal.length);
    }
    tokens[tokenIndex] = { kind: 'text', text };
  }
  return join(tokens);
}

const LABEL_PERCENT = /([0-9٠-٩]+(?:[.,٫][0-9٠-٩]+)?)(\s*[%٪])/;
const LABEL_PERCENT_BEFORE = /([%٪]\s*)([0-9٠-٩]+(?:[.,٫][0-9٠-٩]+)?)/;

/**
 * A label that shows its rate («قيمة 15% علاوة», «ضريبة القيمة المضافة 14% ») with the rate set to
 * `percent`; the first «N%» (or «%N») is rewritten, the rest of the label kept. Unchanged when the
 * label shows no rate.
 */
export function withLabelPercent(label: string, percent: string): string {
  if (LABEL_PERCENT.test(label)) {
    return label.replace(LABEL_PERCENT, (_whole, _n: string, sign: string) => `${percent}${sign}`);
  }
  return label.replace(LABEL_PERCENT_BEFORE, (_whole, sign: string) => `${sign}${percent}`);
}

// ---------- exact numbers ----------

/** Significant digits of a decimal string (leading and trailing zeros not counted). */
function significantDigits(decimal: string): number {
  const digits = decimal.replace(/^-/, '').replace('.', '').replace(/^0+/, '').replace(/0+$/, '');
  return digits.length;
}

/**
 * The decimal as a JS number when that number is exactly the same decimal (≤ 15 significant
 * digits, which a double always carries); null when it would lose a digit — the caller then
 * writes the exact text instead.
 */
export function exactNumberOrNull(decimal: string): number | null {
  return significantDigits(decimal) <= 15 ? Number(decimal) : null;
}

/** Shortest decimal text of a finite JS number written in a template (e.g. «15», «0.14»). */
export function decimalOfNumber(value: number): string | null {
  if (!Number.isFinite(value)) return null;
  const text = String(value);
  return /e/i.test(text) ? null : text;
}

// ---------- the client's formulas, evaluated exactly (cached results only) ----------

export type FormulaValue =
  | { kind: 'number'; value: string }
  | { kind: 'text'; value: string }
  | { kind: 'empty' }
  | { kind: 'error' }
  /** Not known exactly (e.g. a formula that cannot be evaluated): the whole formula is unknown. */
  | { kind: 'unknown' };

export interface CellResolver {
  /** The value of one cell; formulas are the resolver's business (it may evaluate them). */
  cell(sheet: string | null, column: number, row: number): FormulaValue;
}

class Unsupported extends Error {}

/** Bounds of ADR-069: a hostile template cannot make the evaluation long or deep. */
const MAX_NUMBER_CHARS = 40;
const MAX_ROUND_PLACES = 10;
const MAX_RANGE_CELLS = 5_000;
const MAX_TOKENS = 4_096;
const MAX_DEPTH = 64;
/** Steps (tokens read, cells read) one chain of evaluations may spend. */
export const FORMULA_STEP_BUDGET = 30_000;

export interface FormulaBudget {
  steps: number;
}

const ERROR: FormulaValue = { kind: 'error' };
const NUMERIC_TEXT = /^\s*-?(0|[1-9]\d*)(\.\d+)?\s*$/;

function asNumber(value: FormulaValue): string | null {
  if (value.kind === 'number') return value.value;
  if (value.kind === 'empty') return '0';
  if (value.kind === 'text') return NUMERIC_TEXT.test(value.value) ? value.value.trim() : null;
  return null;
}

/** a / b exactly, or null when the quotient has no finite decimal form (or b is 0). */
export function divideExact(a: string, b: string): string | null {
  const parse = (value: string) => {
    const negative = value.startsWith('-');
    const [int = '0', frac = ''] = value.replace(/^-/, '').split('.');
    const units = BigInt(`${int}${frac}`);
    return { units: negative ? -units : units, scale: frac.length };
  };
  const left = parse(a);
  const right = parse(b);
  if (right.units === 0n) return null;
  let numerator = left.units * 10n ** BigInt(right.scale);
  let denominator = right.units * 10n ** BigInt(left.scale);
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  const gcd = (x: bigint, y: bigint): bigint => (y === 0n ? (x < 0n ? -x : x) : gcd(y, x % y));
  const divisor = gcd(numerator, denominator) || 1n;
  numerator /= divisor;
  denominator /= divisor;
  let twos = 0;
  let fives = 0;
  let rest = denominator;
  while (rest % 2n === 0n) {
    rest /= 2n;
    twos += 1;
  }
  while (rest % 5n === 0n) {
    rest /= 5n;
    fives += 1;
  }
  if (rest !== 1n) return null;
  const scale = Math.max(twos, fives);
  const units = (numerator * 10n ** BigInt(scale)) / denominator;
  const negative = units < 0n;
  const digits = (negative ? -units : units).toString().padStart(scale + 1, '0');
  const text = scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  return addExact(`${negative ? '-' : ''}${text}`);
}

interface Parser {
  tokens: string[];
  at: number;
  depth: number;
  budget: FormulaBudget;
}

function spend(parser: Parser, steps: number): void {
  parser.budget.steps -= steps;
  if (parser.budget.steps < 0) throw new Unsupported('step budget');
}

const LEXEME = new RegExp(
  String.raw`\s+|(${STRING})|(${SHEET})?(${CELL}(?::${CELL})?)(?![\w(!])|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([A-Za-z_][\w.]*)(?=\()|(<>|<=|>=|[-+*/^%&(),=<>])`,
  'y',
);

function lex(formula: string): string[] {
  if (formula.length > MAX_FORMULA_CHARS) throw new Unsupported('formula too long');
  const tokens: string[] = [];
  LEXEME.lastIndex = 0;
  let at = 0;
  while (at < formula.length) {
    LEXEME.lastIndex = at;
    const match = LEXEME.exec(formula);
    if (!match) throw new Unsupported(formula.slice(at, at + 20));
    const [whole] = match;
    if (whole.trim() !== '') tokens.push(whole);
    if (tokens.length > MAX_TOKENS) throw new Unsupported('too many tokens');
    at += whole.length;
  }
  return tokens;
}

/**
 * The exact value of a formula of the client's template (numbers, cell references and ranges,
 * + − × ÷ %, SUM, IFERROR and ROUND), or null when it uses anything else or has no exact decimal
 * value. Only used for the cached results a viewer without recalculation shows; Excel recalculates
 * on open.
 */
export function evaluateFormula(
  formula: string,
  resolver: CellResolver,
  budget: FormulaBudget = { steps: FORMULA_STEP_BUDGET },
): string | null {
  try {
    const parser: Parser = { tokens: lex(formula.replace(/^=/, '')), at: 0, depth: 0, budget };
    const value = expression(parser, resolver);
    if (parser.at !== parser.tokens.length) return null;
    return value.kind === 'number' ? value.value : null;
  } catch (error) {
    // A stack overflow of a chain of formulas that refer to each other is "unknown" as well.
    if (error instanceof Unsupported || error instanceof RangeError) return null;
    throw error;
  }
}

const peek = (parser: Parser): string | undefined => parser.tokens[parser.at];
function take(parser: Parser, expected?: string): string {
  const token = parser.tokens[parser.at];
  if (token === undefined || (expected !== undefined && token.toUpperCase() !== expected)) {
    throw new Unsupported(token ?? 'end');
  }
  parser.at += 1;
  spend(parser, 1);
  return token;
}

function arithmetic(left: FormulaValue, right: FormulaValue, operator: string): FormulaValue {
  const a = asNumber(left);
  const b = asNumber(right);
  if (a === null || b === null) return ERROR;
  if (a.length > MAX_NUMBER_CHARS || b.length > MAX_NUMBER_CHARS) {
    throw new Unsupported('number with too many digits');
  }
  if (operator === '+') return { kind: 'number', value: addExact(a, b) };
  if (operator === '-') return { kind: 'number', value: subtractExact(a, b) };
  if (operator === '*') return { kind: 'number', value: multiplyExact(a, b) };
  const quotient = divideExact(a, b);
  if (quotient === null) {
    if (/^-?0(\.0+)?$/.test(b)) return ERROR;
    throw new Unsupported('inexact division');
  }
  return { kind: 'number', value: quotient };
}

function expression(parser: Parser, resolver: CellResolver): FormulaValue {
  parser.depth += 1;
  if (parser.depth > MAX_DEPTH) throw new Unsupported('nesting too deep');
  try {
    return additive(parser, resolver);
  } finally {
    parser.depth -= 1;
  }
}

function additive(parser: Parser, resolver: CellResolver): FormulaValue {
  let value = term(parser, resolver);
  for (let token = peek(parser); token === '+' || token === '-'; token = peek(parser)) {
    take(parser);
    value = arithmetic(value, term(parser, resolver), token);
  }
  const next = peek(parser);
  if (next !== undefined && next !== ')' && next !== ',') throw new Unsupported(next);
  return value;
}

function term(parser: Parser, resolver: CellResolver): FormulaValue {
  let value = unary(parser, resolver);
  for (let token = peek(parser); token === '*' || token === '/'; token = peek(parser)) {
    take(parser);
    value = arithmetic(value, unary(parser, resolver), token);
  }
  return value;
}

function unary(parser: Parser, resolver: CellResolver): FormulaValue {
  const token = peek(parser);
  if (token === '-' || token === '+') {
    take(parser);
    parser.depth += 1;
    if (parser.depth > MAX_DEPTH) throw new Unsupported('nesting too deep');
    const value = unary(parser, resolver);
    parser.depth -= 1;
    return token === '-' ? arithmetic({ kind: 'number', value: '0' }, value, '-') : value;
  }
  let value = primary(parser, resolver);
  while (peek(parser) === '%') {
    take(parser);
    const number = asNumber(value);
    if (number === null) return ERROR;
    value = { kind: 'number', value: divideExact(number, '100') ?? '0' };
  }
  return value;
}

function parseCell(cell: string): { column: number; row: number } {
  const parts = CELL_PARTS.exec(cell);
  if (!parts) throw new Unsupported(cell);
  return { column: columnNumber(parts[2] ?? ''), row: Number(parts[4]) };
}

function rangeValues(reference: string, resolver: CellResolver, parser: Parser): FormulaValue[] {
  const match = new RegExp(String.raw`^(${SHEET})?(${CELL})(?::(${CELL}))?$`).exec(reference);
  if (!match) throw new Unsupported(reference);
  const sheet = match[1] ? unquoteSheet(match[1]) : null;
  const from = parseCell(match[2] ?? '');
  const to = match[3] ? parseCell(match[3]) : from;
  const area = (Math.abs(to.row - from.row) + 1) * (Math.abs(to.column - from.column) + 1);
  if (area > MAX_RANGE_CELLS) throw new Unsupported('range too large');
  spend(parser, area);
  const values: FormulaValue[] = [];
  for (let row = Math.min(from.row, to.row); row <= Math.max(from.row, to.row); row += 1) {
    for (
      let column = Math.min(from.column, to.column);
      column <= Math.max(from.column, to.column);
      column += 1
    ) {
      const value = resolver.cell(sheet, column, row);
      if (value.kind === 'unknown') throw new Unsupported(reference);
      values.push(value);
    }
  }
  return values;
}

const isReference = (token: string): boolean =>
  new RegExp(String.raw`^(${SHEET})?${CELL}(?::${CELL})?$`).test(token);

function primary(parser: Parser, resolver: CellResolver): FormulaValue {
  const token = take(parser);
  if (token === '(') {
    const value = expression(parser, resolver);
    take(parser, ')');
    return value;
  }
  if (/^\d/.test(token)) {
    if (/e/i.test(token) || token.length > MAX_NUMBER_CHARS) throw new Unsupported('number');
    return { kind: 'number', value: addExact(token) };
  }
  if (token.startsWith('"'))
    return { kind: 'text', value: token.slice(1, -1).replaceAll('""', '"') };
  if (isReference(token)) {
    const values = rangeValues(token, resolver, parser);
    if (values.length !== 1) throw new Unsupported(token);
    return values[0] ?? ERROR;
  }
  if (/^[A-Za-z_]/.test(token) && peek(parser) === '(')
    return call(token.toUpperCase(), parser, resolver);
  throw new Unsupported(token);
}

function call(name: string, parser: Parser, resolver: CellResolver): FormulaValue {
  take(parser, '(');
  if (name === 'SUM') {
    let sum = '0';
    let failed = false;
    for (;;) {
      const token = peek(parser);
      if (token === ')') break;
      if (
        token !== undefined &&
        isReference(token) &&
        [')', ','].includes(parser.tokens[parser.at + 1] ?? '')
      ) {
        take(parser);
        // In a range, SUM skips text and empty cells; an error cell makes the sum an error.
        for (const value of rangeValues(token, resolver, parser)) {
          if (value.kind === 'error') failed = true;
          if (value.kind === 'number') sum = addExact(sum, value.value);
        }
      } else {
        const number = asNumber(expression(parser, resolver));
        if (number === null) failed = true;
        else sum = addExact(sum, number);
      }
      if (peek(parser) === ',') take(parser);
    }
    take(parser, ')');
    return failed ? ERROR : { kind: 'number', value: sum };
  }
  if (name === 'IFERROR') {
    const value = expression(parser, resolver);
    take(parser, ',');
    const fallback = expression(parser, resolver);
    take(parser, ')');
    return value.kind === 'error' ? fallback : value;
  }
  if (name === 'ROUND') {
    const value = asNumber(expression(parser, resolver));
    take(parser, ',');
    const places = asNumber(expression(parser, resolver));
    take(parser, ')');
    if (value === null || places === null) return ERROR;
    const digits = Number(places);
    if (!Number.isInteger(digits) || digits < 0 || digits > MAX_ROUND_PLACES) {
      throw new Unsupported('ROUND places');
    }
    if (value.length > MAX_NUMBER_CHARS) throw new Unsupported('number with too many digits');
    return { kind: 'number', value: addExact(roundForDisplay(value, digits)) };
  }
  throw new Unsupported(name);
}

// ---------- header cells ----------

/**
 * The header cell with the value written after its label, as the client writes it: «أمر تكليف : 13»,
 * «فاتورة رقم ( 55 )», «بتاريخ : 29/11/2026». Whatever followed the label (an old value) is
 * replaced; the separator after the label (colon, opening bracket) is kept; « : » when there is
 * none. `labelEnd` = length of the shortest prefix of `text` that holds the label.
 */
export function withHeaderValue(text: string, labelEnd: number, value: string): string {
  const head = text.slice(0, labelEnd);
  const rest = text.slice(labelEnd);
  const separator = /^(\s*[:：]?\s*)([(（[]\s*)?/.exec(rest);
  const colonPart = separator?.[1] ?? '';
  const bracket = separator?.[2];
  if (bracket) {
    const closing = { '(': ')', '（': '）', '[': ']' }[bracket.trim()] ?? ')';
    return `${head}${colonPart || ' '}${bracket.trim()} ${value} ${closing}`;
  }
  return `${head}${colonPart.includes(':') || colonPart.includes('：') ? colonPart : ' : '}${value}`;
}

/** 2026-11-29 → 29/11/2026. */
export function invoiceDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}
