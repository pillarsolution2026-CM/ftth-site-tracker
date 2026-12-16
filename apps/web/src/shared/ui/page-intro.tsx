import Link from 'next/link';
import type { HTMLAttributes, ReactNode } from 'react';

/** A surface that follows the colour scheme (Card stays light everywhere for older screens). */
export const PANEL =
  'rounded-xl border border-(--color-border) bg-(--color-surface) text-(--color-text) shadow-sm dark:border-white/15 dark:bg-(--color-surfaceDark) dark:text-(--color-textDark)';

/** Link colour with enough contrast on both schemes. */
export const LINK_TEXT = 'text-(--color-brand) dark:text-sky-300';

export const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

export function Panel({ className = '', ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`${PANEL} p-4 sm:p-5 ${className}`} {...rest} />;
}

/**
 * The top of a page: an icon, the title, one plain line of what the page is for, and the page's
 * single main action at the end.
 */
export function PageIntro({
  icon,
  title,
  lead,
  back,
  meta,
  action,
}: {
  icon: string;
  title: ReactNode;
  lead: ReactNode;
  back?: { href: string; label: string };
  /** Badges under the title (kind, status…). */
  meta?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header
      className={`${PANEL} mb-5 overflow-hidden bg-linear-to-l from-(--color-brand)/10 via-transparent to-transparent p-4 sm:p-6 rtl:bg-linear-to-r`}
    >
      {back ? (
        <Link
          href={back.href}
          className={`mb-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium ${LINK_TEXT} ${FOCUS}`}
        >
          <span aria-hidden="true" className="rtl:-scale-x-100">
            ←
          </span>
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-start gap-4">
        <span
          aria-hidden="true"
          className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl bg-(--color-brand) text-2xl text-(--color-brandContrast) shadow-md"
        >
          {icon}
        </span>
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
          <h1 className="text-2xl leading-tight font-bold">{title}</h1>
          <p className="text-base opacity-80">{lead}</p>
          {meta ? <div className="mt-2 flex flex-wrap items-center gap-2">{meta}</div> : null}
        </div>
        {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
      </div>
    </header>
  );
}

/** What to do when there is nothing yet: an icon, a plain title, one line and the next action. */
export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: string;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div
      className={`${PANEL} flex flex-col items-center gap-2 border-dashed px-4 py-10 text-center shadow-none`}
    >
      <span
        aria-hidden="true"
        className="inline-flex size-14 items-center justify-center rounded-full bg-(--color-brand)/10 text-3xl"
      >
        {icon}
      </span>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-prose opacity-80">{text}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
