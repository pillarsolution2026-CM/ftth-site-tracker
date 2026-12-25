import {
  EVENT_ENTITIES,
  EVENT_TYPES,
  type ContractorCertificate,
  type ContractorCertificateConflictReason,
  type ContractorCertificateDetailLine,
  type ContractorCertificateHeader,
  type ContractorCertificateListResponse,
  type ContractorCertificateOptionsResponse,
  type ContractorCertificateScope,
  type ContractorCertificateSummary,
  type ContractorOwnCertificate,
  type ContractorOwnCertificateListResponse,
  type ContractorOwnCertificateSummary,
  type CreateContractorCertificateRequest,
  type IssueContractorCertificateRequest,
  type ReviseContractorCertificateRequest,
  type UpdateContractorCertificateDraftRequest,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock, IdGenerator } from '../../../common/clock.js';
import {
  computeContractorCertificate,
  contractorOpenFlags,
  contractorScopeRefusal,
  contractorStatusRefusal,
  contractorTotals,
  overlappingContractorPicks,
  type ComputedContractorCertificate,
  type ContractorDetailRow,
} from '../domain/contractor-certificate.js';
import type {
  ContractorCertificateRecord,
  ContractorCertificateTx,
  ContractorCertificateUnitOfWork,
  ContractorOrderContext,
  FrozenContractorVersion,
} from './contractor-certificate.ports.js';

const MESSAGES: Record<ContractorCertificateConflictReason, string> = {
  VERSION_CHANGED: 'The certificate was changed since you read it; reload it',
  NOT_DRAFT: 'Only a draft can be changed this way',
  NOT_ISSUED: 'The certificate is not issued yet',
  NOTHING_TO_INVOICE: 'The scope holds no accepted work of the contractor not certified yet',
  CONTRACTOR_NOT_REGISTERED: 'The contractor is not registered on this work order',
  SITE_NOT_IN_WORK_ORDER: 'A site is not in the work order',
  CABINET_NOT_FOUND: 'A cabinet is not in the drawings of its site',
  ELEMENT_NOT_FOUND: 'An element is not in a General drawing of the certificate’s sites',
  OUTSIDE_ZONE_WORK: 'Accepted work of the contractor outside every zone is not certified',
  OVERLAPS_DRAFT: 'Another open draft of the contractor holds this pick',
  VERSION_NOT_FOUND: 'The certificate has no such version',
};

export function contractorConflict(
  reason: ContractorCertificateConflictReason,
  details: Record<string, unknown> = {},
): AppError {
  return new AppError('CONFLICT', MESSAGES[reason], { reason, ...details });
}

export const contractorCertificateNotFound = (): AppError =>
  new AppError('NOT_FOUND', 'Certificate not found');

/** UUIDs canonical (lower case), as stored. */
function normalizeScope(scope: ContractorCertificateScope): ContractorCertificateScope {
  return {
    siteIds: scope.siteIds.map((id) => id.toLowerCase()),
    cabinets: scope.cabinets.map((c) => ({ ...c, siteId: c.siteId.toLowerCase() })),
    mainElementFeatureIds: scope.mainElementFeatureIds.map((id) => id.toLowerCase()),
  };
}

/**
 * ADR-063 part 6: the contractor certificate. Draft (live) → issue (next number of the contractor
 * on the contract, frozen version 1) → revisions (same number, new frozen version, reason). Every
 * write holds the project lock (the line review's), so decisions and certificates never race.
 */
export class ContractorCertificateUseCases {
  constructor(
    private readonly uow: ContractorCertificateUnitOfWork,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  // ---------- reads ----------

  options(
    projectId: string,
    contractorId: string | undefined,
  ): Promise<ContractorCertificateOptionsResponse> {
    const asked = contractorId?.toLowerCase() ?? null;
    return this.uow.run(async (tx) => {
      const context = await contextOf(tx, projectId);
      if (asked !== null) contractorName(context, asked);
      const facts = await tx.optionsFacts(projectId, context.workOrderId, asked);
      const open = contractorOpenFlags(facts.lines, facts.drawn);
      return {
        contractors: context.contractors,
        sites: facts.sites,
        cabinets: facts.cabinets.map(({ siteId, cabinetName, key }) => ({
          siteId,
          cabinetName,
          ...open.cabinet(siteId, key),
        })),
        mainElements: facts.elements.map((element) => ({
          ...element,
          ...open.element(element.featureId),
        })),
      };
    });
  }

  list(projectId: string): Promise<ContractorCertificateListResponse> {
    return this.uow.run(async (tx) => {
      const context = await contextOf(tx, projectId);
      const items: ContractorCertificateSummary[] = [];
      for (const record of await tx.list(projectId)) {
        const frozen =
          record.status === 'draft' ? null : await tx.frozenVersion(record.id, record.version);
        const figures = frozen ?? (await compute(tx, context, record, record.scope, null)).computed;
        items.push({
          id: record.id,
          contractorId: record.contractorId,
          contractorName:
            frozen?.header.contractorName ?? contractorName(context, record.contractorId),
          number: record.number,
          status: record.status,
          version: record.version,
          issueDate: frozen?.issueDate ?? null,
          currency: record.currency,
          total: figures.total,
          createdAt: record.createdAt.toISOString(),
          lineCount: figures.lines.length,
        });
      }
      return { items };
    });
  }

  get(projectId: string, certificateId: string): Promise<ContractorCertificate> {
    return this.uow.run(async (tx) => {
      const context = await contextOf(tx, projectId);
      return view(tx, await findOrThrow(tx, projectId, certificateId, false), context);
    });
  }

  // ---------- draft ----------

  create(input: {
    projectId: string;
    userId: string;
    request: CreateContractorCertificateRequest;
  }): Promise<ContractorCertificate> {
    const scope = normalizeScope(input.request.scope);
    return this.uow.run(async (tx) => {
      await tx.lockProject(input.projectId);
      const context = await contextOf(tx, input.projectId);
      const record: ContractorCertificateRecord = {
        id: this.ids.next(),
        projectId: input.projectId,
        workOrderId: context.workOrderId,
        contractId: context.contractId,
        contractorId: input.request.contractorId.toLowerCase(),
        status: 'draft',
        number: null,
        version: 1,
        scope,
        currency: context.currency,
        createdAt: this.clock.now(),
        issuedAt: null,
      };
      await computeDraftable(tx, context, record, scope, null);
      await assertNoOverlap(tx, record, scope);
      await tx.insertDraft(record, input.userId);
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.contractorCertificate,
        entityId: record.id,
        type: EVENT_TYPES.contractorCertificateCreated,
        actorId: input.userId,
        payload: {
          version: 1,
          workOrderId: context.workOrderId,
          contractorId: record.contractorId,
          scope,
        },
      });
      return view(tx, record, context);
    });
  }

  updateScope(input: {
    projectId: string;
    certificateId: string;
    userId: string;
    request: UpdateContractorCertificateDraftRequest;
  }): Promise<ContractorCertificate> {
    const scope = normalizeScope(input.request.scope);
    return this.uow.run(async (tx) => {
      await tx.lockProject(input.projectId);
      const context = await contextOf(tx, input.projectId);
      const record = await findOrThrow(tx, input.projectId, input.certificateId, true);
      assertAction(record, 'editDraft', input.request.expectedVersion);
      await computeDraftable(tx, context, record, scope, null);
      await assertNoOverlap(tx, record, scope);
      const version = record.version + 1;
      await tx.updateDraftScope(record.id, scope, version);
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.contractorCertificate,
        entityId: record.id,
        type: EVENT_TYPES.contractorCertificateDraftChanged,
        actorId: input.userId,
        payload: { version, before: record.scope, after: scope },
      });
      return view(tx, { ...record, scope, version }, context);
    });
  }

  deleteDraft(input: {
    projectId: string;
    certificateId: string;
    userId: string;
    expectedVersion: number;
  }): Promise<void> {
    return this.uow.run(async (tx) => {
      await tx.lockProject(input.projectId);
      const record = await findOrThrow(tx, input.projectId, input.certificateId, true);
      assertAction(record, 'editDraft', input.expectedVersion);
      await tx.deleteDraft(record.id);
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.contractorCertificate,
        entityId: record.id,
        type: EVENT_TYPES.contractorCertificateDraftDeleted,
        actorId: input.userId,
        payload: {
          version: record.version,
          workOrderId: record.workOrderId,
          contractorId: record.contractorId,
          scope: record.scope,
          createdAt: record.createdAt.toISOString(),
        },
      });
    });
  }

  // ---------- issue and revise ----------

  issue(input: {
    projectId: string;
    certificateId: string;
    userId: string;
    request: IssueContractorCertificateRequest;
  }): Promise<ContractorCertificate> {
    const { request } = input;
    return this.uow.run(async (tx) => {
      await tx.lockProject(input.projectId);
      const context = await contextOf(tx, input.projectId);
      const record = await findOrThrow(tx, input.projectId, input.certificateId, true);
      assertAction(record, 'issue', request.expectedVersion);
      const computed = await computeIssuable(tx, context, record, record.scope, null);
      const number = await tx.takeNextNumber(record.contractId, record.contractorId);
      const frozen: FrozenContractorVersion = {
        version: 1,
        number,
        scope: record.scope,
        issueDate: request.issueDate,
        reason: null,
        currency: record.currency,
        ...figuresOf(context, record, computed),
      };
      const at = this.clock.now();
      await tx.insertVersion({
        certificate: record,
        version: frozen,
        sources: computed.sources,
        userId: input.userId,
        at,
      });
      await tx.markVersion({
        certificateId: record.id,
        number,
        version: 1,
        scope: record.scope,
        issuedAt: at,
      });
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.contractorCertificate,
        entityId: record.id,
        type: EVENT_TYPES.contractorCertificateIssued,
        actorId: input.userId,
        payload: snapshotOf(record, frozen, computed),
      });
      return view(tx, { ...record, status: 'issued', number, version: 1, issuedAt: at }, context);
    });
  }

  revise(input: {
    projectId: string;
    certificateId: string;
    userId: string;
    request: ReviseContractorCertificateRequest;
  }): Promise<ContractorCertificate> {
    const { request } = input;
    const scope = normalizeScope(request.scope);
    return this.uow.run(async (tx) => {
      await tx.lockProject(input.projectId);
      const context = await contextOf(tx, input.projectId);
      const record = await findOrThrow(tx, input.projectId, input.certificateId, true);
      assertAction(record, 'revise', request.expectedVersion);
      const previous = await tx.frozenVersion(record.id, record.version);
      const computed = await computeIssuable(tx, context, record, scope, record.id);
      await assertNoOverlap(tx, record, scope);
      const frozen: FrozenContractorVersion = {
        version: record.version + 1,
        number: previous.number,
        scope,
        issueDate: request.issueDate ?? previous.issueDate,
        reason: request.reason,
        currency: record.currency,
        ...figuresOf(context, record, computed),
      };
      await tx.insertVersion({
        certificate: record,
        version: frozen,
        sources: computed.sources,
        userId: input.userId,
        at: this.clock.now(),
      });
      await tx.markVersion({
        certificateId: record.id,
        number: frozen.number,
        version: frozen.version,
        scope,
        issuedAt: record.issuedAt,
      });
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.contractorCertificate,
        entityId: record.id,
        type: EVENT_TYPES.contractorCertificateRevised,
        actorId: input.userId,
        payload: { previousScope: record.scope, ...snapshotOf(record, frozen, computed) },
      });
      return view(tx, { ...record, version: frozen.version, scope }, context);
    });
  }
}

/**
 * The contractor's own issued certificates (latest version). `contractorId` comes from his account
 * only; a draft, another contractor's or an unknown certificate is the same 404.
 */
export class ContractorOwnCertificateUseCases {
  constructor(private readonly uow: ContractorCertificateUnitOfWork) {}

  list(contractorId: string): Promise<ContractorOwnCertificateListResponse> {
    return this.uow.run(async (tx) => {
      const items: ContractorOwnCertificateSummary[] = [];
      for (const record of await tx.listIssuedOf(contractorId)) {
        items.push(ownSummary(record.id, await tx.frozenVersion(record.id, record.version)));
      }
      return { items };
    });
  }

  get(contractorId: string, certificateId: string): Promise<ContractorOwnCertificate> {
    return this.uow.run(async (tx) => {
      const record = await tx.findIssuedOf(contractorId, certificateId);
      if (!record) throw contractorCertificateNotFound();
      const frozen = await tx.frozenVersion(record.id, record.version);
      return {
        ...ownSummary(record.id, frozen),
        header: frozen.header,
        lines: frozen.lines,
        detail: publicDetail(frozen.detail),
        sections: contractorTotals(frozen.lines).sections,
      };
    });
  }
}

// ---------- helpers ----------

const ownSummary = (
  id: string,
  frozen: FrozenContractorVersion,
): ContractorOwnCertificateSummary => ({
  id,
  number: frozen.number,
  version: frozen.version,
  issueDate: frozen.issueDate,
  contractNumber: frozen.header.contractNumber,
  workOrderNumber: frozen.header.workOrderNumber,
  currency: frozen.currency,
  total: frozen.total,
});

/** The user ids the rows are grouped by stay inside. */
function publicDetail(rows: readonly ContractorDetailRow[]): ContractorCertificateDetailLine[] {
  return rows.map((row) => ({
    workOrderItemId: row.workOrderItemId,
    code: row.code,
    description: row.description,
    scope: row.scope,
    unit: row.unit,
    workType: row.workType,
    quantity: row.quantity,
    unitPrice: row.unitPrice,
    lineTotal: row.lineTotal,
    place: row.place,
    siteId: row.siteId,
    siteName: row.siteName,
    cabinetName: row.cabinetName,
    supervisorName: row.supervisorName,
  }));
}

async function contextOf(
  tx: ContractorCertificateTx,
  projectId: string,
): Promise<ContractorOrderContext> {
  const context = await tx.context(projectId);
  if (!context) throw new AppError('NOT_FOUND', 'The project has no work order under a contract');
  return context;
}

async function findOrThrow(
  tx: ContractorCertificateTx,
  projectId: string,
  certificateId: string,
  lock: boolean,
): Promise<ContractorCertificateRecord> {
  const record = await tx.find(projectId, certificateId, lock);
  if (!record) throw contractorCertificateNotFound();
  return record;
}

function contractorName(context: ContractorOrderContext, contractorId: string): string {
  const contractor = context.contractors.find((entry) => entry.id === contractorId);
  if (!contractor) throw contractorConflict('CONTRACTOR_NOT_REGISTERED', { contractorId });
  return contractor.name;
}

/** Status first (the action must fit), then the optimistic version. */
function assertAction(
  record: ContractorCertificateRecord,
  action: Parameters<typeof contractorStatusRefusal>[1],
  expectedVersion: number,
): void {
  const refusal = contractorStatusRefusal(record.status, action);
  if (refusal) throw contractorConflict(refusal, { status: record.status });
  if (record.version !== expectedVersion) {
    throw contractorConflict('VERSION_CHANGED', { currentVersion: record.version });
  }
}

async function assertNoOverlap(
  tx: ContractorCertificateTx,
  record: ContractorCertificateRecord,
  scope: ContractorCertificateScope,
): Promise<void> {
  for (const draft of await tx.list(record.projectId)) {
    if (
      draft.status !== 'draft' ||
      draft.id === record.id ||
      draft.contractorId !== record.contractorId
    ) {
      continue;
    }
    const overlap = overlappingContractorPicks(scope, draft.scope);
    if (overlap.cabinets.length + overlap.mainElements.length > 0) {
      throw contractorConflict('OVERLAPS_DRAFT', { certificateId: draft.id, ...overlap });
    }
  }
}

async function compute(
  tx: ContractorCertificateTx,
  context: ContractorOrderContext,
  record: ContractorCertificateRecord,
  scope: ContractorCertificateScope,
  excludeCertificateId: string | null,
): Promise<{
  computed: ComputedContractorCertificate;
  refusal: ReturnType<typeof contractorScopeRefusal>;
}> {
  const facts = await tx.scopeFacts({
    projectId: record.projectId,
    workOrderId: context.workOrderId,
    contractorId: record.contractorId,
    scope,
    excludeCertificateId,
  });
  return {
    computed: computeContractorCertificate({ scope, ...facts }),
    refusal: contractorScopeRefusal(scope, facts.targets),
  };
}

/** A scope a draft may hold: his registration, names that exist, something to certify. */
async function computeDraftable(
  tx: ContractorCertificateTx,
  context: ContractorOrderContext,
  record: ContractorCertificateRecord,
  scope: ContractorCertificateScope,
  excludeCertificateId: string | null,
): Promise<ComputedContractorCertificate> {
  contractorName(context, record.contractorId);
  const { computed, refusal } = await compute(tx, context, record, scope, excludeCertificateId);
  if (refusal) {
    const { reason, ...details } = refusal;
    throw contractorConflict(reason, details);
  }
  if (computed.lines.length === 0) throw contractorConflict('NOTHING_TO_INVOICE');
  return computed;
}

/** A draftable scope that also passes the checks of an issue / revision. */
async function computeIssuable(
  ...args: Parameters<typeof computeDraftable>
): Promise<ComputedContractorCertificate> {
  const computed = await computeDraftable(...args);
  if (computed.checks.outsideZone.length > 0) {
    throw contractorConflict('OUTSIDE_ZONE_WORK', { elements: computed.checks.outsideZone });
  }
  return computed;
}

/** What a version prints: the live header and figures, frozen as they are now. */
function figuresOf(
  context: ContractorOrderContext,
  record: ContractorCertificateRecord,
  computed: ComputedContractorCertificate,
): Pick<FrozenContractorVersion, 'header' | 'lines' | 'detail' | 'total'> {
  const header: ContractorCertificateHeader = {
    contractNumber: context.contractNumber,
    contractName: context.contractName,
    contractorName: contractorName(context, record.contractorId),
    workOrderNumber: context.workOrderNumber,
    central: context.central,
    governorate: context.governorate,
    siteNames: computed.siteNames,
    cabinetNames: computed.cabinetNames,
    supervisorNames: computed.supervisorNames,
  };
  return { header, lines: computed.lines, detail: computed.detail, total: computed.total };
}

function snapshotOf(
  record: ContractorCertificateRecord,
  frozen: FrozenContractorVersion,
  computed: ComputedContractorCertificate,
): Record<string, unknown> {
  return {
    contractorId: record.contractorId,
    number: frozen.number,
    version: frozen.version,
    issueDate: frozen.issueDate,
    reason: frozen.reason,
    scope: frozen.scope,
    total: frozen.total,
    lines: frozen.lines,
    detail: frozen.detail,
    sources: computed.sources,
  };
}

async function view(
  tx: ContractorCertificateTx,
  record: ContractorCertificateRecord,
  context: ContractorOrderContext,
): Promise<ContractorCertificate> {
  const draft = record.status === 'draft';
  const frozen = draft ? null : await tx.frozenVersion(record.id, record.version);
  const scope = frozen?.scope ?? record.scope;
  // Draft: the live figures. Issued: the checks a revision of the same scope would hit (its own
  // sources not counted as taken).
  const { computed } = await compute(tx, context, record, scope, draft ? null : record.id);
  const figures = frozen ?? figuresOf(context, record, computed);
  return {
    id: record.id,
    contractId: record.contractId,
    projectId: record.projectId,
    contractorId: record.contractorId,
    number: record.number,
    status: record.status,
    version: record.version,
    issueDate: frozen?.issueDate ?? null,
    scope,
    currency: record.currency,
    header: figures.header,
    lines: figures.lines,
    detail: publicDetail(figures.detail),
    sections: contractorTotals(figures.lines).sections,
    total: figures.total,
    checks: computed.checks,
    history: draft ? await tx.draftHistory(record.id) : await tx.versionHistory(record.id),
    createdAt: record.createdAt.toISOString(),
    issuedAt: record.issuedAt?.toISOString() ?? null,
  };
}
