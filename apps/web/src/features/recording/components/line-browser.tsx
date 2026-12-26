'use client';

import type { CatalogItem, GroupedLines } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Ltr } from '@/shared/ui/ltr';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatDecimal } from '@/shared/lib/decimal';
import { useGroupPath } from '../hooks/use-group-path';
import { groupView } from '../model/group-nav';

interface Props {
  /** Null: an older server sent no element map, so the flat list of the activity is shown. */
  groups: readonly GroupedLines<CatalogItem>[] | null;
  items: readonly CatalogItem[];
  /** Changes when the element or the activity changes (back to the top level). */
  resetKey: string;
  /** Rows already added per item. */
  counts: Readonly<Record<string, number>>;
  /** Items every performer of which is already on a row. */
  exhausted: ReadonlySet<string>;
  onAdd: (item: CatalogItem) => void;
}

const ROW =
  'flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-(--color-border) px-3 text-start ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

function ItemRow({
  item,
  count,
  exhausted,
  onAdd,
}: {
  item: CatalogItem;
  count: number;
  exhausted: boolean;
  onAdd: () => void;
}) {
  const { t, locale } = useI18n();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-t border-(--color-border) py-2 first:border-t-0">
      <span className="min-w-0 flex-1">
        <Ltr className="font-semibold">{item.code}</Ltr> {item.description}
        <span className="block text-sm">
          {/* User test item 38: the quantity is the work order's line, not the contract's; the
              same words as the phone («المسجّل … من …»). */}
          {t('recording.lines.recordedOf', {
            quantity: formatDecimal(item.quantity, locale),
            recorded: formatDecimal(item.recordedQuantity, locale),
            unit: item.unit,
          })}
          {count > 0 ? ` · ${t('recording.lines.added', { count })}` : ''}
        </span>
      </span>
      <Button
        variant="outline"
        disabled={exhausted}
        onClick={onAdd}
        aria-label={t('recording.lines.addTitle', { code: item.code })}
      >
        {t('recording.lines.add')}
      </Button>
    </li>
  );
}

/** main group › sub group › lines (ADR-056), or the flat list when the server sends no map. */
export function LineBrowser({ groups, items, resetKey, counts, exhausted, onAdd }: Props) {
  const { t } = useI18n();
  const nav = useGroupPath(resetKey);
  const rows = (lines: readonly CatalogItem[]) => (
    <ul className="m-0 list-none p-0">
      {lines.map((item) => (
        <ItemRow
          key={item.id}
          item={item}
          count={counts[item.id] ?? 0}
          exhausted={exhausted.has(item.id)}
          onAdd={() => onAdd(item)}
        />
      ))}
    </ul>
  );

  if (groups === null) {
    return items.length === 0 ? <p className="m-0">{t('recording.lines.noItems')}</p> : rows(items);
  }
  if (groups.length === 0) return <p className="m-0">{t('field.update.groups.noGroups')}</p>;

  const view = groupView(groups, nav.path);
  const names = (
    entries: { name: string; lines: CatalogItem[] }[],
    open: (name: string) => void,
  ) => (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {entries.map((entry) => (
        <li key={entry.name}>
          <button type="button" className={ROW} onClick={() => open(entry.name)}>
            <span className="font-semibold">{entry.name}</span>
            <span className="text-sm">
              {t('field.update.groups.lineCount', { count: entry.lines.length })}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
  const crumbs =
    view.level === 'main' ? null : (
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={nav.back}>
          {t('field.update.groups.up')}
        </Button>
        <span aria-label={t('recording.lines.path')} className="font-semibold">
          {view.main}
          {view.level === 'lines' ? ` › ${view.sub}` : ''}
        </span>
      </div>
    );
  return (
    <div className="flex flex-col gap-2">
      {crumbs}
      {view.level === 'main' ? names(view.mains, nav.openMain) : null}
      {view.level === 'sub' ? (
        <>
          {names(view.subs, nav.openSub)}
          {view.direct.length > 0 ? rows(view.direct) : null}
        </>
      ) : null}
      {view.level === 'lines' ? rows(view.lines) : null}
    </div>
  );
}
