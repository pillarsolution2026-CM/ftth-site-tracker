/**
 * One entry of a side or top menu: a 44px row with no underline, an icon and its label. The
 * current page is a solid brand row with an amber mark on its start edge (and `aria-current`);
 * the others turn a light brand tint on hover, and their icon takes the brand colour.
 */
export function navItemClass(active: boolean): string {
  return (
    'group relative flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-1.5 leading-snug transition-colors motion-reduce:transition-none ' +
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) ' +
    (active
      ? 'bg-linear-to-l from-(--color-brand) to-(--color-brandHover) font-semibold text-(--color-brandContrast) shadow-sm ' +
        'before:absolute before:inset-y-2 before:start-0 before:w-1 before:rounded-full before:bg-(--color-accent) before:content-[""] rtl:bg-linear-to-r'
      : 'font-medium text-(--color-text) hover:bg-(--color-brand)/10 hover:text-(--color-link) [&>svg]:text-(--color-textMuted) [&>svg]:transition-colors hover:[&>svg]:text-(--color-link)')
  );
}
