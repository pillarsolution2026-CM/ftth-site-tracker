'use client';

import { useId, useState, type ReactNode } from 'react';
import { Card } from '@/shared/ui/card';
import { useI18n } from '@/shared/i18n/locale-provider';

export type StepState = 'done' | 'todo' | 'info';

/** One numbered step of the mapping page: number, title, a short status, optional show / hide. */
export function MappingStep({
  number,
  title,
  state,
  status,
  collapsible = false,
  defaultOpen = true,
  open: openProp,
  onOpenChange,
  anchor,
  children,
}: {
  number?: number;
  title: string;
  state: StepState;
  status?: string | null;
  /** A «اعرض / اخفي» button under the title; closed steps keep their edits. */
  collapsible?: boolean;
  defaultOpen?: boolean;
  /** Controlled open state (the stepper opens a step before scrolling to it). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The element id the stepper scrolls to. */
  anchor?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const open = openProp ?? ownOpen;
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  };
  const id = useId();
  const shown = !collapsible || open;
  return (
    <Card
      id={anchor}
      aria-labelledby={`${id}-title`}
      role="region"
      className="flex scroll-mt-28 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        {number !== undefined ? (
          <span
            aria-hidden="true"
            className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
              state === 'done'
                ? 'bg-(--status-approved) text-white'
                : 'border-2 border-(--color-brand) text-(--color-brand)'
            }`}
          >
            {state === 'done' ? '✓' : number}
          </span>
        ) : null}
        <h2 id={`${id}-title`} className="text-lg font-semibold">
          {title}
        </h2>
        {status ? (
          <span
            className={`rounded-full px-2 py-0.5 text-sm ${
              state === 'todo' ? 'bg-(--status-inProgress)/20' : 'bg-(--color-border)/40'
            }`}
          >
            {status}
          </span>
        ) : null}
      </div>
      {collapsible ? (
        <div>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-body`}
            className="inline-flex min-h-11 items-center gap-1 text-(--color-brand) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
            onClick={() => setOpen(!open)}
          >
            <span aria-hidden="true">{open ? '▾' : '▸'}</span>
            {t(open ? 'mapping.step.hide' : 'mapping.step.show')}
          </button>
        </div>
      ) : null}
      <div id={`${id}-body`} hidden={!shown} className="flex flex-col gap-6">
        {children}
      </div>
    </Card>
  );
}
