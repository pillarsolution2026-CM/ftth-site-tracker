import {
  OpRejectionCodeSchema,
  RecordAsBuiltEditOpSchema,
  SetElementStateOpSchema,
  type AsBuiltConvertType,
  type DrawingElement,
  type ElementChanges,
  type ElementStage,
  type ElementStageTick,
  type OpRejectionCode,
  type RecordAsBuiltEditOp,
  type SetElementStateOp,
  type SyncOp,
  type SyncPushResponse,
} from '@ftth/shared';
import { ApiClientError } from '@/shared/api/bff-client';
import { isSessionChanged, type RecordingTransport, type WaitReason } from './submit-engine';

/**
 * The two small operations the recording page sends besides a recording (ADR-097): «خلص»
 * (`element_state.set`) and a change of the element's data (`asbuilt_edit.record`: cancel,
 * restore, convert, change). Each carries its own `clientOpId`, so a resend is idempotent.
 */

interface Stamp {
  clientOpId: string;
  capturedAt: Date;
  designRevisionId: string;
  featureId: string;
}

export function buildFinishOp(
  input: Stamp & { stage: ElementStage; finished: boolean; sharedDig?: boolean },
): SetElementStateOp {
  return SetElementStateOpSchema.parse({
    kind: 'element_state.set',
    clientOpId: input.clientOpId,
    capturedAt: input.capturedAt.toISOString(),
    payload: {
      featureId: input.featureId,
      designRevisionId: input.designRevisionId,
      stage: input.stage,
      finished: input.finished,
      sharedDig: input.stage === 'civil' ? (input.sharedDig ?? false) : false,
    },
  });
}

export type DataEdit =
  | { kind: 'cancel' }
  | { kind: 'restore' }
  | { kind: 'convert'; to: AsBuiltConvertType }
  | { kind: 'change'; changes: ElementChanges };

export function buildDataEditOp(
  input: Stamp & { baseVersion: number; edit: DataEdit; note: string | null },
): RecordAsBuiltEditOp {
  const note = input.note?.trim() ?? '';
  return RecordAsBuiltEditOpSchema.parse({
    kind: 'asbuilt_edit.record',
    clientOpId: input.clientOpId,
    capturedAt: input.capturedAt.toISOString(),
    payload: {
      ...input.edit,
      featureId: input.featureId,
      designRevisionId: input.designRevisionId,
      baseVersion: input.baseVersion,
      note: note === '' ? null : note,
      gps: null,
    },
  });
}

/** The values the user typed, against the element's own: only what differs is sent. */
export function changedFields(
  element: Pick<DrawingElement, 'code' | 'kind' | 'status'>,
  typed: { code: string; kind: string; status: DrawingElement['status'] },
): ElementChanges | null {
  const code = typed.code.trim();
  const kind = typed.kind.trim();
  const changes: ElementChanges = {
    ...(code !== '' && code !== (element.code ?? '') ? { code } : {}),
    ...(kind !== '' && kind !== (element.kind ?? '') ? { kind } : {}),
    ...(typed.status !== element.status ? { status: typed.status } : {}),
  };
  return Object.keys(changes).length === 0 ? null : changes;
}

/** The tick in force of one stage of an element. */
export const tickOf = (
  ticks: readonly ElementStageTick[],
  featureId: string,
  stage: ElementStage,
): ElementStageTick | null =>
  ticks.find((tick) => tick.featureId === featureId && tick.stage === stage) ?? null;

/** What a single push of one of these operations came to. */
export type SendOutcome =
  | { kind: 'done' }
  | { kind: 'waiting'; reason: WaitReason }
  | { kind: 'rejected'; code: OpRejectionCode; details: Record<string, string> }
  | { kind: 'failed'; code: string };

/**
 * Pushes one operation as it is: a lost connection or a 5xx waits (the same op is sent again, with
 * the same `clientOpId`), a refusal of the server is final.
 */
export async function sendOp(
  transport: RecordingTransport,
  input: { projectId: string; deviceId: string; userId: string; op: SyncOp },
): Promise<SendOutcome> {
  let response: SyncPushResponse;
  try {
    response = await transport.push(
      input.projectId,
      { deviceId: input.deviceId, asBuilt: '2', ops: [input.op] },
      input.userId,
    );
  } catch (error) {
    if (!(error instanceof ApiClientError)) return { kind: 'waiting', reason: 'server' };
    if (isSessionChanged(error)) return { kind: 'waiting', reason: 'otherUser' };
    if (error.code === 'NETWORK') return { kind: 'waiting', reason: 'network' };
    if (error.status === 401) return { kind: 'waiting', reason: 'session' };
    if (error.status === 429 || error.status >= 500) return { kind: 'waiting', reason: 'server' };
    return { kind: 'failed', code: error.code };
  }
  const result = response.results.find((entry) => entry.clientOpId === input.op.clientOpId);
  if (!result) return { kind: 'failed', code: 'INTERNAL' };
  if (result.outcome !== 'rejected') return { kind: 'done' };
  const code = OpRejectionCodeSchema.safeParse(result.code);
  return code.success
    ? { kind: 'rejected', code: code.data, details: result.details ?? {} }
    : { kind: 'failed', code: 'INTERNAL' };
}
