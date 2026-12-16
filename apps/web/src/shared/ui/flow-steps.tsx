'use client';

import { useI18n } from '@/shared/i18n/locale-provider';

export type FlowStepState = 'done' | 'current' | 'running' | 'failed' | 'todo';

export interface FlowStepItem {
  key: string;
  label: string;
  state: FlowStepState;
}

const CIRCLE: Record<FlowStepState, string> = {
  done: 'bg-(--status-approved) text-white',
  current: 'bg-(--color-brand) text-(--color-brandContrast) ring-4 ring-(--color-brand)/25',
  running: 'bg-(--status-inProgress) text-(--color-text)',
  failed: 'bg-(--status-rejected) text-white',
  todo: 'border-2 border-(--color-border) dark:border-white/25',
};

/**
 * The numbered steps of one drawing (رفع → ربط → بناء → مراجعة → نشر): what is done (✓), the step
 * to do now, what is running or failed. Fits a phone: five equal columns, short labels.
 */
export function FlowSteps({ label, items }: { label: string; items: readonly FlowStepItem[] }) {
  const { t } = useI18n();
  return (
    <ol aria-label={label} className="m-0 grid list-none grid-cols-5 gap-1 p-0">
      {items.map((item, index) => {
        const icon =
          item.state === 'done'
            ? '✓'
            : item.state === 'failed'
              ? '✕'
              : item.state === 'running'
                ? '⟳'
                : String(index + 1);
        return (
          <li
            key={item.key}
            data-step={item.key}
            data-state={item.state}
            aria-current={item.state === 'current' ? 'step' : undefined}
            className="relative flex min-w-0 flex-col items-center gap-1 text-center"
          >
            {index > 0 ? (
              <span
                aria-hidden="true"
                className={`absolute top-3.5 start-[calc(-50%+1rem)] h-0.5 w-[calc(100%-1.75rem)] ${
                  item.state === 'todo'
                    ? 'bg-(--color-border) dark:bg-white/20'
                    : 'bg-(--status-approved)'
                }`}
              />
            ) : null}
            <span
              aria-hidden="true"
              className={`relative z-10 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${CIRCLE[item.state]}`}
            >
              <span
                className={item.state === 'running' ? 'inline-block motion-safe:animate-spin' : ''}
              >
                {icon}
              </span>
            </span>
            <span
              className={`text-xs leading-tight ${
                item.state === 'current' || item.state === 'failed' ? 'font-bold' : 'opacity-80'
              }`}
            >
              {item.label}
              <span className="sr-only"> — {t(`flow.state.${item.state}`)}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
