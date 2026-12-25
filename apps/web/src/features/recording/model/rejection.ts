import {
  ErrorCodeSchema,
  LINE_MATERIAL_PROBLEMS,
  OpRejectionCodeSchema,
  type LineMaterialProblem,
  type OpRejectionCode,
} from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import {
  failureOfProblem,
  type MaterialFailure,
  type Message,
} from '@/features/installed-materials/model/installed-materials-model';
import type { WaitReason } from './submit-engine';

/** The refusals that carry no numbers of their own (the materials ones are read separately). */
export type PlainRejectionCode = Exclude<OpRejectionCode, LineMaterialProblem>;

const MATERIAL_PROBLEMS = new Set<string>(LINE_MATERIAL_PROBLEMS);

export const isMaterialProblem = (code: string): code is LineMaterialProblem =>
  MATERIAL_PROBLEMS.has(code);

export interface RejectionView {
  code: OpRejectionCode;
  message: Message;
  /** A materials refusal that names a line (and a material of it): shown beside it. */
  materials: { lineKey: string; failure: MaterialFailure } | null;
}

/**
 * What a refused operation says. `lineKeys` are the keys of the draft's rows in the order the
 * operation was built, so `details.line` (0-based) finds the row a materials refusal is on.
 */
export function describeRejection(
  code: OpRejectionCode,
  details: Readonly<Record<string, string>>,
  lineKeys: readonly string[],
): RejectionView {
  if (isMaterialProblem(code)) {
    const failure = failureOfProblem(code, details);
    const lineKey = lineKeys[Number(details.line ?? '')];
    return {
      code,
      message: failure.message,
      materials: lineKey === undefined ? null : { lineKey, failure },
    };
  }
  // ADR-085: the box that already holds the port, named in the message.
  if (code === 'ODF_PORTS_TAKEN') {
    return {
      code,
      message: {
        key: 'recording.rejection.ODF_PORTS_TAKEN',
        params: {
          // The box name keeps its order inside the Arabic sentence (user test item 34).
          box: details.box ? ltr(details.box) : '—',
          odf: details.odf ?? '—',
          cassette: details.cassette ?? '—',
          port: details.port ?? '—',
        },
      },
      materials: null,
    };
  }
  return { code, message: { key: `recording.rejection.${code}` }, materials: null };
}

export function waitMessage(reason: WaitReason): Message {
  return { key: `recording.wait.${reason}` };
}

/** A failure a retry alone will not mend: its own text, or the API error of the code. */
export function failedMessage(code: string): Message {
  if (code === 'PHOTO_FAILED') return { key: 'recording.failed.photo' };
  const known = ErrorCodeSchema.safeParse(code);
  return { key: `errors.${known.success ? known.data : 'INTERNAL'}` };
}

/** The message of a refusal stored on an entry (a rejection code, or an error of the push). */
export function refusedMessage(refused: {
  code: string;
  details: Record<string, string>;
}): Message {
  const code = OpRejectionCodeSchema.safeParse(refused.code);
  return code.success
    ? describeRejection(code.data, refused.details, []).message
    : failedMessage(refused.code);
}

/** What the panel shows for the last failure of an entry, or null. */
export function lastErrorMessage(lastError: string | null): Message | null {
  if (lastError === null) return null;
  if (
    lastError === 'network' ||
    lastError === 'server' ||
    lastError === 'session' ||
    lastError === 'otherUser'
  ) {
    return waitMessage(lastError);
  }
  return failedMessage(lastError);
}
