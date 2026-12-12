import { ltr, type MessageKey } from '@ftth/i18n';
import {
  PublishBlockedDetailsSchema,
  type BoxTypeIssue,
  type DesignRevisionStatus,
  type DrawingKind,
  type InstallationIssue,
  type PublishBlockedDetails,
  type PublishCheck,
  type PublishReadiness,
} from '@ftth/shared';
import { ApiError } from '../../auth/api/api-client';

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export interface Message {
  key: MessageKey;
  params: Record<string, string | number>;
}

/** Revisions the server is still building: the screen asks again. */
export const isBuilding = (status: DesignRevisionStatus | undefined): boolean =>
  status === 'queued' || status === 'building';

/** A draft or a failed build may be discarded (the server answers NOT_DISCARDABLE otherwise). */
export const mayDiscard = (status: DesignRevisionStatus): boolean =>
  status === 'draft' || status === 'failed';

/** The checks the web shows: a switched-off step is hidden while it is ok (ADR-045). */
export function visibleChecks(readiness: PublishReadiness): PublishCheck[] {
  return readiness.checks.filter(
    (check) => !(readiness.switchedOff.includes(check.key) && check.ok),
  );
}

/**
 * The checklist as the phone shows it (owner, 2026-12-12): nothing is judged until a drawing of
 * the site is built (before that every count is empty and every check would read «done»); then
 * the drawings not ready and the checks not done, each with what to do, and the done ones apart.
 */
export function checklistSummary(readiness: PublishReadiness): {
  built: boolean;
  notReadyDrawings: PublishReadiness['drawings'];
  missing: PublishCheck[];
  done: PublishCheck[];
  missingCount: number;
} {
  const built = readiness.siteRevisionIds.length > 0;
  const checks = built ? visibleChecks(readiness) : [];
  const notReadyDrawings = built ? readiness.drawings.filter((d) => d.state === 'not_ready') : [];
  const missing = checks.filter((check) => !check.ok);
  return {
    built,
    notReadyDrawings,
    missing,
    done: checks.filter((check) => check.ok),
    missingCount: missing.length + notReadyDrawings.length,
  };
}

/** The revision «نشر الموقع» sends (the server publishes its whole site), or null. */
export const publishTarget = (readiness: PublishReadiness): string | null =>
  readiness.siteRevisionIds[0] ?? null;

/** Publish is allowed: every blocking check done, a draft to send, the acknowledgement if asked. */
export function mayPublish(readiness: PublishReadiness, acknowledged: boolean): boolean {
  return (
    readiness.canPublish &&
    publishTarget(readiness) !== null &&
    (!readiness.needsAcknowledgement || acknowledged)
  );
}

function drawingName(drawing: { drawingKind: DrawingKind; ordinal: number }, t: Translate) {
  return drawing.drawingKind === 'general'
    ? t('siteDrawings.label.general')
    : t('siteDrawings.label.secondary', { n: ltr(drawing.ordinal) });
}

export function installationIssueMessage(issue: InstallationIssue): Message {
  return {
    key: `design.installation.issue.${issue.code}`,
    params: {
      route: ltr(issue.routeHandle ?? '—'),
      marked: ltr(issue.markedM ?? '—'),
      length: ltr(issue.routeLengthM ?? '—'),
    },
  };
}

const shapeShortId = (shape: string): string =>
  shape === 'none' ? 'none' : (shape.split('-')[1] ?? shape).slice(0, 6);

export function boxTypeIssueMessage(issue: BoxTypeIssue): Message {
  return {
    key: `design.boxTypes.issue.${issue.code}`,
    params: {
      shape: ltr(issue.shape === null ? '—' : shapeShortId(issue.shape)),
      count: ltr(issue.boxCount ?? '—'),
    },
  };
}

const names = (list: readonly string[]) => (list.length > 0 ? list.map(ltr).join(', ') : '—');

/** The 409 refusal of publish in words (the web's texts and figures). */
export function publishBlockedMessage(details: PublishBlockedDetails, t: Translate): Message {
  switch (details.reason) {
    case 'OPEN_ITEMS':
      return { key: 'design.publish.blocked.OPEN_ITEMS', params: {} };
    case 'CABINETS_MISMATCH': {
      const { general, secondaries } = details.cabinets;
      return {
        key: 'siteDrawings.blocked.CABINETS_MISMATCH',
        params: {
          generalCount: ltr(general.count),
          secondaryCount: ltr(secondaries.reduce((sum, s) => sum + s.side.count, 0)),
          onlyGeneral: names(details.cabinets.missingInSecondaries),
          onlySecondary: names(details.cabinets.missingInGeneral),
          inSeveral: names(details.cabinets.inSeveralSecondaries),
          unnamed: ltr(general.unnamed + secondaries.reduce((sum, s) => sum + s.side.unnamed, 0)),
        },
      };
    }
    case 'CABINET_IN_OTHER_SITE':
      return {
        key: 'siteDrawings.blocked.CABINET_IN_OTHER_SITE',
        params: {
          cabinets: details.cabinets.map((c) => `${ltr(c.name)} (${c.otherSiteName})`).join(', '),
        },
      };
    case 'SITE_INCOMPLETE':
      return {
        key: 'siteDrawings.blocked.SITE_INCOMPLETE',
        params: { kinds: details.missingKinds.map((k) => t(`drawingKind.${k}`)).join(', ') },
      };
    case 'SITE_UNASSIGNED':
      return {
        key: 'siteDrawings.blocked.SITE_UNASSIGNED',
        params: { drawing: drawingName(details, t) },
      };
    case 'DRAWING_NOT_READY':
      return {
        key: 'siteDrawings.blocked.DRAWING_NOT_READY',
        params: {
          drawing: drawingName(details, t),
          state: t(`siteDrawings.notReady.${details.state}`),
        },
      };
    case 'INSTALLATION_UNCLEAR':
      return {
        key: 'design.publish.blocked.INSTALLATION_UNCLEAR',
        params: {
          drawing: t(`drawingKind.${details.drawingKind}`),
          count: ltr(details.issueCount),
          issues: details.issues
            .map((issue) => {
              const m = installationIssueMessage(issue);
              return t(m.key, m.params);
            })
            .join(' '),
        },
      };
    case 'BOX_TYPES_UNCLEAR':
      return {
        key: 'design.publish.blocked.BOX_TYPES_UNCLEAR',
        params: {
          drawing: t(`drawingKind.${details.drawingKind}`),
          count: ltr(details.issueCount),
          issues: details.issues
            .map((issue) => {
              const m = boxTypeIssueMessage(issue);
              return t(m.key, m.params);
            })
            .join(' '),
        },
      };
    case 'CRS_UNKNOWN':
      return {
        key: 'design.publish.blocked.CRS_UNKNOWN',
        params: { drawing: t(`drawingKind.${details.drawingKind}`) },
      };
    case 'PLACEMENT_MISSING':
      return {
        key: 'design.publish.blocked.PLACEMENT_MISSING',
        params: { drawing: t(`drawingKind.${details.drawingKind}`) },
      };
    case 'PROBLEMS_OPEN':
      return {
        key: 'design.publish.blocked.PROBLEMS_OPEN',
        params: {
          drawing: t(`drawingKind.${details.drawingKind}`),
          count: ltr(details.problemCount),
        },
      };
  }
}

const REVISION_REASONS = ['NOT_DRAFT', 'NOT_DISCARDABLE', 'REVISION_LOCKED'] as const;

/** A failed publish / discard: the refusal's own words, a known reason, else the error code. */
export function revisionErrorMessage(error: unknown, t: Translate): Message {
  if (!(error instanceof ApiError)) return { key: 'errors.INTERNAL', params: {} };
  if (error.code === 'CONFLICT') {
    const blocked = PublishBlockedDetailsSchema.safeParse(error.details);
    if (blocked.success) return publishBlockedMessage(blocked.data, t);
  }
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  const known = REVISION_REASONS.find((candidate) => candidate === reason);
  if (known && (error.code === 'CONFLICT' || error.code === 'VALIDATION_FAILED')) {
    return { key: `design.error.${known}`, params: {} };
  }
  return { key: `errors.${error.code}`, params: {} };
}
