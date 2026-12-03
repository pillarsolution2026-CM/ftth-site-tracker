import type {
  Contractor,
  ContractorLine,
  ContractorRegistration,
  ProjectContractorsResponse,
} from '@ftth/shared';
import type { ContractorsApi } from '../api/contractors-api';
import { P1, U1, W1 } from './test-fixtures';

/** technical: shared test data of the contractor screens (ADR-074 part 3-B). */
export const K1 = '99999999-9999-4999-8999-999999999999';
export const R1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const L1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const L2 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
export const I1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PR1 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

export function contractor(overrides: Partial<Contractor> = {}): Contractor {
  return {
    id: K1,
    name: 'Nile Works',
    contactName: 'Hassan',
    contactPhone: '+20 100 000 0000',
    commercialRegister: null,
    taxCard: null,
    workOrderCount: 1,
    version: 2,
    createdAt: '2026-12-01T10:00:00+02:00',
    updatedAt: '2026-12-01T10:00:00+02:00',
    ...overrides,
  };
}

export function line(overrides: Partial<ContractorLine> = {}): ContractorLine {
  return {
    id: L1,
    workOrderItemId: I1,
    lineNo: 1,
    code: '1.1',
    description: 'Trench',
    unit: 'm',
    workType: 'civil',
    scope: null,
    contractPrice: '100',
    quantity: '40',
    prices: [
      {
        id: PR1,
        effectiveFrom: '2026-11-01',
        unitPrice: '80',
        createdById: null,
        createdAt: '2026-11-01T10:00:00+02:00',
      },
    ],
    sourceRow: 2,
    ...overrides,
  };
}

export function registration(
  overrides: Partial<ContractorRegistration> = {},
): ContractorRegistration {
  const { id, name, contactName, contactPhone, commercialRegister, taxCard } = contractor();
  return {
    id: R1,
    projectId: P1,
    workOrderId: W1,
    contractor: { id, name, contactName, contactPhone, commercialRegister, taxCard },
    registeredOn: '2026-11-01',
    lines: [line(), line({ id: L2, code: '1.2', quantity: '10' })],
    files: [],
    createdById: U1,
    createdAt: '2026-11-01T10:00:00+02:00',
    ...overrides,
  };
}

export function projectContractors(
  overrides: Partial<ProjectContractorsResponse> = {},
): ProjectContractorsResponse {
  return {
    projectId: P1,
    workOrderId: W1,
    currency: 'EGP',
    registrations: [registration()],
    availability: [
      {
        workOrderItemId: I1,
        lineNo: 1,
        code: '1.1',
        description: 'Trench',
        unit: 'm',
        workType: 'civil',
        contractPrice: '100',
        workOrderQuantity: '100',
        mode: 'whole',
        scopes: [
          { scope: null, reservedQuantity: '50', availableQuantity: '50', highestPrice: '80' },
        ],
        scopesPriceTotal: '80',
        priceRoom: '20',
        assignable: true,
      },
    ],
    ...overrides,
  };
}

/** Every method rejects unless overridden. */
export function fakeContractorsApi(overrides: Partial<ContractorsApi> = {}): ContractorsApi {
  const reject = () => jest.fn(async () => Promise.reject(new Error('not stubbed')));
  return {
    listContractors: reject(),
    createContractor: reject(),
    updateContractor: reject(),
    projectContractors: reject(),
    removeRegistration: reject(),
    updateLineQuantity: reject(),
    removeLine: reject(),
    addPrice: reject(),
    listAccounts: reject(),
    createAccount: reject(),
    setAccountActive: reject(),
    ...overrides,
  };
}
