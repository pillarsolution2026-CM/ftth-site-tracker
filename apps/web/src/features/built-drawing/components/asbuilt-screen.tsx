'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { EditList } from '@/features/asbuilt-review/components/edit-list';
import { useI18n } from '@/shared/i18n/locale-provider';
import { ASBUILT_TABS, withQuery, type AsBuiltTab } from '../model/url-state';
import { BuiltDrawingTab } from './built-drawing-tab';

/**
 * The As-Built page: «رسمة الأزبلت» (default) and the list of edits for review. The tab is kept in
 * the address (`?tab=`) as the drawing is (`?drawing=`).
 */
export function AsBuiltScreen({
  projectId,
  initialTab,
  initialDrawingId,
}: {
  projectId: string;
  initialTab: AsBuiltTab;
  initialDrawingId: string | null;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<AsBuiltTab>(initialTab);
  const refs = useRef<Partial<Record<AsBuiltTab, HTMLButtonElement | null>>>({});

  const choose = (next: AsBuiltTab) => {
    setTab(next);
    if (typeof window === 'undefined') return;
    const search = withQuery(window.location.search, { tab: next === 'drawing' ? null : next });
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${search}`);
  };

  // Arrow keys move between tabs (WAI-ARIA tabs); in RTL the arrows are mirrored.
  const onKey = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    const dirStep = document.documentElement.dir === 'rtl' ? -step : step;
    const next = ASBUILT_TABS[(index + dirStep + ASBUILT_TABS.length) % ASBUILT_TABS.length];
    if (next) {
      choose(next);
      refs.current[next]?.focus();
      event.preventDefault();
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label={t('builtDrawing.tabs.label')}
        className="flex flex-wrap gap-1"
      >
        {ASBUILT_TABS.map((name, index) => (
          <button
            key={name}
            ref={(element) => {
              refs.current[name] = element;
            }}
            role="tab"
            type="button"
            id={`asbuilt-tab-${name}`}
            aria-selected={tab === name}
            aria-controls={`asbuilt-panel-${name}`}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => choose(name)}
            onKeyDown={(event) => onKey(event, index)}
            className={
              'min-h-11 rounded-md border px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) ' +
              (tab === name
                ? 'border-transparent bg-(--color-brand) text-(--color-brandContrast)'
                : 'border-(--color-border) text-(--color-link)')
            }
          >
            {t(`builtDrawing.tabs.${name}`)}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`asbuilt-panel-${tab}`}
        aria-labelledby={`asbuilt-tab-${tab}`}
        tabIndex={0}
        className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
      >
        {tab === 'drawing' ? (
          <BuiltDrawingTab projectId={projectId} initialDrawingId={initialDrawingId} />
        ) : (
          <EditList projectId={projectId} />
        )}
      </div>
    </div>
  );
}
