import type {
  HTMLAttributes,
  TableHTMLAttributes,
  ThHTMLAttributes,
  TdHTMLAttributes,
} from 'react';

/** Horizontally scrollable table; headers align to the start edge (RTL aware). */
export function Table({ className = '', ...rest }: TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="overflow-x-auto rounded-xl border border-(--color-border) bg-(--color-surface) shadow-(--shadow-card)">
      <table
        className={`w-full border-collapse text-start text-sm [&_tbody_tr:last-child>td]:border-b-0 [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-(--color-surfaceMuted)/60 ${className}`}
        {...rest}
      />
    </div>
  );
}

export function Th({ className = '', ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope="col"
      className={`border-b border-(--color-border) bg-(--color-surfaceMuted) px-3 py-2.5 text-start text-[13px] font-semibold whitespace-nowrap text-(--color-textMuted) ${className}`}
      {...rest}
    />
  );
}

export function Td({ className = '', ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={`border-b border-(--color-border) px-3 py-2.5 align-top ${className}`}
      {...rest}
    />
  );
}

export function PageHeader({ className = '', ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`mb-5 flex flex-wrap items-center justify-between gap-3 [&_h1]:text-2xl [&_h1]:leading-tight [&_h1]:font-bold ${className}`}
      {...rest}
    />
  );
}
