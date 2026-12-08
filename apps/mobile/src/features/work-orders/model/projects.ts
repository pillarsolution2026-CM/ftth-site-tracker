import { CreateProjectRequestSchema, type CreateProjectRequest, type Project } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { cleanWholeNumberInput } from '../../../shared/model/typed-input';

/** The web's new-project form (ADR-027, ADR-075): the client and currency come from the contract. */
export type ProjectField = 'name' | 'contractId' | 'crsEpsg' | 'locale';
export type ProjectFormValues = Record<ProjectField, string>;
export type ProjectFormErrors = Partial<Record<ProjectField, MessageKey>>;

/** Used only when no project exists yet: the values the first (seed) project uses (the web's). */
const FIRST_PROJECT_DEFAULTS = { crsEpsg: '32636', locale: 'ar' } as const;

function mostCommon(values: readonly string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * The form's first values: EPSG and language most used by the existing projects (any other may
 * be typed / picked). The contract is never pre-filled.
 */
export function initialProjectForm(projects: readonly Project[]): ProjectFormValues {
  return {
    name: '',
    contractId: '',
    crsEpsg:
      mostCommon(projects.map((project) => String(project.crsEpsg))) ??
      FIRST_PROJECT_DEFAULTS.crsEpsg,
    locale: mostCommon(projects.map((project) => project.locale)) ?? FIRST_PROJECT_DEFAULTS.locale,
  };
}

const MESSAGES: Record<ProjectField, MessageKey> = {
  name: 'validation.required',
  contractId: 'admin.validation.contract',
  crsEpsg: 'admin.validation.crs',
  locale: 'admin.validation.invalid',
};

export function validateProjectForm(
  values: ProjectFormValues,
): { ok: true; payload: CreateProjectRequest } | { ok: false; errors: ProjectFormErrors } {
  const epsg = cleanWholeNumberInput(values.crsEpsg).trim();
  const parsed = CreateProjectRequestSchema.safeParse({
    ...values,
    name: values.name.trim(),
    crsEpsg: /^\d{1,6}$/.test(epsg) ? Number(epsg) : NaN,
  });
  if (parsed.success) return { ok: true, payload: parsed.data };
  const errors: ProjectFormErrors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (typeof field === 'string' && field in MESSAGES) {
      errors[field as ProjectField] ??= MESSAGES[field as ProjectField];
    }
  }
  return { ok: false, errors };
}
