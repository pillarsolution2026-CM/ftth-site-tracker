'use client';

import { useI18n } from '@/shared/i18n/locale-provider';
import type { StepState } from './mapping-step';

export interface StepperItem {
  anchor: string;
  title: string;
  state: StepState;
  status: string;
}

/**
 * Always on top of the mapping page: which step is next, what is done (✓) and what is missing.
 * A click scrolls to the step (`onGo` opens it first when it is collapsed). Phones show the numbers
 * and the current step's name only.
 */
export function MappingStepper({
  items,
  onGo,
}: {
  items: readonly StepperItem[];
  onGo: (anchor: string) => void;
}) {
  const { t } = useI18n();
  const current = items.findIndex((item) => item.state === 'todo');
  return (
    <nav
      aria-label={t('mapping.stepper.label')}
      className="sticky top-0 z-30 -mx-2 rounded-b-lg border border-(--color-border) bg-(--color-surface) px-2 py-2 text-(--color-text) shadow-md"
    >
      <ol className="flex items-stretch gap-1 overflow-x-auto">
        {items.map((item, index) => {
          const isCurrent = index === current;
          return (
            <li key={item.anchor} className="flex min-w-0 flex-1 items-stretch">
              <button
                type="button"
                aria-current={isCurrent ? 'step' : undefined}
                aria-label={`${index + 1}. ${item.title}: ${item.status}`}
                onClick={() => onGo(item.anchor)}
                className={`flex min-h-11 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) ${
                  isCurrent
                    ? 'bg-(--color-brand)/10 ring-2 ring-(--color-brand)'
                    : 'hover:bg-(--color-border)/40'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                    item.state === 'done'
                      ? 'bg-(--status-approved) text-white'
                      : item.state === 'todo'
                        ? 'bg-(--status-inProgress) text-(--color-text)'
                        : 'border-2 border-(--color-border)'
                  }`}
                >
                  {item.state === 'done' ? '✓' : index + 1}
                </span>
                <span
                  className={`min-w-0 flex-col leading-tight ${isCurrent ? 'flex' : 'hidden md:flex'}`}
                >
                  <span className="truncate text-sm font-semibold">{item.title}</span>
                  <span
                    className={`truncate text-xs ${
                      item.state === 'todo'
                        ? 'self-start rounded bg-(--status-inProgress)/25 px-1 font-medium'
                        : ''
                    }`}
                  >
                    {item.state === 'todo' ? <span aria-hidden="true">⚠ </span> : null}
                    {item.status}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
