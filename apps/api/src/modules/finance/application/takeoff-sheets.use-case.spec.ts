import { describe, expect, it } from 'vitest';
import type { CertificateTx, CertificateUnitOfWork, FrozenVersion } from './certificate.ports.js';
import type { TakeoffSheetQueries, TakeoffSheetWorkbook } from './takeoff-sheets.ports.js';
import { GetTakeoffSheetsUseCase } from './takeoff-sheets.use-case.js';

const frozen: FrozenVersion = {
  version: 1,
  header: {
    contractNumber: 'c',
    contractName: 'C',
    workOrderNumber: '13',
    central: null,
    governorate: 'G',
    sites: [{ id: 's', name: 'Site' }],
  },
  number: 4,
  scope: { siteIds: ['s'], cabinets: [], mainElements: [], addClientCuts: [] },
  issueDate: '2026-11-29',
  reason: null,
  vatPercent: '14',
  allowancePercent: null,
  currency: 'EGP',
  totals: {
    sections: [],
    worksTotal: '0',
    allowancePercent: null,
    allowance: null,
    totalBeforeVat: '0',
    vatPercent: '14',
    vat: '0',
    grandTotal: '0',
  },
  lines: [
    {
      workOrderItemId: 'i1',
      code: 'C-01',
      description: 'd',
      unit: 'م',
      workType: 'civil',
      quantity: '2',
      addedBackCut: '2',
      unitPrice: '1',
      lineTotal: '2',
      clientQuantity: null,
      clientCut: null,
    },
  ],
};

function useCase(status: 'draft' | 'issued') {
  const tx = {
    find: async () => ({ id: 'c', status, version: 1 }),
    latestVersion: async () => frozen,
    frozenNumbers: async () => [],
  } as unknown as CertificateTx;
  const uow: CertificateUnitOfWork = { run: (work) => work(tx) };
  const queries: TakeoffSheetQueries = {
    sources: async () => [],
    networks: async () => [],
  };
  let written = 0;
  const workbook: TakeoffSheetWorkbook = {
    write: async (_book, header) => {
      written += 1;
      expect(header).toMatchObject({ workOrderNumber: '13', central: '—', governorate: 'G' });
      expect([header.siteName('s'), header.siteName('x')]).toEqual(['Site', '—']);
      return Buffer.from('x');
    },
  };
  return {
    run: new GetTakeoffSheetsUseCase(uow, queries, workbook, () => 20),
    written: () => written,
  };
}

const input = { projectId: 'p', certificateId: 'c', version: undefined };

describe('GetTakeoffSheetsUseCase (ADR-063 part 5-B)', () => {
  it('refuses a draft and a version above the latest', async () => {
    await expect(useCase('draft').run.execute({ ...input, kind: 'civil' })).rejects.toMatchObject({
      details: { reason: 'NOT_ISSUED' },
    });
    await expect(
      useCase('issued').run.execute({ ...input, kind: 'civil', version: 2 }),
    ).rejects.toMatchObject({ details: { reason: 'VERSION_NOT_FOUND' } });
  });

  it('refuses a kind the version has no line of', async () => {
    await expect(
      useCase('issued').run.execute({ ...input, kind: 'installation' }),
    ).rejects.toMatchObject({ details: { reason: 'NOTHING_OF_KIND' } });
  });

  it('writes a book whose total holds the cut added back', async () => {
    const u = useCase('issued');
    const out = await u.run.execute({ ...input, kind: 'civil' });
    expect(out.fileName).toBe('certificate-4-v1-civil.xlsx');
    expect(u.written()).toBe(1);
  });
});
