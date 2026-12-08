import type {
  ContractItemAvailability,
  Project,
  WorkOrderAttachment,
  WorkOrderDetail,
  WorkOrderItem,
} from '@ftth/shared';
import type { WorkOrdersApi } from '../api/work-orders-api';

export const PROJECT = '11111111-1111-4111-8111-111111111111';
export const CONTRACT = '33333333-3333-4333-8333-333333333333';
export const WORK_ORDER = '66666666-6666-4666-8666-666666666666';
export const ITEM_A = '44444444-4444-4444-8444-444444444444';
export const ITEM_B = '55555555-5555-4555-8555-555555555555';
export const LINE_A = '77777777-7777-4777-8777-777777777777';
export const ATTACHMENT = '88888888-8888-4888-8888-888888888888';
export const USER = '99999999-9999-4999-8999-999999999999';
const AT = '2026-12-08T00:00:00.000Z';

export const project = (overrides: Partial<Project> = {}): Project =>
  ({
    id: PROJECT,
    name: 'مشروع تجربة',
    client: 'عميل',
    currency: 'EGP',
    crsEpsg: 32636,
    locale: 'ar',
    contractId: CONTRACT,
    ...overrides,
  }) as Project;

export const availability = (
  overrides: Partial<ContractItemAvailability> = {},
): ContractItemAvailability => ({
  contractItemId: ITEM_A,
  lineNo: 1,
  code: 'A-1',
  description: 'بند أ',
  unit: 'm',
  unitPrice: '10',
  workType: 'civil',
  contractQuantity: '100',
  reservedQuantity: '20',
  availableQuantity: '80',
  workOrderItemId: null,
  ...overrides,
});

export const line = (overrides: Partial<WorkOrderItem> = {}): WorkOrderItem => ({
  id: LINE_A,
  workOrderId: WORK_ORDER,
  lineNo: 1,
  code: 'A-1',
  description: 'بند أ',
  unit: 'm',
  quantity: '20',
  unitPrice: '10',
  amount: '200',
  workType: 'civil',
  contractItemId: ITEM_A,
  group: null,
  source: 'manual',
  sourceRow: null,
  createdAt: AT,
  updatedAt: AT,
  ...overrides,
});

export const attachment = (overrides: Partial<WorkOrderAttachment> = {}): WorkOrderAttachment => ({
  id: ATTACHMENT,
  workOrderId: WORK_ORDER,
  kind: 'document',
  fileName: 'برقية.pdf',
  contentType: 'application/pdf',
  sizeBytes: 2048,
  sha256: 'a'.repeat(64),
  uploadedById: USER,
  createdAt: AT,
  ...overrides,
});

export const workOrder = (overrides: Partial<WorkOrderDetail> = {}): WorkOrderDetail => ({
  id: WORK_ORDER,
  projectId: PROJECT,
  number: 'WO-1',
  title: 'أمر تجربة',
  issuedOn: '2026-12-01',
  central: 'سنترال',
  governorate: 'محافظة',
  allowancePercent: null,
  currency: 'EGP',
  source: 'manual',
  itemCount: 1,
  total: '200',
  attachmentCount: 0,
  version: 2,
  createdAt: AT,
  updatedAt: AT,
  notes: null,
  items: [line()],
  attachments: [],
  duplicateCodes: [],
  ...overrides,
});

/** Every call rejects unless the test gives it. */
export function fakeWorkOrdersApi(overrides: Partial<WorkOrdersApi> = {}): WorkOrdersApi {
  const reject = () => jest.fn(async () => Promise.reject(new Error('not stubbed')));
  return {
    listProjects: reject(),
    listContracts: reject(),
    createProject: reject(),
    listWorkOrders: reject(),
    contractItems: reject(),
    getWorkOrder: reject(),
    createWorkOrder: reject(),
    updateWorkOrder: reject(),
    addItem: reject(),
    updateItem: reject(),
    deleteItem: reject(),
    uploadAttachment: reject(),
    deleteAttachment: reject(),
    attachmentFile: reject(),
    getSites: reject(),
    replaceSites: reject(),
    previewSitesTable: reject(),
    previewImport: reject(),
    commitImport: reject(),
    ...overrides,
  };
}
