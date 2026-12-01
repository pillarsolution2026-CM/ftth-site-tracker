import type { CertificateMaterialRow, CertificateScope } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import type { TakenMaterial } from '../domain/certificate-materials.js';
import type { MaterialsSheetHeader } from './certificate-materials.ports.js';
import {
  GetCertificateMaterialsFileUseCase,
  GetCertificateMaterialsUseCase,
} from './certificate-materials.use-cases.js';
import type { CertificateTx, CertificateUnitOfWork } from './certificate.ports.js';

const scope: CertificateScope = {
  siteIds: ['s2', 's1'],
  cabinets: [{ siteId: 's1', cabinetName: '1-4', part: 'both' }],
  mainElements: [],
  addClientCuts: [],
};

const taken = (materialId: string, quantity: string): TakenMaterial => ({
  materialId,
  versionNo: 1,
  nameKey: 'k',
  name: 'n',
  unit: 'u',
  kind: 'box',
  quantity,
});
function world(
  status: 'draft' | 'issued' | 'client_approved' | null,
  over: {
    frozen?: TakenMaterial[];
    header?: boolean;
    central?: string | null;
    context?: boolean;
  } = {},
) {
  const frozenMaterials = over.frozen ?? [taken('m1', '1.5'), taken('m2', '0.25')];
  const reads: unknown[][] = [];
  const tx = {
    find: async () =>
      status === null ? null : { id: 'c', projectId: 'p', status, version: 2, scope },
    latestVersion: async (_id: string, version: number) => ({
      version,
      number: 4,
      scope,
      issueDate: '2026-11-29',
    }),
    workOrderContext: async () =>
      over.context === false ? null : { workOrderId: 'w', contractId: 'k' },
    scopeFacts: async () => ({
      targets: {
        siteIds: new Set(),
        cabinetKeysBySite: new Map(),
        generalSitesByFeature: new Map(),
      },
      lines: [
        {
          updateId: 'u1',
          lineNo: 2,
          workOrderItemId: 'i',
          workType: 'civil',
          siteId: 's1',
          drawingId: 'd',
          drawingKind: 'secondary',
          planningDrawingId: null,
          featureId: 'f',
          featureType: 'box',
          featureCode: null,
          cabinetKey: '1-4',
          open: '1',
        },
      ],
      items: [
        {
          workOrderItemId: 'i',
          lineNo: 1,
          code: 'c',
          description: 'd',
          unit: 'u',
          workType: 'civil',
          unitPrice: '1',
          workOrderQuantity: '10',
          invoiced: '0',
          clientCutOpen: '0',
        },
      ],
    }),
    materialsOfLines: async (...args: unknown[]) => {
      reads.push(args);
      return [taken('m1', '3'), taken('m2', '4.5')];
    },
    frozenMaterials: async () => frozenMaterials,
  } as unknown as CertificateTx;
  const uow: CertificateUnitOfWork = { run: (work) => work(tx) };
  const written: { rows: readonly CertificateMaterialRow[]; header: MaterialsSheetHeader }[] = [];
  const json = new GetCertificateMaterialsUseCase(uow);
  const file = new GetCertificateMaterialsFileUseCase(
    uow,
    {
      header: async () =>
        over.header === false
          ? null
          : {
              contractNumber: 'C-1',
              contractTitle: 'Contract',
              workOrderNumber: '13',
              central: over.central ?? null,
              governorate: null,
              sites: ['s1', 's2', 's3'].map((id) => ({ id, name: `Site ${id}` })),
            },
    },
    {
      write: async (rows, header) => {
        written.push({ rows, header });
        return Buffer.from('x');
      },
    },
  );
  const input = (version?: number) => ({ projectId: 'p', certificateId: 'c', version });
  return {
    json: (version?: number) => json.execute(input(version)),
    file: (version?: number) => file.execute(input(version)),
    written,
    reads,
  };
}

const row = (quantity: string) => ({ name: 'n', unit: 'u', kind: 'box', quantity });
const refusal = (reason: string) => ({ code: 'CONFLICT', details: { reason } });

describe('GetCertificateMaterialsUseCase (ADR-065 part 7-C)', () => {
  it('shows a draft live, without a version', async () => {
    const w = world('draft');
    expect(await w.json()).toEqual({ version: null, rows: [row('7.5')] });
    // The materials of the lines it would take now.
    expect(w.reads).toMatchObject([['c', [{ updateId: 'u1', lineNo: 2 }]]]);
    await expect(world('draft', { context: false }).json()).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('shows the frozen rows of a version and nothing live', async () => {
    for (const status of ['issued', 'client_approved'] as const) {
      expect(await world(status).json()).toEqual({
        version: 2,
        rows: [row('1.75')],
      });
    }
    expect(await world('issued').json(1)).toMatchObject({ version: 1 });
    expect(await world('issued', { frozen: [] }).json()).toMatchObject({ rows: [] });
  });

  it('refuses a version it does not have, any version on a draft, an unknown certificate', async () => {
    await expect(world('issued').json(3)).rejects.toMatchObject(refusal('VERSION_NOT_FOUND'));
    await expect(world('draft').json(1)).rejects.toMatchObject(refusal('VERSION_NOT_FOUND'));
    await expect(world(null).json()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('GetCertificateMaterialsFileUseCase', () => {
  it('writes the frozen rows with the header of the version', async () => {
    const w = world('issued', { central: 'Central' });
    expect((await w.file()).fileName).toBe('certificate-4-v2-materials.xlsx');
    expect(w.written).toEqual([
      {
        rows: [row('1.75')],
        header: {
          contractNumber: 'C-1',
          contractTitle: 'Contract',
          workOrderNumber: '13',
          certificateNumber: 4,
          version: 2,
          central: 'Central',
          cabinets: 'أعمال ثانوي : 1-4',
          sites: 'Site s1، Site s2',
          issueDate: '2026-11-29',
        },
      },
    ]);
    const old = world('issued');
    expect((await old.file(1)).fileName).toBe('certificate-4-v1-materials.xlsx');
    expect(old.written[0]?.header.central).toBe('—');
  });

  it('refuses a draft, a version it does not have and a version without materials', async () => {
    await expect(world('draft').file()).rejects.toMatchObject(refusal('NOT_ISSUED'));
    await expect(world('draft').file(1)).rejects.toMatchObject(refusal('NOT_ISSUED'));
    await expect(world('issued').file(3)).rejects.toMatchObject(refusal('VERSION_NOT_FOUND'));
    await expect(world('issued', { frozen: [] }).file()).rejects.toMatchObject(
      refusal('NOTHING_OF_KIND'),
    );
    await expect(world(null).file()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(world('issued', { header: false }).file()).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
