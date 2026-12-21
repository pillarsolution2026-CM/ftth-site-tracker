/** Case-, hamza-, taa-marbuta- and alef-maqsura-insensitive form, so «احمد» finds «أحمد». */
export function searchForm(text: string): string {
  return text
    .toLocaleLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * True when every word of the query appears somewhere in the given parts (in any order), so
 * «حفر صخرية» finds «حفر خنادق … التربة الصخرية». An empty query matches everything.
 */
export function matchesSearch(
  query: string,
  parts: ReadonlyArray<string | number | null | undefined>,
): boolean {
  const words = searchForm(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const haystack = searchForm(parts.filter((part) => part != null).join(' '));
  return words.every((word) => haystack.includes(word));
}
