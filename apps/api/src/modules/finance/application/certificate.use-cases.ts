import {
  addExact,
  certificateNumberProblems,
  certificateTotals,
  compareExact,
  EVENT_ENTITIES,
  EVENT_TYPES,
  numberElements,
  type Certificate,
  type CertificateConflictReason,
  type CertificateLine,
  type CertificateListResponse,
  type CertificateNumberEdit,
  type CertificateNumberRow,
  type CertificateNumbersResponse,
  type CertificateOptionsResponse,
  type CertificateScope,
  type CertificateStageReadiness,
  type CertificateTotals,
  type CreateCertificateRequest,
  type ElementStage,
  type IssueCertificateRequest,
  type MappingRule,
  type RecordClientApprovalRequest,
  type ReviseCertificateRequest,
  type SaveCertificateNumbersRequest,
  type UpdateCertificateDraftRequest,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock, IdGenerator } from '../../../common/clock.js';
import { exportRequested } from '../../asbuilt/application/export.use-cases.js';
import type { NewExport } from '../../asbuilt/application/ports.js';
import {
  applyClientApproval,
  computeCertificate,
  overlappingPicks,
  partCovers,
  scopeRefusal,
  statusRefusal,
  type ComputedCertificate,
  type DrawingKind,
} from '../domain/certificate.js';
import type { TakenMaterial } from '../domain/certificate-materials.js';
import {
  cabinetReadiness,
  elementReadiness,
  elementsToNumber,
  siteDrawingOf,
  unfinishedPicks,
  type SiteDrawing,
} from '../domain/certificate-readiness.js';
import { certificateDrawings } from '../domain/certificate-drawings.js';
import type {
  CertificateDrawings,
  CertificateRecord,
  CertificateTx,
  CertificateUnitOfWork,
  FrozenVersion,
  WorkOrderContext,
} from './certificate.ports.js';

const MESSAGES: Record<CertificateConflictReason, string> = {
  VERSION_CHANGED: 'The certificate was changed since you read it; reload it',
  NOT_DRAFT: 'Only a draft can be changed this way',
  NOT_ISSUED: 'The certificate is not issued yet',
  FINAL: 'The client approved this certificate; it is final',
  NOTHING_TO_INVOICE: 'The scope holds no accepted quantity that is not invoiced yet',
  SITE_NOT_IN_WORK_ORDER: 'A site is not in the work order',
  CABINET_NOT_FOUND: 'A cabinet is not in the drawings of its site',
  ELEMENT_NOT_FOUND: 'An element is not in a General drawing of the certificate’s sites',
  OUTSIDE_ZONE_WORK: 'Accepted work on Secondary elements outside every zone is not invoiced',
  PLANNING_MISSING: 'A drawing of the certificate has no accepted planning',
  CUT_NOT_AVAILABLE: 'More client cut added back than is open for the item',
  CLIENT_QUANTITY_ABOVE_CERTIFICATE: 'The client quantity is above the certificate quantity',
  VAT_PERCENT_MISSING: 'The contract has no VAT % yet',
  OVERLAPS_DRAFT: 'Another open draft of the work order holds this pick',
  CABINET_NOT_FINISHED: 'A cabinet is not finished yet in the work it is picked for',
  ELEMENT_NOT_FINISHED: 'An element is not finished yet in the work it is picked for',
  NUMBERS_INVALID: 'The numbers of a cabinet do not run 1, 2, 3… once each',
};

function conflict(reason: CertificateConflictReason, details: Record<string, unknown> = {}) {
  return new AppError('CONFLICT', MESSAGES[reason], { reason, ...details });
}

/** UUIDs canonical (lower case) and decimals in their shortest form, as stored. */
function normalizeScope(scope: CertificateScope): CertificateScope {
  return {
    siteIds: scope.siteIds.map((id) => id.toLowerCase()),
    cabinets: scope.cabinets.map((c) => ({ ...c, siteId: c.siteId.toLowerCase() })),
    mainElements: scope.mainElements.map((e) => ({ ...e, featureId: e.featureId.toLowerCase() })),
    addClientCuts: scope.addClientCuts.map((cut) => ({
      workOrderItemId: cut.workOrderItemId.toLowerCase(),
      quantity: addExact(cut.quantity),
    })),
  };
}

const canonicalEdits = (edits: readonly CertificateNumberEdit[]): CertificateNumberEdit[] =>
  edits.map(({ featureId, number }) => ({ featureId: featureId.toLowerCase(), number }));

/** Works → علاوة (the work order's %, none when null) → VAT on both → grand total. */
const totalsOf = (
  lines: readonly CertificateLine[],
  percents: { allowancePercent: string | null; vatPercent: string | null },
): CertificateTotals =>
  certificateTotals({
    lines,
    allowancePercent: percents.allowancePercent,
    vatPercent: percents.vatPercent,
  });

/**
 * ADR-063 part 4: the client certificate. Draft (live) → issue (number of the contract, frozen
 * version 1) → revisions (same number, new frozen version, reason) → client approval (final).
 * Every write holds the project lock (the line review's), so decisions and certificates never race.
 *
 * ADR-097: a cabinet or a General element enters only when it is finished in the picked stage, the
 * certificate numbers the boxes and رينج of its cabinets, and every version freezes its drawings.
 */
export class ClientCertificateUseCases {
  constructor(
    private readonly uow: CertificateUnitOfWork,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly drawings: CertificateDrawings,
  ) {}

  // ---------- reads ----------

  options(projectId: string): Promise<CertificateOptionsResponse> {
    return this.uow.run(async (tx) => {
      const context = await contextOf(tx, projectId);
      const facts = await tx.optionsFacts(projectId, context.workOrderId);
      const opens = (match: (line: (typeof facts.lines)[number]) => boolean) => ({
        civilOpen: facts.lines.some((line) => match(line) && partCovers('civil', line.workType)),
        installationOpen: facts.lines.some(
          (line) => match(line) && partCovers('installation', line.workType),
        ),
      });
      // ADR-097: only what has something to invoice is judged, on the sites that hold it.
      const working = new Set(
        facts.lines.filter((line) => line.workType !== 'planning').map((line) => line.siteId),
      );
      const drawings = await this.drawingsOf(tx, projectId, [...working], ['general', 'secondary']);
      const readiness = (
        { civilOpen, installationOpen }: ReturnType<typeof opens>,
        judge: (stage: ElementStage) => CertificateStageReadiness,
      ) => ({
        ...(civilOpen ? { civil: judge('civil') } : {}),
        ...(installationOpen ? { installation: judge('installation') } : {}),
      });
      return {
        sites: facts.sites,
        cabinets: facts.cabinets.map(({ siteId, cabinetName, key }) => {
          const open = opens((line) => line.siteId === siteId && line.cabinetKey === key);
          return {
            siteId,
            cabinetName,
            ...open,
            ...readiness(open, (stage) => cabinetReadiness(drawings, siteId, cabinetName, stage)),
          };
        }),
        mainElements: facts.elements.map((element) => {
          const open = opens(
            (line) => line.drawingKind === 'general' && line.featureId === element.featureId,
          );
          return {
            ...element,
            ...open,
            ...readiness(open, (stage) => elementReadiness(drawings, element.featureId, stage)),
          };
        }),
        clientCuts: facts.items
          .filter((item) => compareExact(item.clientCutOpen, '0') > 0)
          .map((item) => ({
            workOrderItemId: item.workOrderItemId,
            code: item.code,
            description: item.description,
            unit: item.unit,
            open: item.clientCutOpen,
          })),
        vatPercent: context.vatPercent,
      };
    });
  }

  list(projectId: string): Promise<CertificateListResponse> {
    return this.uow.run(async (tx) => {
      const context = await contextOf(tx, projectId);
      const records = await tx.list(projectId);
      const items = [];
      for (const record of records) {
        const figures =
          record.status === 'draft'
            ? { ...(await draftFigures(tx, record, context)), issueDate: null }
            : await tx.latestVersion(record.id, record.version);
        const { lines, totals } = figures;
        items.push({
          id: record.id,
          number: record.number,
          status: record.status,
          version: record.version,
          issueDate: figures.issueDate,
          currency: record.currency,
          createdAt: record.createdAt.toISOString(),
          clientApprovedOn: record.clientApprovedOn,
          grandTotal: totals.grandTotal,
          lineCount: lines.length,
        });
      }
      return { items };
    });
  }

  get(projectId: string, certificateId: string): Promise<Certificate> {
    return this.uow.run(async (tx) => {
      const context = await contextOf(tx, projectId);
      const record = await findOrThrow(tx, projectId, certificateId, false);
      return this.view(tx, record, context);
    });
  }

  /** ADR-097: the As-Built numbers: live on a draft, frozen on an issued version. */
  numbers(projectId: string, certificateId: string): Promise<CertificateNumbersResponse> {
    return this.uow.run(async (tx) => {
      const record = await findOrThrow(tx, projectId, certificateId, false);
      if (record.status !== 'draft') {
        const rows = await tx.frozenNumbers(record.id, record.version);
        return { version: record.version, rows, problems: [] };
      }
      const drawings = await this.drawingsOfScope(tx, projectId, record.scope);
      const rows = numbersOf(record.scope, drawings, record.numbers);
      return { version: record.version, rows, problems: certificateNumberProblems(rows) };
    });
  }

  private async drawingsOf(
    tx: CertificateTx,
    projectId: string,
    siteIds: readonly string[],
    kinds: readonly DrawingKind[],
  ): Promise<SiteDrawing[]> {
    if (siteIds.length === 0 || kinds.length === 0) return [];
    const sources = await tx.drawingSources(projectId, siteIds, kinds, this.clock.now());
    return sources.map(siteDrawingOf);
  }

  /** The drawings the picks of the scope lie on. */
  private drawingsOfScope(
    tx: CertificateTx,
    projectId: string,
    scope: CertificateScope,
  ): Promise<SiteDrawing[]> {
    return this.drawingsOf(tx, projectId, scope.siteIds, [
      ...(scope.mainElements.length > 0 ? (['general'] as const) : []),
      ...(scope.cabinets.length > 0 ? (['secondary'] as const) : []),
    ]);
  }

  /** A version put in force, then its drawings handed over: only what is committed is written. */
  private async andDrawings(
    work: (tx: CertificateTx) => Promise<{ certificate: Certificate; files: NewExport[] }>,
  ): Promise<Certificate> {
    const { certificate, files } = await this.uow.run(work);
    await this.drawings.dispatch(files);
    return certificate;
  }

  /**
   * What every drawing of the version shows, frozen with it: its elements as they stand now, with
   * the numbers the version gives them.
   */
  private async freezeDrawings(
    tx: CertificateTx,
    input: { projectId: string; certificateId: string; userId: string },
    frozen: Pick<FrozenVersion, 'version' | 'scope'>,
    drawings: readonly SiteDrawing[],
    numbers: readonly CertificateNumberRow[],
  ): Promise<NewExport[]> {
    const mappings = new Map<string, readonly MappingRule[]>();
    for (const { source } of drawings) {
      const { id } = source.revision;
      mappings.set(id, await tx.drawingMapping(input.projectId, id));
    }
    const at = this.clock.now();
    const rows = certificateDrawings(frozen.scope, drawings, numbers, mappings).map(
      ({ revisionId, model }): NewExport => ({
        id: this.ids.next(),
        projectId: input.projectId,
        revisionId,
        jobId: this.ids.next(),
        requestedBy: input.userId,
        at,
        model,
        certificate: { id: input.certificateId, version: frozen.version },
      }),
    );
    await tx.insertDrawings(rows);
    for (const row of rows) await tx.appendEvent(exportRequested(row));
    return rows;
  }

  // ---------- draft ----------

  create(input: {
    projectId: string;
    userId: string;
    request: CreateCertificateRequest;
  }): Promise<Certificate> {
    const scope = normalizeScope(input.request.scope);
    return this.uow.run(async (tx) => {
      await tx.lockProject(input.projectId);
      const context = await contextOf(tx, input.projectId);
      const drawings = await this.drawingsOfScope(tx, input.projectId, scope);
      await computeDraftable(tx, input.projectId, context, scope, null, drawings);
      await assertNoOverlap(tx, input.projectId, scope, null);
      const record: CertificateRecord = {
        id: this.ids.next(),
        projectId: input.projectId,
        workOrderId: context.workOrderId,
        contractId: context.contractId,
        status: 'draft',
        number: null,
        version: 1,
        scope,
        numbers: [],
        currency: context.currency,
        createdAt: this.clock.now(),
        issuedAt: null,
        clientApprovedOn: null,
      };
      await tx.insertDraft(record, input.userId);
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.certificate,
        entityId: record.id,
        type: EVENT_TYPES.certificateCreated,
        actorId: input.userId,
        payload: { version: 1, workOrderId: context.workOrderId, scope },
      });
      return this.view(tx, record, context, drawings);
    });
  }

  updateScope(input: {
    projectId: string;
    certificateId: string;
    userId: string;
    request: UpdateCertificateDraftRequest;
  }): Promise<Certificate> {
    const scope = normalizeScope(input.request.scope);
    return this.uow.run(async (tx) => {
      await tx.lockProject(input.projectId);
      const context = await contextOf(tx, input.projectId);
      const record = await findOrThrow(tx, input.projectId, input.certificateId, true);
      assertAction(record, 'editDraft', input.request.expectedVersion);
      const drawings = await this.drawingsOfScope(tx, input.projectId, scope);
      await computeDraftable(tx, input.projectId, context, scope, null, drawings);
      await assertNoOverlap(tx, input.projectId, scope, record.id);
      const version = record.version + 1;
      await tx.updateDraftScope(record.id, scope, version);
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.certificate,
        entityId: record.id,
        type: EVENT_TYPES.certificateDraftChanged,
        actorId: input.userId,
        payload: { version, before: record.scope, after: scope },
      });
      return this.view(tx, { ...record, scope, version }, context, drawings);
    });
  }

  /** ADR-097: the numbers written by hand; what equals the proposal is not kept. */
  saveNumbers(input: {
    projectId: string;
    certificateId: string;
    userId: string;
    request: SaveCertificateNumbersRequest;
  }): Promise<CertificateNumbersResponse> {
    return this.uow.run(async (tx) => {
      await tx.lockProject(input.projectId);
      const record = await findOrThrow(tx, input.projectId, input.certificateId, true);
      assertAction(record, 'editDraft', input.request.expectedVersion);
      const drawings = await this.drawingsOfScope(tx, input.projectId, record.scope);
      const proposed = new Map(
        numbersOf(record.scope, drawings, []).map((row) => [row.featureId, row.proposed]),
      );
      const numbers = canonicalEdits(input.request.numbers).filter((edit) => {
        const known = proposed.get(edit.featureId);
        return known !== undefined && known !== edit.number;
      });
      const rows = numbersOf(record.scope, drawings, numbers);
      assertNumbers(rows);
      const version = record.version + 1;
      await tx.updateDraftNumbers(record.id, numbers, version);
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.certificate,
        entityId: record.id,
        type: EVENT_TYPES.certificateDraftChanged,
        actorId: input.userId,
        payload: { version, numbersBefore: record.numbers, numbersAfter: numbers },
      });
      return { version, rows, problems: [] };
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
        entity: EVENT_ENTITIES.certificate,
        entityId: record.id,
        type: EVENT_TYPES.certificateDraftDeleted,
        actorId: input.userId,
        payload: {
          version: record.version,
          workOrderId: record.workOrderId,
          scope: record.scope,
          createdAt: record.createdAt.toISOString(),
        },
      });
    });
  }

  // ---------- issue, revise, approve ----------

  issue(input: {
    projectId: string;
    certificateId: string;
    userId: string;
    request: IssueCertificateRequest;
  }): Promise<Certificate> {
    const { request } = input;
    return this.andDrawings(async (tx) => {
      await tx.lockProject(input.projectId);
      const context = await contextOf(tx, input.projectId);
      const record = await findOrThrow(tx, input.projectId, input.certificateId, true);
      assertAction(record, 'issue', request.expectedVersion);
      const vatPercent = vatOf(context);
      const drawings = await this.drawingsOfScope(tx, input.projectId, record.scope);
      const computed = await computeIssuable(
        tx,
        input.projectId,
        context,
        record.scope,
        null,
        drawings,
        request.confirmNoPlanning,
      );
      const numbers = numbersOf(record.scope, drawings, record.numbers);
      assertNumbers(numbers);
      const materials = await tx.materialsOfLines(record.id, computed.sources);
      const number = await tx.takeNextNumber(context.contractId);
      const frozen = freeze(record.scope, computed, {
        version: 1,
        number,
        header: await tx.versionHeader(input.projectId, record.scope.siteIds),
        issueDate: request.issueDate,
        reason: null,
        vatPercent,
        allowancePercent: context.allowancePercent,
        currency: record.currency,
      });
      const at = this.clock.now();
      await tx.insertVersion({
        certificate: record,
        version: frozen,
        sources: computed.sources,
        materials,
        numbers,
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
        entity: EVENT_ENTITIES.certificate,
        entityId: record.id,
        type: EVENT_TYPES.certificateIssued,
        actorId: input.userId,
        payload: {
          number,
          version: 1,
          issueDate: request.issueDate,
          confirmedNoPlanning: computed.checks.planningMissing.length > 0,
          ...snapshotOf(frozen, computed, materials, numbers),
        },
      });
      const issued: CertificateRecord = {
        ...record,
        status: 'issued',
        number,
        version: 1,
        numbers: [],
        issuedAt: at,
      };
      return {
        certificate: await this.view(tx, issued, context, drawings),
        files: await this.freezeDrawings(tx, input, frozen, drawings, numbers),
      };
    });
  }

  revise(input: {
    projectId: string;
    certificateId: string;
    userId: string;
    request: ReviseCertificateRequest;
  }): Promise<Certificate> {
    const { request } = input;
    const scope = normalizeScope(request.scope);
    return this.andDrawings(async (tx) => {
      await tx.lockProject(input.projectId);
      const context = await contextOf(tx, input.projectId);
      const record = await findOrThrow(tx, input.projectId, input.certificateId, true);
      assertAction(record, 'revise', request.expectedVersion);
      const vatPercent = vatOf(context);
      const previous = await tx.latestVersion(record.id, record.version);
      const drawings = await this.drawingsOfScope(tx, input.projectId, scope);
      const computed = await computeIssuable(
        tx,
        input.projectId,
        context,
        scope,
        record.id,
        drawings,
        request.confirmNoPlanning,
      );
      await assertNoOverlap(tx, input.projectId, scope, record.id);
      // What the earlier versions numbered is proposed again as it is.
      const numbers = numbersOf(scope, drawings, canonicalEdits(request.numbers));
      assertNumbers(numbers);
      const materials = await tx.materialsOfLines(record.id, computed.sources);
      const number = record.number ?? previous.number;
      const version = record.version + 1;
      const frozen = freeze(scope, computed, {
        version,
        number,
        header: await tx.versionHeader(input.projectId, scope.siteIds),
        issueDate: request.issueDate ?? previous.issueDate,
        reason: request.reason,
        vatPercent,
        allowancePercent: context.allowancePercent,
        currency: record.currency,
      });
      await tx.insertVersion({
        certificate: record,
        version: frozen,
        sources: computed.sources,
        materials,
        numbers,
        userId: input.userId,
        at: this.clock.now(),
      });
      await tx.markVersion({
        certificateId: record.id,
        number,
        version,
        scope,
        issuedAt: record.issuedAt,
      });
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.certificate,
        entityId: record.id,
        type: EVENT_TYPES.certificateRevised,
        actorId: input.userId,
        payload: {
          number,
          version,
          reason: request.reason,
          issueDate: frozen.issueDate,
          previousScope: record.scope,
          ...snapshotOf(frozen, computed, materials, numbers),
        },
      });
      return {
        certificate: await this.view(tx, { ...record, version, scope }, context, drawings),
        files: await this.freezeDrawings(tx, input, frozen, drawings, numbers),
      };
    });
  }

  recordClientApproval(input: {
    projectId: string;
    certificateId: string;
    userId: string;
    request: RecordClientApprovalRequest;
  }): Promise<Certificate> {
    const { request } = input;
    return this.uow.run(async (tx) => {
      await tx.lockProject(input.projectId);
      const context = await contextOf(tx, input.projectId);
      const record = await findOrThrow(tx, input.projectId, input.certificateId, true);
      assertAction(record, 'approve', request.expectedVersion);
      const frozen = await tx.latestVersion(record.id, record.version);
      const applied = applyClientApproval(
        frozen.lines,
        request.lines.map((line) => ({
          workOrderItemId: line.workOrderItemId.toLowerCase(),
          clientQuantity: line.clientQuantity,
        })),
      );
      if (!applied.ok) {
        if (applied.reason === 'ABOVE') {
          throw conflict('CLIENT_QUANTITY_ABOVE_CERTIFICATE', {
            workOrderItemId: applied.workOrderItemId,
          });
        }
        throw new AppError(
          'VALIDATION_FAILED',
          'The item is not in the certificate',
          { reason: 'ITEM_NOT_IN_CERTIFICATE', workOrderItemId: applied.workOrderItemId },
          422,
        );
      }
      await tx.recordClientApproval({
        certificateId: record.id,
        version: record.version,
        lines: applied.lines,
        approvedOn: request.approvedOn,
        note: request.note,
        userId: input.userId,
        at: this.clock.now(),
      });
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.certificate,
        entityId: record.id,
        type: EVENT_TYPES.certificateClientApproved,
        actorId: input.userId,
        payload: {
          number: record.number,
          version: record.version,
          approvedOn: request.approvedOn,
          note: request.note,
          lines: applied.lines.map((line) => ({
            workOrderItemId: line.workOrderItemId,
            quantity: line.quantity,
            clientQuantity: line.clientQuantity,
            clientCut: line.clientCut,
          })),
        },
      });
      return this.view(
        tx,
        { ...record, status: 'client_approved', clientApprovedOn: request.approvedOn },
        context,
      );
    });
  }

  private async view(
    tx: CertificateTx,
    record: CertificateRecord,
    context: WorkOrderContext,
    known?: readonly SiteDrawing[],
  ): Promise<Certificate> {
    const base = {
      id: record.id,
      contractId: record.contractId,
      projectId: record.projectId,
      number: record.number,
      status: record.status,
      version: record.version,
      currency: record.currency,
      createdAt: record.createdAt.toISOString(),
      issuedAt: record.issuedAt?.toISOString() ?? null,
      clientApprovedOn: record.clientApprovedOn,
    };
    // A final certificate is never made again: nothing of the drawings is checked for it.
    const drawings =
      record.status === 'client_approved'
        ? []
        : (known ?? (await this.drawingsOfScope(tx, record.projectId, record.scope)));
    const unfinished =
      record.status === 'client_approved' ? [] : unfinishedPicks(record.scope, drawings);
    if (record.status === 'draft') {
      const { lines, totals, computed } = await draftFigures(tx, record, context);
      const numbers = certificateNumberProblems(numbersOf(record.scope, drawings, record.numbers));
      return {
        ...base,
        issueDate: null,
        scope: record.scope,
        lines,
        totals,
        history: await tx.draftHistory(record.id),
        checks: { ...computed.checks, unfinished, numbers },
      };
    }
    const frozen = await tx.latestVersion(record.id, record.version);
    // The checks a revision of the same scope would hit (its own sources not counted as taken).
    const { computed } = await compute(tx, record.projectId, context, frozen.scope, record.id);
    return {
      ...base,
      issueDate: frozen.issueDate,
      scope: frozen.scope,
      lines: frozen.lines,
      totals: frozen.totals,
      history: await tx.versionHistory(record.id),
      checks: { ...computed.checks, unfinished },
    };
  }
}

// ---------- helpers ----------

export async function contextOf(tx: CertificateTx, projectId: string): Promise<WorkOrderContext> {
  const context = await tx.workOrderContext(projectId);
  if (!context) throw new AppError('NOT_FOUND', 'The project has no work order under a contract');
  return context;
}

async function findOrThrow(
  tx: CertificateTx,
  projectId: string,
  certificateId: string,
  lock: boolean,
): Promise<CertificateRecord> {
  const record = await tx.find(projectId, certificateId, lock);
  if (!record) throw new AppError('NOT_FOUND', 'Certificate not found');
  return record;
}

/** Status first (the action must fit), then the optimistic version. */
function assertAction(
  record: CertificateRecord,
  action: Parameters<typeof statusRefusal>[1],
  expectedVersion: number,
): void {
  const refusal = statusRefusal(record.status, action);
  if (refusal) throw conflict(refusal, { status: record.status });
  if (record.version !== expectedVersion) {
    throw conflict('VERSION_CHANGED', { currentVersion: record.version });
  }
}

function vatOf(context: WorkOrderContext): string {
  if (context.vatPercent === null) throw conflict('VAT_PERCENT_MISSING');
  return context.vatPercent;
}

async function assertNoOverlap(
  tx: CertificateTx,
  projectId: string,
  scope: CertificateScope,
  selfId: string | null,
): Promise<void> {
  const drafts = (await tx.list(projectId)).filter(
    (record) => record.status === 'draft' && record.id !== selfId,
  );
  for (const draft of drafts) {
    const overlap = overlappingPicks(scope, draft.scope);
    if (overlap.cabinets.length + overlap.mainElements.length + overlap.clientCuts.length > 0) {
      throw conflict('OVERLAPS_DRAFT', { certificateId: draft.id, ...overlap });
    }
  }
}

export async function compute(
  tx: CertificateTx,
  projectId: string,
  context: WorkOrderContext,
  scope: CertificateScope,
  excludeCertificateId: string | null,
): Promise<{ computed: ComputedCertificate; refusal: ReturnType<typeof scopeRefusal> }> {
  const facts = await tx.scopeFacts(
    projectId,
    context.workOrderId,
    scope.siteIds,
    scope.mainElements.map((element) => element.featureId),
    excludeCertificateId,
  );
  return {
    computed: computeCertificate({ scope, lines: facts.lines, items: facts.items }),
    refusal: scopeRefusal(scope, facts.targets),
  };
}

/** A scope a draft may hold: names that exist, cuts that are open, something to invoice. */
async function computeDraftable(
  tx: CertificateTx,
  projectId: string,
  context: WorkOrderContext,
  scope: CertificateScope,
  excludeCertificateId: string | null,
  drawings: readonly SiteDrawing[],
): Promise<ComputedCertificate> {
  const { computed, refusal } = await compute(tx, projectId, context, scope, excludeCertificateId);
  if (refusal) {
    const { reason, ...details } = refusal;
    throw conflict(reason, details);
  }
  // ADR-097: only what is finished, and accepted, is picked.
  const picks = unfinishedPicks(scope, drawings);
  if (picks.length > 0) {
    const cabinet = picks.some((pick) => pick.cabinetName !== null);
    throw conflict(cabinet ? 'CABINET_NOT_FINISHED' : 'ELEMENT_NOT_FINISHED', { picks });
  }
  if (computed.cutsNotAvailable.length > 0) {
    throw conflict('CUT_NOT_AVAILABLE', { items: computed.cutsNotAvailable });
  }
  if (computed.lines.length === 0) throw conflict('NOTHING_TO_INVOICE');
  return computed;
}

/** A draftable scope that also passes the checks of an issue / revision. */
async function computeIssuable(
  tx: CertificateTx,
  projectId: string,
  context: WorkOrderContext,
  scope: CertificateScope,
  excludeCertificateId: string | null,
  drawings: readonly SiteDrawing[],
  confirmNoPlanning: boolean,
): Promise<ComputedCertificate> {
  const computed = await computeDraftable(
    tx,
    projectId,
    context,
    scope,
    excludeCertificateId,
    drawings,
  );
  if (computed.checks.outsideZone.length > 0) {
    throw conflict('OUTSIDE_ZONE_WORK', { elements: computed.checks.outsideZone });
  }
  if (computed.checks.planningMissing.length > 0 && !confirmNoPlanning) {
    throw conflict('PLANNING_MISSING', { drawings: computed.checks.planningMissing });
  }
  return computed;
}

/** The numbers of the boxes and رينج of the scope, with the ones written by hand. */
function numbersOf(
  scope: CertificateScope,
  drawings: readonly SiteDrawing[],
  edits: readonly CertificateNumberEdit[],
): CertificateNumberRow[] {
  const elements = elementsToNumber(scope, drawings);
  const known = new Set(elements.map((element) => element.featureId));
  return numberElements(
    elements,
    edits.filter((edit) => known.has(edit.featureId)),
  );
}

function assertNumbers(rows: readonly CertificateNumberRow[]): void {
  const problems = certificateNumberProblems(rows);
  if (problems.length > 0) throw conflict('NUMBERS_INVALID', { problems });
}

function freeze(
  scope: CertificateScope,
  computed: ComputedCertificate,
  header: Omit<FrozenVersion, 'scope' | 'totals' | 'lines'>,
): FrozenVersion {
  return {
    ...header,
    scope,
    lines: computed.lines,
    totals: totalsOf(computed.lines, header),
  };
}

function snapshotOf(
  frozen: FrozenVersion,
  computed: ComputedCertificate,
  materials: readonly TakenMaterial[],
  numbers: readonly CertificateNumberRow[],
) {
  return {
    header: frozen.header,
    scope: frozen.scope,
    vatPercent: frozen.vatPercent,
    allowancePercent: frozen.allowancePercent,
    totals: frozen.totals,
    lines: frozen.lines,
    sources: computed.sources,
    materials: materials.map(({ materialId, versionNo, name, unit, quantity }) => ({
      materialId,
      versionNo,
      name,
      unit,
      quantity,
    })),
    numbers: numbers.map(({ featureId, planCode, code }) => ({ featureId, planCode, code })),
  };
}

async function draftFigures(
  tx: CertificateTx,
  record: CertificateRecord,
  context: WorkOrderContext,
): Promise<{ lines: CertificateLine[]; totals: CertificateTotals; computed: ComputedCertificate }> {
  const { computed } = await compute(tx, record.projectId, context, record.scope, null);
  return { lines: computed.lines, totals: totalsOf(computed.lines, context), computed };
}
