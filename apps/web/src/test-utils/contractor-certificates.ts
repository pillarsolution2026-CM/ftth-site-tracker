import type {
  ContractorCertificate,
  ContractorCertificateDetailLine,
  ContractorCertificateLine,
  ContractorCertificateOptionsResponse,
  ContractorCertificateSummary,
  ContractorOwnCertificate,
} from '@ftth/shared';

export const CC_ID = 'c2000000-0000-4000-8000-000000000001';
export const CC_CONTRACTOR = 'a2000000-0000-4000-8000-000000000001';
export const CC_CONTRACTOR_2 = 'a2000000-0000-4000-8000-000000000002';
export const CC_SITE = 'd2000000-0000-4000-8000-000000000001';
export const CC_ITEM = 'b2000000-0000-4000-8000-000000000001';
export const CC_ITEM_2 = 'b2000000-0000-4000-8000-000000000002';
export const CC_FEATURE = 'f2000000-0000-4000-8000-000000000001';

export function ccLine(
  overrides: Partial<ContractorCertificateLine> = {},
): ContractorCertificateLine {
  return {
    workOrderItemId: CC_ITEM,
    code: 'A-1',
    description: 'Trench',
    scope: null,
    unit: 'm',
    workType: 'civil',
    quantity: '12.3456',
    unitPrice: '9.5',
    lineTotal: '117.2832',
    ...overrides,
  };
}

export function ccDetail(
  overrides: Partial<ContractorCertificateDetailLine> = {},
): ContractorCertificateDetailLine {
  return {
    ...ccLine(),
    place: 'cabinet',
    siteId: CC_SITE,
    siteName: 'Site one',
    cabinetName: '1-4',
    supervisorName: 'Sara Supervisor',
    ...overrides,
  };
}

const HEADER = {
  contractNumber: 'C-100',
  contractName: 'Fibre',
  contractorName: 'Nile Cables',
  workOrderNumber: 'WO-7',
  central: 'Central A',
  governorate: 'Giza',
  siteNames: ['Site one'],
  cabinetNames: ['1-4'],
  supervisorNames: ['Sara Supervisor'],
};

export function contractorCertificate(
  overrides: Partial<ContractorCertificate> = {},
): ContractorCertificate {
  return {
    id: CC_ID,
    contractId: 'e2000000-0000-4000-8000-000000000001',
    projectId: '0f8fad5b-d9cb-469f-a165-70867728950e',
    contractorId: CC_CONTRACTOR,
    number: null,
    status: 'draft',
    version: 1,
    issueDate: null,
    scope: {
      siteIds: [CC_SITE],
      cabinets: [{ siteId: CC_SITE, cabinetName: '1-4' }],
      mainElementFeatureIds: [],
    },
    currency: 'EGP',
    header: HEADER,
    lines: [ccLine()],
    detail: [ccDetail()],
    sections: [{ workType: 'civil', total: '117.2832' }],
    total: '117.2832',
    checks: { outsideZone: [] },
    history: [{ version: 1, reason: null, byName: 'PM One', at: '2026-11-29T10:00:00.000Z' }],
    createdAt: '2026-11-29T10:00:00.000Z',
    issuedAt: null,
    ...overrides,
  };
}

export function contractorCertificateSummary(
  overrides: Partial<ContractorCertificateSummary> = {},
): ContractorCertificateSummary {
  return {
    id: CC_ID,
    contractorId: CC_CONTRACTOR,
    contractorName: 'Nile Cables',
    number: null,
    status: 'draft',
    version: 1,
    issueDate: null,
    currency: 'EGP',
    total: '117.2832',
    createdAt: '2026-11-29T10:00:00.000Z',
    lineCount: 1,
    ...overrides,
  };
}

export function contractorOptions(
  overrides: Partial<ContractorCertificateOptionsResponse> = {},
): ContractorCertificateOptionsResponse {
  return {
    contractors: [
      { id: CC_CONTRACTOR, name: 'Nile Cables' },
      { id: CC_CONTRACTOR_2, name: 'Delta Works' },
    ],
    sites: [{ id: CC_SITE, name: 'Site one' }],
    cabinets: [
      {
        siteId: CC_SITE,
        cabinetName: '1-4',
        civilOpen: true,
        installationOpen: false,
        planningOpen: true,
      },
      {
        siteId: CC_SITE,
        cabinetName: '1-5',
        civilOpen: false,
        installationOpen: false,
        planningOpen: false,
      },
    ],
    mainElements: [
      {
        siteId: CC_SITE,
        featureId: CC_FEATURE,
        featureType: 'route',
        featureCode: 'R-12',
        civilOpen: true,
        installationOpen: false,
        planningOpen: false,
      },
    ],
    ...overrides,
  };
}

export function ownCertificate(
  overrides: Partial<ContractorOwnCertificate> = {},
): ContractorOwnCertificate {
  return {
    id: CC_ID,
    number: 3,
    version: 2,
    issueDate: '2026-11-20',
    contractNumber: 'C-100',
    workOrderNumber: 'WO-7',
    currency: 'EGP',
    total: '117.2832',
    header: HEADER,
    lines: [ccLine()],
    detail: [ccDetail(), ccDetail({ place: 'planning', cabinetName: null, workType: 'planning' })],
    sections: [{ workType: 'civil', total: '117.2832' }],
    ...overrides,
  };
}
