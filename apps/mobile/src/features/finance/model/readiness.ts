import type {
  CertificatePart,
  CertificateStageReadiness,
  CertificateUnfinishedPick,
  ElementStage,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';

/** What an option says about its stages (ADR-097): a stage with nothing to invoice says nothing. */
export interface StageOpen {
  civilOpen: boolean;
  installationOpen: boolean;
  civil?: CertificateStageReadiness | undefined;
  installation?: CertificateStageReadiness | undefined;
}

export const STAGES: readonly ElementStage[] = ['civil', 'installation'];

const isOpen = (open: StageOpen, stage: ElementStage): boolean =>
  stage === 'civil' ? open.civilOpen : open.installationOpen;

/** A stage with something to invoice that is not finished: it cannot be picked. */
export const stageLocked = (open: StageOpen, stage: ElementStage): boolean => {
  const readiness = open[stage];
  return readiness !== undefined && !readiness.ready;
};

export const stagePickable = (open: StageOpen, stage: ElementStage): boolean =>
  isOpen(open, stage) && !stageLocked(open, stage);

/** «Both» only when both stages can be picked. */
export function partPickable(open: StageOpen, part: CertificatePart): boolean {
  if (part === 'civil') return stagePickable(open, 'civil');
  if (part === 'installation') return stagePickable(open, 'installation');
  return stagePickable(open, 'civil') && stagePickable(open, 'installation');
}

const stagesOf = (part: CertificatePart): ElementStage[] =>
  part === 'both' ? ['civil', 'installation'] : [part];

/** The stages of a stored pick that are no longer finished: it stays shown, marked. */
export const staleStages = (open: StageOpen, part: CertificatePart | ''): ElementStage[] =>
  part === '' ? [] : stagesOf(part).filter((stage) => stageLocked(open, stage));

/** The stages the row explains as not finished: open, but locked. */
export const lockedStages = (open: StageOpen): ElementStage[] =>
  STAGES.filter((stage) => isOpen(open, stage) && stageLocked(open, stage));

/** Steps that count metres; the connector and the end caps count pieces. */
const METRE_STEPS: ReadonlySet<string> = new Set([
  'BUNDLE_LAYING',
  'BUNDLE_DIG',
  'SHARED_DIG',
  'SINGLE_LAYING',
  'SINGLE_DIG',
  'LAYING',
]);
const COUNT_STEPS: ReadonlySet<string> = new Set(['CONNECTOR', 'END_CAPS']);

export interface LeftLine {
  key: string;
  /** The step in words, or «waiting for review». */
  stepKey: MessageKey;
  featureType: string;
  featureCode: string | null;
  left: { key: MessageKey; value: string } | null;
}

export interface LeftList {
  lines: LeftLine[];
  /** What the lines do not show («و{n} غيرها»). */
  more: number;
}

/** What is left, from the holdings the server sends (the first few of all) and their count. */
export function leftList(readiness: {
  holding: CertificateStageReadiness['holding'];
  holdingCount: number;
}): LeftList {
  const lines = readiness.holding.map((holding, index): LeftLine => {
    const { step } = holding;
    const left =
      step !== null && holding.left !== null
        ? METRE_STEPS.has(step)
          ? { key: 'builtDrawing.check.leftMetres' as MessageKey, value: holding.left }
          : COUNT_STEPS.has(step)
            ? { key: 'builtDrawing.check.leftCount' as MessageKey, value: holding.left }
            : null
        : null;
    return {
      key: `${holding.featureId}:${step ?? 'waiting'}:${String(index)}`,
      stepKey:
        step === null
          ? 'certificates.picker.leftWaiting'
          : (`builtDrawing.check.step.${step}` as MessageKey),
      featureType: holding.featureType,
      featureCode: holding.featureCode,
      left,
    };
  });
  return { lines, more: Math.max(0, readiness.holdingCount - lines.length) };
}

/** The element a refusal of a General pick names, found among what is left of it. */
export function pickedElementOf(
  pick: CertificateUnfinishedPick,
): { featureType: string; featureCode: string | null } | null {
  const own = pick.holding.find((holding) => holding.featureId === pick.featureId);
  return own ? { featureType: own.featureType, featureCode: own.featureCode } : null;
}
