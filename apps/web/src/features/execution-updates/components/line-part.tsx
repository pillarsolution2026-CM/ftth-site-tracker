'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  buildDrawingState,
  routeLineOf,
  sitsAtOnePlace,
  type LinePart,
  type UpdateListItem,
  type UpdateListLine,
} from '@ftth/shared';
import { PartPicker } from '@/features/recording/components/part-picker';
import { useDrawingStateQuery } from '@/features/recording/api/queries';
import { recordingApi } from '@/features/recording/api/recording-api';
import { Button } from '@/shared/ui/button';
import { useI18n } from '@/shared/i18n/locale-provider';

/** ADR-097: the part of the route a works line was done on, said in words. */
export function partWord(part: LinePart): 'whole' | 'between' | 'point' {
  return part.kind;
}

/**
 * «الجزء المنفّذ: المسار كله / جزء منه / مكان واحد» of a line, and «عرض على الرسمة» to the As-Built
 * page of the drawing, with the element picked. The part never says a quantity.
 */
export function LinePartText({
  projectId,
  update,
  line,
}: {
  projectId: string;
  update: UpdateListItem;
  line: UpdateListLine;
}) {
  const { t, locale } = useI18n();
  if (line.part === null) return null;
  const href =
    update.drawingId && update.featureId
      ? `/${locale}/projects/${projectId}/asbuilt?drawing=${update.drawingId}&element=${update.featureId}`
      : null;
  return (
    <span className="text-sm" data-line-part={line.part.kind}>
      {t('executedPart.title')}:{' '}
      <span className="font-semibold">{t(`executedPart.${partWord(line.part)}`)}</span>
      {href ? (
        <>
          {' · '}
          <Link href={href} className="underline">
            {t('design.boxTypes.showOnDrawing')}
          </Link>
        </>
      ) : null}
    </span>
  );
}

/**
 * A returned line of a route may change its part (the same picker as the recording page; leaving
 * it alone keeps the part in force). The picture needs the drawing state: when it cannot be read
 * the part stays as it is.
 */
export function CorrectionPart({
  projectId,
  update,
  line,
  value,
  onChange,
}: {
  projectId: string;
  update: UpdateListItem;
  line: UpdateListLine;
  value: LinePart | null;
  onChange: (part: LinePart | null) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const drawingId = update.drawingId ?? null;
  const query = useDrawingStateQuery(recordingApi, projectId, open ? drawingId : null);
  const route = useMemo(() => {
    if (!query.data || !update.featureId) return null;
    return routeLineOf(buildDrawingState(query.data), update.featureId);
  }, [query.data, update.featureId]);
  if (update.featureType !== 'route' || line.role !== 'work' || drawingId === null) return null;
  const shown = value ?? line.part;
  return (
    <div className="flex flex-col gap-2" data-correction-part>
      <span className="text-sm font-semibold">
        {t('executedPart.title')}:{' '}
        {shown ? t(`executedPart.${partWord(shown)}`) : t('executedPart.none')}
      </span>
      {open ? (
        route ? (
          <PartPicker
            id={`correct-${update.id}-${line.lineNo}`}
            line={route}
            value={value ?? line.part}
            onChange={onChange}
            onePlaceFirst={sitsAtOnePlace({
              group: line.mainGroup ? { main: line.mainGroup, sub: null } : null,
              description: line.itemDescription,
            })}
          />
        ) : null
      ) : (
        <Button variant="outline" onClick={() => setOpen(true)}>
          {t('executedPart.again')}
        </Button>
      )}
    </div>
  );
}
