import type {
  CertificatePart,
  CertificateStageReadiness,
  CertificateUnfinishedPick,
  ElementStage,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';

/** What an option says about a stage: absent = nothing of that stage to invoice. */
export interface StageOpen {
  civilOpen: boolean;
  installationOpen: boolean;
  civil?: CertificateStageReadiness | undefined;
  installation?: CertificateStageReadiness | undefined;
}

/** A stage that has something to invoice but is not finished (ADR-097) cannot be picked. */
export const stageLocked = (open: StageOpen, stage: ElementStage): boolean => {
  const readiness = open[stage];
  return readiness !== undefined && !readiness.ready;
};

const stageOpen = (open: StageOpen, stage: ElementStage): boolean =>
  stage === 'civil' ? open.civilOpen : open.installationOpen;

/** A stage can be picked when something of it is open and it is finished. */
export const stagePickable = (open: StageOpen, stage: ElementStage): boolean =>
  stageOpen(open, stage) && !stageLocked(open, stage);

/** «Both» is offered only when both stages are pickable. */
export function partPickable(open: StageOpen, part: CertificatePart): boolean {
  if (part === 'civil') return stagePickable(open, 'civil');
  if (part === 'installation') return stagePickable(open, 'installation');
  return stagePickable(open, 'civil') && stagePickable(open, 'installation');
}

export const STAGES: readonly ElementStage[] = ['civil', 'installation'];

/** The stages of a pick (`both` = two). */
export const stagesOf = (part: CertificatePart): ElementStage[] =>
  part === 'both' ? ['civil', 'installation'] : [part];

/** The stages of a stored pick that are no longer finished: the pick stays shown, marked. */
export const staleStages = (open: StageOpen, part: CertificatePart | ''): ElementStage[] =>
  part === '' ? [] : stagesOf(part).filter((stage) => stageLocked(open, stage));

/** The stages the picker explains as not finished (open but locked), for one option. */
export const lockedStages = (open: StageOpen): ElementStage[] =>
  STAGES.filter((stage) => stageOpen(open, stage) && stageLocked(open, stage));

export const STAGE_LABEL: Record<ElementStage, MessageKey> = {
  civil: 'certificates.parts.civil',
  installation: 'certificates.parts.installation',
};

/** Steps that count metres; CONNECTOR and END_CAPS count pieces. */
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

/** The checklist of what is left, from the holdings the API sends (the first few of all). */
export function leftList(readiness: {
  holding: CertificateStageReadiness['holding'];
  holdingCount: number;
}): LeftList {
  const lines = readiness.holding.map((holding, index): LeftLine => {
    const step = holding.step;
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

/** The pick of an unfinished refusal or check, as a stable key. */
export const unfinishedKey = (pick: CertificateUnfinishedPick): string =>
  `${pick.stage}:${pick.siteId}:${pick.cabinetName ?? pick.featureId ?? ''}`;
