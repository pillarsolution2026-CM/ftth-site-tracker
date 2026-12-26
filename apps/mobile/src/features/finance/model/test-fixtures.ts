import type {
  Certificate,
  CertificateNumbersResponse,
  CertificateOptionsResponse,
  ContractorCertificate,
  ContractorCertificateOptionsResponse,
} from '@ftth/shared';
import type { FinanceApi } from '../api/finance-api';

/** technical: shared test data of the finance screens (ADR-074 part 2). */
export const P1 = '11111111-1111-4111-8111-111111111111';
export const C1 = '22222222-2222-4222-8222-222222222222';
export const S1 = '33333333-3333-4333-8333-333333333333';
export const S2 = '44444444-4444-4444-8444-444444444444';
export const F1 = '55555555-5555-4555-8555-555555555555';
export const I1 = '66666666-6666-4666-8666-666666666666';
export const I2 = '77777777-7777-4777-8777-777777777777';
export const W1 = '88888888-8888-4888-8888-888888888888';
const K1 = '99999999-9999-4999-8999-999999999999';
export const R1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const CC1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

export function certificate(overrides: Partial<Certificate> = {}): Certificate {
  return {
    id: C1,
    contractId: K1,
    projectId: P1,
    number: null,
    status: 'draft',
    version: 3,
    issueDate: null,
    scope: {
      siteIds: [S1],
      cabinets: [],
      mainElements: [{ featureId: F1, part: 'civil' }],
      addClientCuts: [],
    },
    currency: 'EGP',
    lines: [
      {
        workOrderItemId: I1,
        code: '1.1',
        description: 'حفر',
        unit: 'm',
        workType: 'civil',
        quantity: '10',
        addedBackCut: '0',
        unitPrice: '12.5',
        lineTotal: '125',
        clientQuantity: null,
        clientCut: null,
      },
      {
        workOrderItemId: I2,
        code: '1.2',
        description: 'ردم',
        unit: 'm',
        workType: 'civil',
        quantity: '4',
        addedBackCut: '0',
        unitPrice: '10',
        lineTotal: '40',
        clientQuantity: null,
        clientCut: null,
      },
    ],
    totals: {
      sections: [{ workType: 'civil', total: '165' }],
      worksTotal: '165',
      allowancePercent: null,
      allowance: null,
      totalBeforeVat: '165',
      vatPercent: '14',
      vat: '23.1',
      grandTotal: '188.1',
    },
    history: [],
    checks: { planningMissing: [], outsideZone: [], unfinished: [], numbers: [] },
    createdAt: '2026-12-01T10:00:00+02:00',
    issuedAt: null,
    clientApprovedOn: null,
    ...overrides,
  };
}

const N1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const N2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const N3 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
/** Part of a text: `toHaveTextContent` with a string must match the whole of it. */
export const has = (text: string): RegExp =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

export const BOX_A = N1;
export const BOX_B = N2;
export const RING_A = N3;

/** The numbering of cabinet 1-4: two boxes and a رينج (ADR-097). */
export function numbersResponse(version = 3): CertificateNumbersResponse {
  const row = (
    featureId: string,
    kind: 'box' | 'ring',
    planCode: string | null,
    number: number,
  ): CertificateNumbersResponse['rows'][number] => ({
    featureId,
    siteId: S1,
    cabinetName: '1-4',
    kind,
    planCode,
    number,
    code: kind === 'ring' ? `R${String(number)}` : `1-4/${String(number)}`,
    proposed: number,
  });
  return {
    version,
    rows: [row(N1, 'box', '1-4/5', 1), row(N2, 'box', '1-4/6', 2), row(N3, 'ring', null, 1)],
    problems: [],
  };
}

export const OPTIONS: CertificateOptionsResponse = {
  sites: [
    { id: S1, name: 'Site A' },
    { id: S2, name: 'Site B' },
  ],
  cabinets: [
    { siteId: S1, cabinetName: '1-4', civilOpen: true, installationOpen: false },
    { siteId: S2, cabinetName: '2-1', civilOpen: true, installationOpen: true },
  ],
  mainElements: [
    {
      siteId: S1,
      featureId: F1,
      featureType: 'route',
      featureCode: 'R-7',
      civilOpen: true,
      installationOpen: true,
    },
  ],
  clientCuts: [{ workOrderItemId: I2, code: '1.2', description: 'ردم', unit: 'm', open: '2' }],
  vatPercent: '14',
};

export const CONTRACTOR_OPTIONS: ContractorCertificateOptionsResponse = {
  contractors: [{ id: R1, name: 'شركة النور' }],
  sites: [{ id: S1, name: 'Site A' }],
  cabinets: [
    {
      siteId: S1,
      cabinetName: '1-4',
      civilOpen: true,
      installationOpen: false,
      planningOpen: true,
    },
  ],
  mainElements: [
    {
      siteId: S1,
      featureId: F1,
      featureType: 'route',
      featureCode: 'R-7',
      civilOpen: false,
      installationOpen: true,
      planningOpen: false,
    },
  ],
};

export function contractorCertificate(
  overrides: Partial<ContractorCertificate> = {},
): ContractorCertificate {
  return {
    id: CC1,
    contractId: K1,
    projectId: P1,
    contractorId: R1,
    number: null,
    status: 'draft',
    version: 2,
    issueDate: null,
    scope: {
      siteIds: [S1],
      cabinets: [{ siteId: S1, cabinetName: '1-4' }],
      mainElementFeatureIds: [],
    },
    currency: 'EGP',
    header: {
      contractNumber: 'K-1',
      contractName: null,
      contractorName: 'شركة النور',
      workOrderNumber: 'WO-1',
      central: null,
      governorate: null,
      siteNames: ['Site A'],
      cabinetNames: ['1-4'],
      supervisorNames: ['Sami'],
    },
    lines: [
      {
        workOrderItemId: I1,
        code: '1.1',
        description: 'حفر',
        scope: null,
        unit: 'm',
        workType: 'civil',
        quantity: '10',
        unitPrice: '8',
        lineTotal: '80',
      },
    ],
    detail: [],
    sections: [{ workType: 'civil', total: '80' }],
    total: '80',
    checks: { outsideZone: [] },
    history: [],
    createdAt: '2026-12-01T10:00:00+02:00',
    issuedAt: null,
    ...overrides,
  };
}

/** A FinanceApi whose every method is a jest.fn; pass the answers a test needs. */
export function fakeFinanceApi(overrides: Partial<FinanceApi> = {}): jest.Mocked<FinanceApi> {
  const never = () => jest.fn(async () => Promise.reject(new Error('not expected')));
  return {
    listCertificates: never(),
    getCertificate: never(),
    options: never(),
    create: never(),
    deleteDraft: never(),
    issue: never(),
    recordClientApproval: never(),
    updateScope: never(),
    revise: never(),
    documents: jest.fn(async () => ({ version: 1, documents: [] })),
    makePdf: never(),
    certificateFile: never(),
    uploadEdited: never(),
    listContractorCertificates: never(),
    getContractorCertificate: never(),
    contractorOptions: never(),
    createContractorCertificate: never(),
    updateContractorScope: never(),
    reviseContractorCertificate: never(),
    deleteContractorDraft: never(),
    issueContractorCertificate: never(),
    contractorFile: never(),
    listWorkOrders: never(),
    takeoff: never(),
    numbers: jest.fn(async () => ({ version: 3, rows: [], problems: [] })),
    saveNumbers: never(),
    drawings: jest.fn(async () => ({ version: 1, items: [] })),
    retryDrawing: never(),
    drawingFile: never(),
    ...overrides,
  } as unknown as jest.Mocked<FinanceApi>;
}
