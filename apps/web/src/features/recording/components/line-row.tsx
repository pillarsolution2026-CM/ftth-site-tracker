'use client';

import type { MessageKey } from '@ftth/i18n';
import {
  performerKeyOf,
  type CatalogContractor,
  type CatalogItem,
  type LinePerformer,
  type OdfPortDraft,
  type OfferedMaterial,
} from '@ftth/shared';
import { MaterialsEditor } from '@/features/installed-materials/components/materials-editor';
import { OdfPortsEditor } from '@/features/installed-materials/components/odf-ports-editor';
import type {
  MaterialDraft,
  MaterialFailure,
} from '@/features/installed-materials/model/installed-materials-model';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select } from '@/shared/ui/form-controls';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatDecimal } from '@/shared/lib/decimal';
import { mainGroupOf } from '../model/group-nav';
import { isAbove } from '../model/quantity';
import type { DimensionTexts, DraftLine } from '../model/recording-draft';
import { contractorLeft } from '../model/recording-rules';

export interface LineRowProps {
  line: DraftLine;
  item: CatalogItem;
  /** The performers this row may take (the ones not on another row of the same line). */
  performers: readonly LinePerformer[];
  /** The line's quantity as it stands now (the volume for a dimensioned line); null while invalid. */
  quantity: string | null;
  /** A save was tried: fields still empty are marked too. */
  attempted: boolean;
  unsyncedByContractorLine: Readonly<Record<string, string>>;
  /** ADR-066: what is offered under this line; empty on a planning update. */
  offered: readonly OfferedMaterial[];
  /** ADR-084: the row installs a box; it is not saved without a box material. */
  needsBox: boolean;
  /** ADR-085: the row records the box's ports in the cabinet (optional). */
  recordsPorts: boolean;
  hasCabinet: boolean;
  /** The server refused this row's materials. */
  materialFailure: MaterialFailure | null;
  /** The item would pass the work-order quantity (a warning to accept, not a block). */
  overrun: boolean;
  onPerformer: (performer: LinePerformer) => void;
  onQuantity: (text: string) => void;
  onDimension: (field: keyof DimensionTexts, text: string) => void;
  onMaterials: (materials: MaterialDraft[]) => void;
  onOdfPorts: (drafts: OdfPortDraft[]) => void;
  onRemove: () => void;
}

function contractorOf(item: CatalogItem, performer: LinePerformer): CatalogContractor | undefined {
  return performer.kind === 'contractor'
    ? item.contractors.find((c) => c.contractorLineId === performer.contractorLineId)
    : undefined;
}

const DIMENSION_FIELDS: readonly { field: keyof DimensionTexts; label: MessageKey }[] = [
  { field: 'lengthM', label: 'field.update.groups.length' },
  { field: 'widthM', label: 'field.update.groups.width' },
  { field: 'depthM', label: 'field.update.groups.depth' },
];

/** One work line: its performer, its quantity (or length × width × depth) and its materials. */
export function LineRow(props: LineRowProps) {
  const { line, item, quantity, attempted } = props;
  const { t, locale } = useI18n();
  const id = `line-${line.key}`;
  const contractor = contractorOf(item, line.performer);
  const left = contractor ? contractorLeft(contractor, props.unsyncedByContractorLine) : null;
  const performerLabel = (performer: LinePerformer): string => {
    const found = contractorOf(item, performer);
    if (!found) {
      const part = performer.kind === 'self' ? performer.scope : undefined;
      return part
        ? `${t('field.update.performerSelf')} (${part})`
        : t('field.update.performerSelf');
    }
    const left = contractorLeft(found, props.unsyncedByContractorLine);
    const scope = found.scope ? ` (${found.scope})` : '';
    return `${found.contractorName}${scope} · ${t('field.update.performerLeft', { left, unit: item.unit })}`;
  };
  const blank = (text: string) => attempted && text.trim() === '';
  const invalid = (text: string) => text.trim() !== '' && quantity === null;
  const exceeded =
    contractor !== undefined && quantity !== null && left !== null && isAbove(quantity, left);

  return (
    <li
      className="flex flex-col gap-3 rounded-md border border-(--color-border) p-3"
      data-line-row={line.key}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">
          <Ltr>{item.code}</Ltr> {item.description}
          <span className="block text-sm font-normal">{item.unit}</span>
        </span>
        <Button
          variant="outline"
          onClick={props.onRemove}
          aria-label={t('recording.line.removeTitle', { code: item.code })}
        >
          {t('recording.line.remove')}
        </Button>
      </div>
      <Select
        id={`${id}-performer`}
        label={t('recording.line.performer')}
        value={performerKeyOf(line.performer)}
        onChange={(event) => {
          const next = props.performers.find((p) => performerKeyOf(p) === event.target.value);
          if (next) props.onPerformer(next);
        }}
      >
        {props.performers.map((performer) => (
          <option key={performerKeyOf(performer)} value={performerKeyOf(performer)}>
            {performerLabel(performer)}
          </option>
        ))}
      </Select>
      {contractor?.scope === null ? (
        <p className="m-0 text-sm">{t('field.update.performerWholeLine')}</p>
      ) : null}
      {item.needsDimensions ? (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-sm">{t('field.update.groups.dimensionsHint')}</p>
          <div className="grid grid-cols-3 gap-2">
            {DIMENSION_FIELDS.map(({ field, label }) => (
              <Input
                key={field}
                id={`${id}-${field}`}
                label={t(label)}
                value={line.dimensions[field]}
                inputMode="decimal"
                dir="ltr"
                error={
                  blank(line.dimensions[field]) ||
                  (line.dimensions[field] !== '' && quantity === null)
                    ? t('field.update.groups.dimensionsInvalid')
                    : undefined
                }
                onChange={(event) => props.onDimension(field, event.target.value)}
              />
            ))}
          </div>
          <p className="m-0 text-sm">
            {t('field.update.groups.volume', { unit: item.unit })}{' '}
            <Ltr data-volume>{quantity ?? '—'}</Ltr>
          </p>
        </div>
      ) : (
        <Input
          id={`${id}-quantity`}
          label={t('recording.line.quantity', { unit: item.unit })}
          value={line.quantity}
          inputMode="decimal"
          dir="ltr"
          error={
            blank(line.quantity) || invalid(line.quantity)
              ? t('recording.line.quantityInvalid')
              : undefined
          }
          onChange={(event) => props.onQuantity(event.target.value)}
        />
      )}
      {exceeded && contractor && left !== null ? (
        <Notice kind="error">
          <span data-contractor-exceeded>
            {t('field.update.performerExceeded', {
              name: contractor.contractorName,
              left: formatDecimal(left, locale),
              unit: item.unit,
            })}
          </span>
        </Notice>
      ) : null}
      {props.overrun ? (
        <Notice kind="warning" live={false}>
          {t('field.warnings.ITEM_OVERRUN')}
        </Notice>
      ) : null}
      {props.offered.length > 0 || line.materials.length > 0 ? (
        <MaterialsEditor
          idBase={line.key}
          drafts={line.materials}
          onChange={props.onMaterials}
          offered={props.offered}
          hasCabinet={props.hasCabinet}
          line={{ main: mainGroupOf(item), quantity, needsBox: props.needsBox }}
          attempted={attempted}
          failure={props.materialFailure}
        />
      ) : null}
      {props.recordsPorts ? (
        <OdfPortsEditor idBase={line.key} drafts={line.odfPorts} onChange={props.onOdfPorts} />
      ) : null}
    </li>
  );
}
