import {
  ElementChangesSchema,
  RecordAsBuiltEditOpSchema,
  SetElementStateOpSchema,
  canFinish,
  dataEditProblem,
  type AsBuiltConvertType,
  type DataEditProblem,
  type DrawingState,
  type DrawingStateSource,
  type ElementChanges,
  type ElementStage,
  type ItemStatus,
  type RecordAsBuiltEditOp,
  type SetElementStateOp,
  type ShownStage,
  type ShownStep,
  type StageStep,
} from '@ftth/shared';

/**
 * The element's sheet on the phone (ADR-097): what is left, «هل اكتمل؟» and «تغيير على العنصر».
 * Pure rules over the drawing state the phone builds (`useBuiltState`); the screens only show.
 */

// ---------- what is left ----------

/** Steps counted in metres; END_CAPS in pieces; the others have nothing to count. */
const METRE_STEPS: readonly StageStep[] = [
  'BUNDLE_LAYING',
  'BUNDLE_DIG',
  'SHARED_DIG',
  'SINGLE_LAYING',
  'SINGLE_DIG',
];
const COUNT_STEPS: readonly StageStep[] = ['END_CAPS'];

export interface LeftText {
  key: 'builtDrawing.check.leftMetres' | 'builtDrawing.check.leftCount';
  value: string;
}

/** What is left of a step, as the word and the number to put in it; null when nothing is counted. */
export function leftOf(step: Pick<ShownStep, 'step' | 'left'>): LeftText | null {
  if (step.left === null) return null;
  if (METRE_STEPS.includes(step.step)) {
    return { key: 'builtDrawing.check.leftMetres', value: step.left };
  }
  if (COUNT_STEPS.includes(step.step)) {
    return { key: 'builtDrawing.check.leftCount', value: step.left };
  }
  return null;
}

export const STEP_MARK = { done: '✓', waiting: '⏳', open: '○' } as const;

export interface ElementStages {
  civil: ShownStage | null;
  installation: ShownStage | null;
}

/**
 * The stages of a box or ring come from its way (`state.paths`: cabinet › connector › box); any
 * other element has its own.
 */
export function stagesOfElement(state: DrawingState, elementId: string): ElementStages {
  const path = state.paths.get(elementId);
  if (path !== undefined) return { civil: path.civil, installation: path.installation };
  const element = state.elements.get(elementId);
  return { civil: element?.civil ?? null, installation: element?.installation ?? null };
}

// ---------- «هل اكتمل؟» ----------

const TICK_STEP: Readonly<Record<ElementStage, StageStep>> = {
  civil: 'TICK_CIVIL',
  installation: 'TICK_INSTALLATION',
};

export interface TickChoice {
  stage: ElementStage;
  /** The tick in force says «خلص». */
  finished: boolean;
  /** Only the tick is left (`canFinish`). */
  ready: boolean;
}

/** The stages of the element that take a tick, with what each says now. */
export function tickChoices(state: DrawingState, elementId: string): TickChoice[] {
  const element = state.elements.get(elementId);
  if (element === undefined || element.cancelled === 'yes') return [];
  return (['civil', 'installation'] as const).flatMap((stage) => {
    const tick = element[stage]?.steps.find((step) => step.step === TICK_STEP[stage]);
    if (tick === undefined) return [];
    return [{ stage, finished: tick.look !== 'open', ready: canFinish(state, elementId, stage) }];
  });
}

/** The tick in force (the device's own included) of an element and stage. */
export const tickOf = (source: DrawingStateSource, elementId: string, stage: ElementStage) =>
  source.ticks.find((tick) => tick.featureId === elementId && tick.stage === stage) ?? null;

export interface TickInput {
  clientOpId: string;
  capturedAt: string;
  designRevisionId: string;
}

/** One `element_state.set`: «خلص» (or taking it back), and on a route's civil «الحفر مشترك». */
export function buildTickOp(
  input: TickInput,
  tick: { featureId: string; stage: ElementStage; finished: boolean; sharedDig?: boolean },
): SetElementStateOp {
  return SetElementStateOpSchema.parse({
    kind: 'element_state.set',
    clientOpId: input.clientOpId,
    capturedAt: input.capturedAt,
    payload: {
      featureId: tick.featureId,
      designRevisionId: input.designRevisionId,
      stage: tick.stage,
      finished: tick.finished,
      sharedDig: tick.sharedDig ?? false,
    },
  });
}

/**
 * «الحفر مشترك مع مسار آخر» on a route: it keeps the civil tick as it is now (or «not finished»)
 * and changes only the switch.
 */
export function buildSharedDigOp(
  input: TickInput,
  source: DrawingStateSource,
  featureId: string,
  sharedDig: boolean,
): SetElementStateOp {
  const present = tickOf(source, featureId, 'civil');
  return buildTickOp(input, {
    featureId,
    stage: 'civil',
    finished: present?.finished ?? false,
    sharedDig,
  });
}

// ---------- «تغيير على العنصر» ----------

/** The approved version of the element's data the device drew on; 0 = as published. */
export const dataVersionOf = (source: DrawingStateSource, elementId: string): number =>
  source.approved.find((state) => state.featureId === elementId)?.dataVersion ?? 0;

export type DataAction =
  | { kind: 'cancel' }
  | { kind: 'restore' }
  | { kind: 'convert'; to: AsBuiltConvertType };

export interface OfferedAction {
  action: DataAction;
  /** Why it is not possible now (the words of the refusal); null = it is. */
  problem: DataEditProblem | null;
}

/** What the sheet offers for the element, and why not when something is refused. */
export function dataActionsOf(state: DrawingState, elementId: string): OfferedAction[] {
  const element = state.elements.get(elementId);
  if (element === undefined) return [];
  if (element.cancelled === 'yes') return [{ action: { kind: 'restore' }, problem: null }];
  const out: OfferedAction[] = [];
  // A cancel waiting for review is said, not offered again.
  if (element.cancelled === 'no') {
    out.push({
      action: { kind: 'cancel' },
      problem: dataEditProblem(state, elementId, { kind: 'cancel' }),
    });
  }
  if (element.type === 'box' || element.type === 'ring') {
    const to = element.type === 'box' ? 'ring' : 'box';
    out.push({
      action: { kind: 'convert', to },
      problem: dataEditProblem(state, elementId, { kind: 'convert', convertTo: to }),
    });
  }
  return out;
}

export interface DataForm {
  code: string;
  kind: string;
  status: ItemStatus;
}

/** The form as the element has it now. */
export function formOf(state: DrawingState, elementId: string): DataForm | null {
  const element = state.elements.get(elementId);
  return element === undefined
    ? null
    : { code: element.code ?? '', kind: element.kind ?? '', status: element.status };
}

/**
 * Only what changed: a field left empty or as it was is not sent. Null when nothing changed or a
 * value is not valid (too long, a control character).
 */
export function changesOf(current: DataForm, typed: DataForm): ElementChanges | null {
  const raw: Record<string, string> = {};
  const code = typed.code.trim();
  const kind = typed.kind.trim();
  if (code !== '' && code !== current.code) raw.code = code;
  if (kind !== '' && kind !== current.kind) raw.kind = kind;
  if (typed.status !== current.status) raw.status = typed.status;
  const parsed = ElementChangesSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export interface DataOpInput extends TickInput {
  featureId: string;
  baseVersion: number;
  note: string;
}

/** The As-Built edit of a cancel, a restore, a box ↔ ring or a data change, validated. */
export function buildDataOp(
  input: DataOpInput,
  edit: DataAction | { kind: 'change'; changes: ElementChanges },
): RecordAsBuiltEditOp {
  const note = input.note.trim();
  const common = {
    featureId: input.featureId,
    designRevisionId: input.designRevisionId,
    note: note === '' ? null : note,
    gps: null,
    baseVersion: input.baseVersion,
  };
  const payload =
    edit.kind === 'convert'
      ? { kind: 'convert' as const, ...common, to: edit.to }
      : edit.kind === 'change'
        ? { kind: 'change' as const, ...common, changes: edit.changes }
        : { kind: edit.kind, ...common };
  return RecordAsBuiltEditOpSchema.parse({
    kind: 'asbuilt_edit.record',
    clientOpId: input.clientOpId,
    capturedAt: input.capturedAt,
    payload,
  });
}
