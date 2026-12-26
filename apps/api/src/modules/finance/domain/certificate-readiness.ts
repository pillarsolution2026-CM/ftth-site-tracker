import {
  buildDrawingState,
  cabinetNameKey,
  CERTIFICATE_HOLDING_SHOWN,
  resolveElements,
  type CertificateHolding,
  type CertificatePart,
  type CertificateScope,
  type CertificateStageReadiness,
  type CertificateUnfinishedPick,
  type DrawingState,
  type DrawingStateSource,
  type ElementStage,
  type ElementToNumber,
  type Holding,
} from '@ftth/shared';

/**
 * What is finished and may enter a client certificate (ADR-097, owner 2026-12-26): a Secondary
 * cabinet whole, a General element one by one, each stage by itself. The drawing's own rules
 * (`buildDrawingState`) decide; nothing is judged twice.
 */

/** A published drawing of a site with its state. */
export interface SiteDrawing {
  readonly source: DrawingStateSource;
  readonly state: DrawingState;
}

export const siteDrawingOf = (source: DrawingStateSource): SiteDrawing => ({
  source,
  state: buildDrawingState(source),
});

export const stagesOfPart = (part: CertificatePart): readonly ElementStage[] =>
  part === 'both' ? ['civil', 'installation'] : [part];

const READY: CertificateStageReadiness = { ready: true, holding: [], holdingCount: 0 };
/** Nothing can say that it is finished: no current drawing has it. */
const NOT_DRAWN: CertificateStageReadiness = { ready: false, holding: [], holdingCount: 0 };

function shown(holding: readonly CertificateHolding[]): CertificateStageReadiness {
  return {
    ready: holding.length === 0,
    holding: holding.slice(0, CERTIFICATE_HOLDING_SHOWN),
    holdingCount: holding.length,
  };
}

function named({ state }: SiteDrawing, held: Holding): CertificateHolding {
  const element = state.elements.get(held.elementId);
  return {
    featureId: held.elementId,
    featureType: element?.type ?? '',
    featureCode: element?.code ?? null,
    step: held.step,
    left: held.left,
  };
}

/** A Secondary cabinet in one stage, over every Secondary of the site that has it. */
export function cabinetReadiness(
  drawings: readonly SiteDrawing[],
  siteId: string,
  cabinetName: string,
  stage: ElementStage,
): CertificateStageReadiness {
  const key = cabinetNameKey(cabinetName);
  const drawn = drawings.flatMap((drawing) => {
    const cabinet =
      drawing.source.drawing.siteId === siteId ? drawing.state.cabinets.get(key) : undefined;
    return cabinet === undefined ? [] : [{ drawing, cabinet }];
  });
  if (drawn.length === 0) return NOT_DRAWN;
  return shown(
    drawn.flatMap(({ drawing, cabinet }) =>
      cabinet[stage].holding.map((held) => named(drawing, held)),
    ),
  );
}

/** A General element in one stage; a stage it has nothing to do in holds nothing. */
export function elementReadiness(
  drawings: readonly SiteDrawing[],
  featureId: string,
  stage: ElementStage,
): CertificateStageReadiness {
  const drawing = drawings.find(
    ({ source, state }) => source.drawing.kind === 'general' && state.elements.has(featureId),
  );
  const element = drawing?.state.elements.get(featureId);
  if (drawing === undefined || element === undefined) return NOT_DRAWN;
  const own = element[stage];
  const open = (own?.steps ?? []).filter((step) => step.look === 'open');
  if (open.length > 0) {
    return shown(
      open.map(({ step, left, elementId }) => named(drawing, { elementId, step, left })),
    );
  }
  const changing =
    drawing.source.pending.some((edit) => edit.featureId === featureId) ||
    drawing.source.elements.some((base) => base.id === featureId && base.pendingAdd);
  const waits = changing || (own !== null && !own.accepted);
  return waits ? shown([named(drawing, { elementId: featureId, step: null, left: null })]) : READY;
}

/** The picks of a scope that are not finished in a stage they are picked for. */
export function unfinishedPicks(
  scope: CertificateScope,
  drawings: readonly SiteDrawing[],
): CertificateUnfinishedPick[] {
  const siteOf = (featureId: string): string =>
    drawings.find(
      ({ source, state }) => source.drawing.kind === 'general' && state.elements.has(featureId),
    )?.source.drawing.siteId ??
    scope.siteIds[0] ??
    '';
  const cabinets = scope.cabinets.flatMap((pick) =>
    stagesOfPart(pick.part).map((stage) => ({
      stage,
      siteId: pick.siteId,
      cabinetName: pick.cabinetName as string | null,
      featureId: null as string | null,
      ...cabinetReadiness(drawings, pick.siteId, pick.cabinetName, stage),
    })),
  );
  const elements = scope.mainElements.flatMap((pick) =>
    stagesOfPart(pick.part).map((stage) => ({
      stage,
      siteId: siteOf(pick.featureId),
      cabinetName: null as string | null,
      featureId: pick.featureId as string | null,
      ...elementReadiness(drawings, pick.featureId, stage),
    })),
  );
  return [...cabinets, ...elements]
    .filter((pick) => !pick.ready)
    .map(({ stage, siteId, cabinetName, featureId, holding, holdingCount }) => ({
      stage,
      siteId,
      cabinetName,
      featureId,
      holding,
      holdingCount,
    }));
}

/**
 * The boxes and رينج of the scope's cabinets, as accepted: what is cancelled, dropped by the design
 * or waits for its first review has no number.
 */
export function elementsToNumber(
  scope: CertificateScope,
  drawings: readonly SiteDrawing[],
): ElementToNumber[] {
  const out = new Map<string, ElementToNumber>();
  for (const { source } of drawings) {
    if (source.drawing.kind !== 'secondary' || source.drawing.siteId === null) continue;
    const names = new Map(
      scope.cabinets
        .filter((pick) => pick.siteId === source.drawing.siteId)
        .map((pick) => [cabinetNameKey(pick.cabinetName), pick.cabinetName]),
    );
    if (names.size === 0) continue;
    const issued = new Set(source.numbers.map((number) => number.featureId));
    for (const element of resolveElements(source, 'accepted').values()) {
      const cabinetName = element.cabinetKey === null ? undefined : names.get(element.cabinetKey);
      if (!element.live || cabinetName === undefined) continue;
      if (element.type !== 'box' && element.type !== 'ring') continue;
      out.set(element.id, {
        featureId: element.id,
        siteId: source.drawing.siteId,
        cabinetName,
        kind: element.type,
        planCode: element.base.origin === 'added' ? null : element.base.code,
        code: element.code,
        issued: issued.has(element.id),
      });
    }
  }
  // By the certificate's own order of cabinets, the boxes before the رينج.
  const place = new Map(
    scope.cabinets.map((pick, index) => [`${pick.siteId}|${pick.cabinetName}`, index]),
  );
  const rank = ({ siteId, cabinetName, kind }: ElementToNumber): number =>
    (place.get(`${siteId}|${cabinetName}`) ?? 0) * 2 + (kind === 'ring' ? 1 : 0);
  return [...out.values()].sort((a, b) => rank(a) - rank(b));
}
