import type { ReactNode } from 'react';

type Kind = 'error' | 'warning' | 'info' | 'success';

const STYLE: Record<Kind, { icon: string; tone: string }> = {
  error: { icon: '⚠', tone: 'border-(--status-rejected) bg-(--status-rejected)/8' },
  warning: { icon: '▲', tone: 'border-(--status-inProgress) bg-(--status-inProgress)/10' },
  info: { icon: 'ℹ', tone: 'border-(--status-executed) bg-(--status-executed)/8' },
  success: { icon: '✓', tone: 'border-(--status-approved) bg-(--status-approved)/8' },
};

interface NoticeProps {
  kind: Kind;
  children: ReactNode;
  className?: string;
  /** Errors interrupt screen readers; the rest are polite. */
  live?: boolean;
}

/** Message with an icon, a soft tint and a start border: the kind is never carried by colour alone. */
export function Notice({ kind, children, className = '', live = true }: NoticeProps) {
  const { icon, tone } = STYLE[kind];
  return (
    <div
      role={live ? (kind === 'error' ? 'alert' : 'status') : undefined}
      className={`flex items-start gap-2 rounded-lg border border-s-4 border-(--color-border) ${tone} px-3 py-2.5 text-sm ${className}`}
    >
      <span aria-hidden="true" className="font-bold">
        {icon}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
