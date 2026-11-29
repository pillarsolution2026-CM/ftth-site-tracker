import type {
  Certificate,
  CertificateLine,
  CertificateOptionsResponse,
  CertificateSummary,
} from '@ftth/shared';

export const CERT_ID = 'c1000000-0000-4000-8000-000000000001';
export const CERT_SITE = 'd1000000-0000-4000-8000-000000000001';
export const CERT_SITE_2 = 'd1000000-0000-4000-8000-000000000002';
export const CERT_ITEM = 'b1000000-0000-4000-8000-000000000001';
export const CERT_ITEM_2 = 'b1000000-0000-4000-8000-000000000002';
export const CERT_FEATURE = 'f1000000-0000-4000-8000-000000000001';

export function certificateLine(overrides: Partial<CertificateLine> = {}): CertificateLine {
  return {
    workOrderItemId: CERT_ITEM,
    code: 'A-1',
    description: 'Trench',
    unit: 'm',
    workType: 'civil',
    quantity: '12.3456',
    addedBackCut: '0',
    unitPrice: '10.5',
    lineTotal: '129.6288',
    clientQuantity: null,
    clientCut: null,
    ...overrides,
  };
}

export function certificate(overrides: Partial<Certificate> = {}): Certificate {
  return {
    id: CERT_ID,
    contractId: 'e1000000-0000-4000-8000-000000000001',
    projectId: '0f8fad5b-d9cb-469f-a165-70867728950e',
    number: null,
    status: 'draft',
    version: 1,
    issueDate: null,
    scope: {
      siteIds: [CERT_SITE],
      cabinets: [{ siteId: CERT_SITE, cabinetName: '1-4', part: 'civil' }],
      mainElements: [],
      addClientCuts: [],
    },
    currency: 'EGP',
    lines: [certificateLine()],
    totals: {
      sections: [{ workType: 'civil', total: '129.6288' }],
      worksTotal: '129.6288',
      allowancePercent: null,
      allowance: null,
      totalBeforeVat: '129.6288',
      vatPercent: '14',
      vat: '18.148032',
      grandTotal: '147.776832',
    },
    history: [{ version: 1, reason: null, byName: 'PM One', at: '2026-11-29T10:00:00.000Z' }],
    checks: { planningMissing: [], outsideZone: [] },
    createdAt: '2026-11-29T10:00:00.000Z',
    issuedAt: null,
    clientApprovedOn: null,
    ...overrides,
  };
}

export function certificateSummary(
  overrides: Partial<CertificateSummary> = {},
): CertificateSummary {
  return {
    id: CERT_ID,
    number: null,
    status: 'draft',
    version: 1,
    issueDate: null,
    currency: 'EGP',
    createdAt: '2026-11-29T10:00:00.000Z',
    clientApprovedOn: null,
    grandTotal: '147.776832',
    lineCount: 1,
    ...overrides,
  };
}

export function certificateOptions(
  overrides: Partial<CertificateOptionsResponse> = {},
): CertificateOptionsResponse {
  return {
    sites: [
      { id: CERT_SITE, name: 'Site one' },
      { id: CERT_SITE_2, name: 'Site two' },
    ],
    cabinets: [
      { siteId: CERT_SITE, cabinetName: '1-4', civilOpen: true, installationOpen: false },
      { siteId: CERT_SITE, cabinetName: '1-5', civilOpen: true, installationOpen: true },
    ],
    mainElements: [
      {
        siteId: CERT_SITE,
        featureId: CERT_FEATURE,
        featureType: 'route',
        featureCode: 'R-9',
        civilOpen: true,
        installationOpen: true,
      },
    ],
    clientCuts: [
      { workOrderItemId: CERT_ITEM, code: 'A-1', description: 'Trench', unit: 'm', open: '3.5' },
    ],
    vatPercent: '14',
    ...overrides,
  };
}
