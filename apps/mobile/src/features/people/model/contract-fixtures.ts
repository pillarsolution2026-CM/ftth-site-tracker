import type { ContractDetail, ContractItem } from '@ftth/shared';
import type { ContractFilesApi } from '../api/contract-files-api';
import type { ContractsApi } from '../api/contracts-api';

/** technical: shared test data of the contract screens (ADR-074 part 4). */
export const K1 = '12121212-1212-4212-8212-121212121212';
export const H1 = '13131313-1313-4313-8313-131313131313';
export const T1 = '14141414-1414-4414-8414-141414141414';
export const T2 = '15151515-1515-4515-8515-151515151515';

export function contractItem(overrides: Partial<ContractItem> = {}): ContractItem {
  return {
    id: T1,
    contractId: K1,
    lineNo: 2,
    kind: 'item',
    code: '1-1',
    description: 'Trench',
    parentCode: '1',
    unit: 'm',
    quantity: '100',
    unitPrice: '12.5',
    amount: '1250',
    workType: 'civil',
    source: 'manual',
    sourceRow: null,
    group: {
      group: { main: 'Civil', sub: 'Trench' },
      source: 'rule',
      ruleId: 'r1',
      ruleGroup: { main: 'Civil', sub: 'Trench' },
    },
    ...overrides,
  };
}

export const HEADING: ContractItem = contractItem({
  id: H1,
  lineNo: 1,
  kind: 'heading',
  code: '1',
  description: 'Civil works',
  parentCode: null,
  unit: null,
  quantity: null,
  unitPrice: null,
  amount: null,
  workType: null,
  group: null,
});

export function contractDetail(overrides: Partial<ContractDetail> = {}): ContractDetail {
  return {
    id: K1,
    number: 'C-7',
    name: 'Giza FTTH',
    client: 'TE',
    currency: 'EGP',
    startsOn: '2026-01-01',
    durationDays: 365,
    vatPercent: '14',
    status: 'draft',
    approvedAt: null,
    itemCount: 1,
    total: '1250',
    projectCount: 0,
    version: 5,
    createdAt: '2026-01-01T10:00:00+02:00',
    updatedAt: '2026-01-01T10:00:00+02:00',
    notes: null,
    approvedById: null,
    items: [HEADING, contractItem()],
    attachments: [],
    ungroupedItemCount: 0,
    duplicateCodes: [],
    ...overrides,
  };
}

/** Every method rejects unless overridden. */
export function fakeContractsApi(overrides: Partial<ContractsApi> = {}): ContractsApi {
  const reject = () => jest.fn(async () => Promise.reject(new Error('not stubbed')));
  return {
    listContracts: reject(),
    getContract: reject(),
    createContract: reject(),
    updateContract: reject(),
    addItem: reject(),
    updateItem: reject(),
    removeItem: reject(),
    setItemGroup: reject(),
    approve: reject(),
    ...overrides,
  };
}

/** No templates yet; uploads, downloads and deletes reject unless the test gives them. */
export function fakeContractFilesApi(overrides: Partial<ContractFilesApi> = {}): ContractFilesApi {
  const reject = () => jest.fn(async () => Promise.reject(new Error('not stubbed')));
  return {
    invoiceTemplate: jest.fn(async () => ({ template: null })),
    uploadInvoiceTemplate: reject(),
    documentTemplates: jest.fn(async () => ({
      templates: { warranty: null, sectorLetter: null, handover: null },
    })),
    uploadDocumentTemplate: reject(),
    uploadAttachment: reject(),
    deleteAttachment: reject(),
    attachmentFile: reject(),
    ...overrides,
  };
}
