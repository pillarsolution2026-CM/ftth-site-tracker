'use client';

import {
  coreRangeOfLine,
  offeredForLine,
  type CatalogItem,
  type GroupedLines,
  type OfflineBundle,
} from '@ftth/shared';
import type { MaterialFailure } from '@/features/installed-materials/model/installed-materials-model';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { RecordingDraftState } from '../hooks/use-recording-draft';
import { mainGroupOf } from '../model/group-nav';
import {
  lineKeyOf,
  nextPerformer,
  performersOf,
  resolveLine,
  type RecordingDraft,
} from '../model/recording-draft';
import { rowNeedsBox, rowRecordsPorts } from '../model/recording-rules';
import { LineBrowser } from './line-browser';
import { LineRow } from './line-row';

interface Props {
  bundle: OfflineBundle;
  draft: RecordingDraft;
  form: Pick<RecordingDraftState, 'addLine' | 'removeLine' | 'setPerformer' | 'patchLine'>;
  items: readonly CatalogItem[];
  groups: readonly GroupedLines<CatalogItem>[] | null;
  /** The effective work date (YYYY-MM-DD). */
  day: string;
  unsyncedByContractorLine: Readonly<Record<string, string>>;
  overrunItemIds: readonly string[];
  /** No materials are offered (a «التخطيط» update). */
  planning: boolean;
  /** The element's feature type: where the material goes (cabinet, box…); null without an element. */
  featureType: string | null;
  hasCabinet: boolean;
  attempted: boolean;
  /** A refusal of the server that names the materials of one row. */
  materialFailure: { lineKey: string; failure: MaterialFailure } | null;
}

/** Browse the contract lines, then the rows added: performer, quantity and materials of each. */
export function LinesSection(props: Props) {
  const { t } = useI18n();
  const { bundle, draft, form, day } = props;
  const counts: Record<string, number> = {};
  for (const line of draft.lines) counts[line.itemId] = (counts[line.itemId] ?? 0) + 1;
  const exhausted = new Set(
    props.items.filter((item) => nextPerformer(draft, item, day) === null).map((item) => item.id),
  );
  const resetKey = `${draft.target?.kind ?? ''}:${draft.workType ?? ''}`;
  return (
    <div className="flex flex-col gap-4">
      <LineBrowser
        groups={props.groups}
        items={props.items}
        resetKey={resetKey}
        counts={counts}
        exhausted={exhausted}
        onAdd={form.addLine}
      />
      <section aria-label={t('recording.lines.addedTitle')} className="flex flex-col gap-2">
        <h3 className="m-0 text-base font-semibold">{t('recording.lines.addedTitle')}</h3>
        {draft.lines.length === 0 ? (
          <p className="m-0">{t('recording.lines.none')}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {draft.lines.map((line) => {
              const item = bundle.catalog.find((candidate) => candidate.id === line.itemId);
              if (!item) return null;
              const { quantity } = resolveLine(line, item);
              const offered = props.planning
                ? []
                : // ADR-095: a cable only inside the capacity the line names.
                  offeredForLine(
                    bundle.materials ?? [],
                    mainGroupOf(item),
                    props.featureType,
                    coreRangeOfLine(item),
                  );
              return (
                <LineRow
                  key={line.key}
                  line={line}
                  item={item}
                  quantity={quantity}
                  attempted={props.attempted}
                  performers={performersOf(item, day).filter(
                    (performer) =>
                      lineKeyOf(item.id, performer) === line.key ||
                      !draft.lines.some((other) => other.key === lineKeyOf(item.id, performer)),
                  )}
                  unsyncedByContractorLine={props.unsyncedByContractorLine}
                  offered={offered}
                  needsBox={
                    !props.planning &&
                    rowNeedsBox(line, item, props.featureType, bundle.materials ?? [])
                  }
                  recordsPorts={!props.planning && rowRecordsPorts(line, item, props.featureType)}
                  hasCabinet={props.hasCabinet}
                  materialFailure={
                    props.materialFailure?.lineKey === line.key
                      ? props.materialFailure.failure
                      : null
                  }
                  overrun={props.overrunItemIds.includes(item.id)}
                  onPerformer={(performer) => form.setPerformer(line.key, performer)}
                  onQuantity={(text) => form.patchLine(line.key, { quantity: text })}
                  onDimension={(field, text) =>
                    form.patchLine(line.key, { dimensions: { ...line.dimensions, [field]: text } })
                  }
                  onMaterials={(materials) => form.patchLine(line.key, { materials })}
                  onOdfPorts={(odfPorts) => form.patchLine(line.key, { odfPorts })}
                  onRemove={() => form.removeLine(line.key)}
                />
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
