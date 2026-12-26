import type { CrossConnectionBoxValues, CrossConnectionSheetResponse } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';

/**
 * ADR-089: the values of a cabinet's cross-connection sheet on the web page, in the same groups
 * and headings as the Excel file, without the columns filled outside the system. The box table is
 * split into three views so every view fits a screen without crowding.
 */

/** One cell: text as shown, null = empty (its reason is in the missing list). */
export type SheetCell = string | null;

export interface SheetColumn<T> {
  key: string;
  label: MessageKey;
  value: (row: T) => SheetCell;
  /** Free text that may wrap inside its cell (an address); every other cell stays on one line. */
  wrap?: boolean;
  /** Codes, numbers and coordinates: left-to-right inside RTL text. */
  ltr?: boolean;
  /** ADR-095: a tube colour code, shown by its name in the page's language. */
  colour?: boolean;
}

export interface SheetGroup<T> {
  key: string;
  label: MessageKey;
  columns: readonly SheetColumn<T>[];
}

type Cabinet = CrossConnectionSheetResponse['cabinet'];

const text = (value: string | number | null): SheetCell => (value === null ? null : String(value));
/** Coordinates with six decimals (about 10 cm). */
export const coordinate = (value: number | null): SheetCell =>
  value === null ? null : value.toFixed(6);

const col = <T>(
  key: string,
  label: MessageKey,
  value: (row: T) => SheetCell,
  options: { wrap?: boolean; ltr?: boolean; colour?: boolean } = { ltr: true },
): SheetColumn<T> => ({ key, label, value, ...options });

export const CABINET_GROUPS: readonly SheetGroup<Cabinet>[] = [
  {
    key: 'cabinet',
    label: 'crossConnection.sheet.group.cabinet',
    columns: [
      col('lat', 'crossConnection.sheet.col.lat', (c) => coordinate(c.lat)),
      col('lng', 'crossConnection.sheet.col.lng', (c) => coordinate(c.lng)),
      col('address', 'crossConnection.sheet.col.address', (c) => c.address, { wrap: true }),
      col('boxCount', 'crossConnection.sheet.col.boxCount', (c) => text(c.boxCount)),
    ],
  },
  {
    key: 'feeder',
    label: 'crossConnection.sheet.group.feeder',
    columns: [
      col('cores', 'crossConnection.sheet.col.cores', (c) => text(c.feeder.cores)),
      col('length', 'crossConnection.sheet.col.length', (c) => c.feeder.length),
      col('start', 'crossConnection.sheet.col.start', (c) => c.feeder.start),
      col('end', 'crossConnection.sheet.col.end', (c) => c.feeder.end),
    ],
  },
  {
    key: 'feederBundle',
    label: 'crossConnection.sheet.group.feederBundle',
    columns: [
      col('no', 'crossConnection.sheet.col.no', (c) => text(c.feederBundle.no)),
      col('type', 'crossConnection.sheet.col.type', (c) => c.feederBundle.type),
      col('length', 'crossConnection.sheet.col.length', (c) => c.feederBundle.length),
      col('start', 'crossConnection.sheet.col.start', (c) => c.feederBundle.start),
      col('end', 'crossConnection.sheet.col.end', (c) => c.feederBundle.end),
    ],
  },
  {
    key: 'inside',
    label: 'crossConnection.sheet.group.inside',
    columns: [
      col('odf1Cassette', 'crossConnection.sheet.col.odf1Cassette', (c) => c.odf1Cassette),
      col('odf1Capacity', 'crossConnection.sheet.col.odf1Capacity', (c) => text(c.odf1Capacity)),
      col('connection', 'crossConnection.sheet.col.connection', (c) => c.connection),
      col('lgx', 'crossConnection.sheet.col.lgx', (c) => c.lgx),
      col('odf2Capacity', 'crossConnection.sheet.col.odf2Capacity', (c) => text(c.odf2Capacity)),
    ],
  },
];

export const SHEET_VIEWS = ['ports', 'box', 'cable'] as const;
export type SheetView = (typeof SHEET_VIEWS)[number];
export const viewLabel = (view: SheetView): MessageKey => `crossConnection.sheet.view.${view}`;

type Box = CrossConnectionBoxValues;

export const BOX_GROUPS: Readonly<Record<SheetView, readonly SheetGroup<Box>[]>> = {
  ports: [
    {
      key: 'passiveOdf',
      label: 'crossConnection.sheet.group.passiveOdf',
      columns: [col('port', 'crossConnection.sheet.col.port', (b) => text(b.passiveOdfPort))],
    },
    {
      key: 'odf1In',
      label: 'crossConnection.sheet.group.odf1In',
      columns: [
        col('cassette', 'crossConnection.sheet.col.odf1Cassette', (b) => b.odf1Cassette),
        col('port', 'crossConnection.sheet.col.port', (b) => text(b.odf1Port)),
      ],
    },
    {
      key: 'lgx',
      label: 'crossConnection.sheet.group.lgx',
      columns: [
        col('no', 'crossConnection.sheet.col.no', (b) => text(b.lgxNo)),
        col('capacity', 'crossConnection.sheet.col.capacity', (b) => b.lgxCapacity),
        col('port', 'crossConnection.sheet.col.port', (b) => text(b.lgxPort)),
      ],
    },
    {
      key: 'odf2Out',
      label: 'crossConnection.sheet.group.odf2Out',
      columns: [
        col('cassette', 'crossConnection.sheet.col.odf2Cassette', (b) => b.odf2Cassette),
        col('port', 'crossConnection.sheet.col.port', (b) => text(b.odf2Port)),
        col('fibers', 'crossConnection.sheet.col.fibers', (b) => b.odf2Connection),
      ],
    },
  ],
  box: [
    {
      key: 'box',
      label: 'crossConnection.sheet.group.box',
      columns: [
        col('number', 'crossConnection.sheet.col.boxNumber', (b) => b.numberText),
        col('type', 'crossConnection.sheet.col.type', (b) => b.type),
        col('capacity', 'crossConnection.sheet.col.capacity', (b) => text(b.capacity)),
        col('address', 'crossConnection.sheet.col.address', (b) => b.address, { wrap: true }),
        col('lat', 'crossConnection.sheet.col.lat', (b) => coordinate(b.lat)),
        col('lng', 'crossConnection.sheet.col.lng', (b) => coordinate(b.lng)),
      ],
    },
  ],
  cable: [
    {
      key: 'boxCable',
      label: 'crossConnection.sheet.group.boxCable',
      columns: [
        col('cores', 'crossConnection.sheet.col.cores', (b) => text(b.cable.cores)),
        col('length', 'crossConnection.sheet.col.length', (b) => b.cable.length),
        col('start', 'crossConnection.sheet.col.start', (b) => b.cable.start),
        col('end', 'crossConnection.sheet.col.end', (b) => b.cable.end),
      ],
    },
    {
      key: 'boxBundle',
      label: 'crossConnection.sheet.group.boxBundle',
      columns: [
        col('no', 'crossConnection.sheet.col.no', (b) => text(b.bundle.no)),
        col('type', 'crossConnection.sheet.col.type', (b) => b.bundle.type),
        col('colour', 'crossConnection.sheet.col.colour', (b) => b.tubeColour, {
          ltr: false,
          colour: true,
        }),
        col('length', 'crossConnection.sheet.col.length', (b) => b.bundle.length),
        col('start', 'crossConnection.sheet.col.start', (b) => b.bundle.start),
        col('end', 'crossConnection.sheet.col.end', (b) => b.bundle.end),
      ],
    },
  ],
};
