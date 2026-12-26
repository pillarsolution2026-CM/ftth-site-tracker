'use client';

import {
  executedStretches,
  sitsAtOnePlace,
  type CatalogItem,
  type DrawingState,
  type LinePart,
  type ProjectXY,
} from '@ftth/shared';
import type { Polyline } from '@ftth/geo';
import { Button } from '@/shared/ui/button';
import { Ltr } from '@/shared/ui/ltr';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { DrawingBackground } from '../model/drawing-background';
import { partOfLine } from '../model/part-draft';
import type { RecordingDraft } from '../model/recording-draft';
import { PartPicker } from './part-picker';

export interface PartSectionProps {
  draft: RecordingDraft;
  catalog: readonly CatalogItem[];
  routeId: string;
  /** The way of the route: from the drawing state, else the route's own line of the bundle. */
  line: Polyline;
  /** The drawing state; null when it could not be read (no executed stretches are drawn). */
  state: DrawingState | null;
  background: DrawingBackground | null;
  /** A save was tried: a line still without a part is marked. */
  attempted: boolean;
  onCommon: (part: LinePart | null) => void;
  onLine: (key: string, part: LinePart | null) => void;
  onShare: (key: string) => void;
}

const stretchesOf = (
  state: DrawingState | null,
  routeId: string,
  itemIds: readonly string[],
): readonly (readonly ProjectXY[])[] =>
  state === null ? [] : itemIds.flatMap((itemId) => executedStretches(state, routeId, itemId));

/**
 * «الجزء المنفّذ» of the lines on a route (ADR-097): one part for the whole recording, and each
 * line may have another one. The picture gives the place only; the quantity stays what is typed.
 */
export function PartSection(props: PartSectionProps) {
  const { t } = useI18n();
  const { draft, catalog } = props;
  const itemOf = (id: string) => catalog.find((item) => item.id === id);
  const sharing = draft.lines.filter((line) => line.ownPart !== true);
  const onePlace = (ids: readonly string[]) =>
    ids.length > 0 &&
    ids.every((id) => (itemOf(id) ? sitsAtOnePlace(itemOf(id) as CatalogItem) : false));
  const missing = (part: LinePart | null) => props.attempted && part === null;
  return (
    <div className="flex flex-col gap-4" data-part-section>
      {sharing.length > 0 ? (
        <section className="flex flex-col gap-2" aria-label={t('executedPart.sameForAll')}>
          {draft.lines.length > 1 ? (
            <h3 className="m-0 text-base font-semibold">{t('executedPart.sameForAll')}</h3>
          ) : null}
          <PartPicker
            id="part-common"
            line={props.line}
            value={draft.part}
            onChange={props.onCommon}
            onePlaceFirst={onePlace(sharing.map((line) => line.itemId))}
            background={props.background}
            executed={stretchesOf(
              props.state,
              props.routeId,
              sharing.map((line) => line.itemId),
            )}
          />
          {missing(draft.part) ? (
            <p className="m-0 font-semibold" role="alert">
              ⚠ {t('executedPart.required')}
            </p>
          ) : null}
        </section>
      ) : null}
      {draft.lines.length > 1 || draft.lines.some((line) => line.ownPart === true) ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {draft.lines.map((line) => {
            const item = itemOf(line.itemId);
            const part = partOfLine(draft, line);
            return (
              <li
                key={line.key}
                className="flex flex-col gap-2 border-t border-(--color-border) pt-2"
                data-part-line={line.key}
              >
                <span className="flex flex-wrap items-center gap-2">
                  <Ltr className="font-semibold">{item?.code ?? line.key}</Ltr>
                  <span className="text-sm">
                    {t('executedPart.title')}:{' '}
                    {part ? t(`executedPart.${part.kind}`) : t('executedPart.none')}
                  </span>
                  {line.ownPart === true ? (
                    <Button variant="outline" onClick={() => props.onShare(line.key)}>
                      {t('executedPart.asAll')}
                    </Button>
                  ) : (
                    <Button variant="outline" onClick={() => props.onLine(line.key, null)}>
                      {t('executedPart.otherForLine')}
                    </Button>
                  )}
                </span>
                {line.ownPart === true ? (
                  <>
                    <PartPicker
                      id={`part-${line.key}`}
                      line={props.line}
                      value={part}
                      onChange={(next) => props.onLine(line.key, next)}
                      onePlaceFirst={onePlace([line.itemId])}
                      background={props.background}
                      executed={stretchesOf(props.state, props.routeId, [line.itemId])}
                    />
                    {missing(part) ? (
                      <p className="m-0 font-semibold" role="alert">
                        ⚠ {t('executedPart.required')}
                      </p>
                    ) : null}
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
