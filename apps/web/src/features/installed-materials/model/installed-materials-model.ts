import type { MessageKey } from '@ftth/i18n';
import { failureOfProblem, isLineMaterialProblem, type MaterialFailure } from '@ftth/shared';
import { ApiClientError, errorReasonOf } from '@/shared/api/bff-client';

/**
 * The materials of a works line as typed (ADR-066). The rules live in `@ftth/shared`
 * (`materials/material-drafts.ts`) so the phone and the web check the same way; this file adds
 * what is the web's own: filling a message with `t`, and reading a refused BFF request.
 */
export {
  DETAIL_FIELD_LABEL,
  buildMaterials,
  checkDraft,
  draftOfMaterial,
  draftOfOffered,
  draftsOfMaterials,
  drumDifferenceOf,
  failureOfProblem,
  failureOfRefusal,
  hasDraftProblems,
  isLineMaterialProblem,
  lineProblemOf,
  lineProblemsOf,
  lineQuantityOf,
  numbersOf,
  prefillQuantity,
  ruleOf,
  visibleProblems,
  type BuiltMaterials,
  type DraftField,
  type DraftProblem,
  type MaterialDraft,
  type MaterialFailure,
  type MaterialsLine,
} from '@ftth/shared';

/** A translated message still to be filled: key and its parameters. */
export interface Message {
  key: MessageKey;
  params?: Record<string, string | number>;
  /** Parameters that are messages themselves (translated first). */
  nested?: Record<string, Message>;
}

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/** Fills a message, translating the parameters that are messages themselves first. */
export function renderMessage(t: Translate, message: Message): string {
  const nested = Object.fromEntries(
    Object.entries(message.nested ?? {}).map(([name, inner]) => [name, renderMessage(t, inner)]),
  );
  return t(message.key, { ...message.params, ...nested });
}

/** A refused request that names a materials problem (a 409 `CONFLICT` with its reason), else null. */
export function materialFailureOf(error: unknown): MaterialFailure | null {
  const reason = errorReasonOf(error);
  if (!(error instanceof ApiClientError) || error.code !== 'CONFLICT') return null;
  return isLineMaterialProblem(reason) ? failureOfProblem(reason, error.details) : null;
}
