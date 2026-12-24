/**
 * ADR-086: a box in the cross-connection missing list and in the ODF ports refusal reads
 * «Box 1 (1-4/1)»: the drawing's reading the sheet goes by, then the code the supervisor picks the
 * box by on the phone and the web. A box with no reading is already named by its code alone.
 */
export function boxLabel(name: string, code: string | null): string {
  const trimmed = code?.trim() || null;
  return trimmed === null || trimmed === name ? name : `${name} (${trimmed})`;
}
