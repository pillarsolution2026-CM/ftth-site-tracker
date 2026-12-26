import {
  buildCertificateExport,
  type CertificateNumberRow,
  type CertificateScope,
  type DrawingExportModel,
  type MappingRule,
} from '@ftth/shared';
import type { SiteDrawing } from './certificate-readiness.js';

/** What a drawing of the certificate shows, on the revision it was read from. */
export interface CertificateDrawing {
  readonly revisionId: string;
  readonly model: DrawingExportModel;
}

/**
 * The drawings of a certificate version (ADR-097): each drawing its scope takes something from,
 * with the numbers the version gives its boxes and رينج. A drawing nothing is taken from is left
 * out; a cabinet drawn on two Secondary drawings of its site is on both.
 */
export function certificateDrawings(
  scope: CertificateScope,
  drawings: readonly SiteDrawing[],
  numbers: readonly Pick<CertificateNumberRow, 'featureId' | 'code'>[],
  mappings: ReadonlyMap<string, readonly MappingRule[]>,
): CertificateDrawing[] {
  const given = new Map(numbers.map((row) => [row.featureId, row.code]));
  return drawings.flatMap(({ source }) => {
    const { drawing, revision } = source;
    const model = buildCertificateExport(
      {
        ...source,
        numbers: [
          ...source.numbers.filter((row) => !given.has(row.featureId)),
          ...[...given].map(([featureId, code]) => ({ featureId, code })),
        ],
      },
      mappings.get(revision.id) ?? [],
      {
        cabinets:
          drawing.kind === 'secondary'
            ? scope.cabinets.filter((cabinet) => cabinet.siteId === drawing.siteId)
            : [],
        elements: drawing.kind === 'general' ? scope.mainElements : [],
      },
    );
    return model === null ? [] : [{ revisionId: revision.id, model }];
  });
}
