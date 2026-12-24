'use client';

import type { MessageKey } from '@ftth/i18n';
import {
  EMPTY_ODF_PORT_DRAFT,
  ODF_PORT_LIMITS,
  readOdfPortDrafts,
  type OdfPortDraft,
} from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { useI18n } from '@/shared/i18n/locale-provider';

const FIELDS: readonly { field: keyof OdfPortDraft; label: MessageKey }[] = [
  { field: 'odf', label: 'odfPorts.odf' },
  { field: 'cassette', label: 'odfPorts.cassette' },
  { field: 'from', label: 'odfPorts.from' },
  { field: 'to', label: 'odfPorts.to' },
];

/** The rows to show: one blank row when nothing is typed yet. */
export const portRows = (drafts: readonly OdfPortDraft[] | undefined): OdfPortDraft[] =>
  drafts && drafts.length > 0 ? [...drafts] : [{ ...EMPTY_ODF_PORT_DRAFT }];

interface Props {
  idBase: string;
  drafts: readonly OdfPortDraft[] | undefined;
  onChange: (drafts: OdfPortDraft[]) => void;
}

/**
 * ADR-085: where the box's cable lands in the cabinet — ODF, cassette, ports from–to — one row
 * per cassette. Optional; shown only under a line that records them. A row with a problem says so
 * at once.
 */
export function OdfPortsEditor({ idBase, drafts, onChange }: Props) {
  const { t } = useI18n();
  const rows = portRows(drafts);
  const read = readOdfPortDrafts(rows);
  const problemRow = 'problem' in read ? read.row : null;
  const set = (index: number, field: keyof OdfPortDraft, value: string) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  return (
    <fieldset
      className="m-0 flex flex-col gap-2 rounded-lg border border-(--color-border) p-3"
      data-odf-ports
    >
      <legend className="px-1 text-sm font-semibold">{t('odfPorts.title')}</legend>
      {rows.map((row, index) => (
        <div key={index} className="flex flex-col gap-1" data-odf-port-row={index}>
          <div className="grid grid-cols-4 gap-2">
            {FIELDS.map(({ field, label }) => (
              <Input
                key={field}
                id={`${idBase}-odf-${String(index)}-${field}`}
                label={t(label)}
                value={row[field]}
                inputMode="numeric"
                dir="ltr"
                className="w-full min-w-0"
                aria-invalid={problemRow === index ? true : undefined}
                onChange={(event) => set(index, field, event.target.value)}
              />
            ))}
          </div>
          {problemRow === index && 'problem' in read ? (
            <p
              className="m-0 flex items-center gap-1 text-sm text-(--status-rejected)"
              role="alert"
            >
              <span aria-hidden="true">⚠</span>
              <span>
                {t(`odfPorts.problems.${read.problem}`, {
                  odf: ODF_PORT_LIMITS.odf,
                  cassette: ODF_PORT_LIMITS.cassette,
                })}
              </span>
            </p>
          ) : null}
          {rows.length > 1 ? (
            <button
              type="button"
              className="self-start text-sm text-(--color-link) underline"
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            >
              {t('odfPorts.remove')}
            </button>
          ) : null}
        </div>
      ))}
      {rows.length < ODF_PORT_LIMITS.ranges ? (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => onChange([...rows, { ...EMPTY_ODF_PORT_DRAFT }])}
        >
          {t('odfPorts.add')}
        </Button>
      ) : null}
    </fieldset>
  );
}
