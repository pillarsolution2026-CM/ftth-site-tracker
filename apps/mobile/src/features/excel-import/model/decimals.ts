const DECIMAL = /^(-?)(0|[1-9]\d*)(?:\.(\d+))?$/;

/** Exact sum of decimal strings (BigInt on a common scale), as the web. Invalid entries ignored. */
export function sumDecimals(values: readonly string[]): string {
  const parsed = values.flatMap((value) => {
    const match = DECIMAL.exec(value);
    return match
      ? [{ negative: match[1] === '-', integer: match[2] ?? '0', fraction: match[3] ?? '' }]
      : [];
  });
  const scale = parsed.reduce((max, entry) => Math.max(max, entry.fraction.length), 0);
  let total = BigInt(0);
  for (const entry of parsed) {
    const scaled = BigInt(entry.integer + entry.fraction.padEnd(scale, '0'));
    total += entry.negative ? -scaled : scaled;
  }
  const negative = total < BigInt(0);
  const digits = (negative ? -total : total).toString().padStart(scale + 1, '0');
  const integer = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale).replace(/0+$/, '');
  return `${negative ? '-' : ''}${integer}${fraction ? `.${fraction}` : ''}`;
}
