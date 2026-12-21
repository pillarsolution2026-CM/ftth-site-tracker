/**
 * One entry of a side or top menu: a 44px row with no underline. The current page is a solid
 * brand row (and `aria-current`), the others turn a light brand tint on hover.
 */
export function navItemClass(active: boolean): string {
  return (
    'flex min-h-11 items-center gap-2 rounded-lg px-3 transition-colors motion-reduce:transition-none ' +
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) ' +
    (active
      ? 'bg-(--color-brand) font-semibold text-(--color-brandContrast) shadow-sm'
      : 'font-medium text-(--color-text) hover:bg-(--color-brand)/10 hover:text-(--color-link)')
  );
}
