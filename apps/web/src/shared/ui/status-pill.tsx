import type { HTMLAttributes, ReactNode } from 'react';

export type Tone = 'neutral' | 'progress' | 'info' | 'success' | 'danger';

/** A soft tint of the status colour behind normal text: readable in light and dark mode. */
export const TONE_CLASS: Record<Tone, string> = {
  neutral: 'bg-(--status-notStarted)/15 ring-(--status-notStarted)/60',
  progress: 'bg-(--status-inProgress)/20 ring-(--status-inProgress)/70',
  info: 'bg-(--status-executed)/15 ring-(--status-executed)/60',
  success: 'bg-(--status-approved)/15 ring-(--status-approved)/60',
  danger: 'bg-(--status-rejected)/15 ring-(--status-rejected)/60',
};

interface StatusPillProps extends HTMLAttributes<HTMLSpanElement> {
  tone: Tone;
  icon: string;
  /** Turns the icon slowly (work in progress); still when the user asks for less motion. */
  spin?: boolean;
  children: ReactNode;
}

/** Icon + words on a tinted pill: the status never depends on colour alone. */
export function StatusPill({
  tone,
  icon,
  spin = false,
  className = '',
  children,
  ...rest
}: StatusPillProps) {
  return (
    <span
      data-tone={tone}
      className={`inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 text-sm font-medium ring-1 ring-inset ${TONE_CLASS[tone]} ${className}`}
      {...rest}
    >
      <span aria-hidden="true" className={spin ? 'inline-block motion-safe:animate-spin' : ''}>
        {icon}
      </span>
      <span>{children}</span>
    </span>
  );
}
