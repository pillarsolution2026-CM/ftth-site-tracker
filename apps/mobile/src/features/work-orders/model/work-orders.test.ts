import type { ContractItemAvailability, Project, WorkOrderDetail } from '@ftth/shared';
import { ApiError } from '../../auth/api/api-client';
import { initialProjectForm, validateProjectForm } from './projects';
import { addRow, mergeTableNames, rowsFromSites, sitesPayload, validateRows } from './sites';
import {
  EMPTY_HEADER_FORM,
  checkLine,
  checkSelection,
  filterItems,
  headerChanges,
  headerPayload,
  headerToForm,
  linePayload,
  mayManageWorkOrder,
  readGate,
  setLineQuantity,
  toggleLine,
  validateHeader,
  workOrderProblemOf,
} from './work-orders';

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const C1 = '33333333-3333-4333-8333-333333333333';
const I1 = '44444444-4444-4444-8444-444444444444';
const I2 = '55555555-5555-4555-8555-555555555555';

const membership = (role: 'admin' | 'pm' | 'qc' | 'supervisor', projectId = P1) => ({
  projectId,
  projectName: 'P',
  role,
  zoneIds: [],
  siteIds: [],
});

const available = (
  contractItemId: string,
  code: string,
  availableQuantity: string,
): ContractItemAvailability => ({
  contractItemId,
  lineNo: 1,
  code,
  description: `وصف ${code}`,
  unit: 'm',
  unitPrice: '10',
  workType: 'civil',
  contractQuantity: '100',
  reservedQuantity: '0',
  availableQuantity,
  workOrderItemId: null,
});

describe('work order on the phone (ADR-075)', () => {
  it('opens to the platform admin and the project admin / PM, as the web', () => {
    expect(mayManageWorkOrder({ isAdmin: true, memberships: [] }, P1)).toBe(true);
    expect(mayManageWorkOrder({ isAdmin: false, memberships: [membership('pm')] }, P1)).toBe(true);
    expect(mayManageWorkOrder({ isAdmin: false, memberships: [membership('admin')] }, P1)).toBe(
      true,
    );
    expect(mayManageWorkOrder({ isAdmin: false, memberships: [membership('qc')] }, P1)).toBe(false);
    expect(
      mayManageWorkOrder({ isAdmin: false, memberships: [membership('supervisor')] }, P1),
    ).toBe(false);
    expect(mayManageWorkOrder({ isAdmin: false, memberships: [membership('pm', P2)] }, P1)).toBe(
      false,
    );
  });

  it('reads an allowance typed as «.5» and sends «0.5»', () => {
    const values = { ...EMPTY_HEADER_FORM, number: 'WO-1', allowancePercent: '.5' };
    expect(validateHeader(values)).toEqual({});
    expect(headerPayload(values).allowancePercent).toBe('0.5');
  });

  it('checks the header like the web and reads Arabic digits', () => {
    expect(validateHeader(EMPTY_HEADER_FORM)).toEqual({ number: 'validation.required' });
    expect(
      validateHeader({ ...EMPTY_HEADER_FORM, number: 'WO-1', allowancePercent: '150' }),
    ).toEqual({ allowancePercent: 'workOrders.allowancePercentInvalid' });
    expect(validateHeader({ ...EMPTY_HEADER_FORM, number: 'WO-1', issuedOn: '12/2026' })).toEqual({
      issuedOn: 'validation.date',
    });
    expect(
      headerPayload({
        ...EMPTY_HEADER_FORM,
        number: ' WO-1 ',
        allowancePercent: '١٢٫٥',
        issuedOn: '٢٠٢٦-١٢-٠٨',
        central: '  ',
      }),
    ).toEqual({
      number: 'WO-1',
      title: null,
      issuedOn: '2026-12-08',
      notes: null,
      central: null,
      governorate: null,
      allowancePercent: '12.5',
    });
  });

  it('sends only the changed header fields with the version read', () => {
    const current = {
      number: 'WO-1',
      title: 'T',
      issuedOn: null,
      notes: null,
      central: 'C',
      governorate: null,
      allowancePercent: null,
      version: 3,
    } as unknown as WorkOrderDetail;
    expect(headerChanges(current, headerToForm(current))).toBeNull();
    expect(headerChanges(current, { ...headerToForm(current), governorate: 'G' })).toEqual({
      governorate: 'G',
      expectedVersion: 3,
    });
  });

  it('picks contract lines: search, a quantity each, a warning above what is left', () => {
    const items = [available(I1, 'A-1', '5'), available(I2, 'B-2', '0')];
    expect(filterItems(items, 'b-2').map((item) => item.code)).toEqual(['B-2']);
    expect(filterItems(items, 'وصف A').map((item) => item.code)).toEqual(['A-1']);
    let selection = toggleLine([], I1);
    selection = toggleLine(selection, I2);
    selection = setLineQuantity(selection, I1, '٤٫٥');
    const checks = checkSelection(items, selection);
    expect(checks[0]).toEqual({ contractItemId: I1, quantity: '4.5', issues: [] });
    expect(checks[1]?.issues).toEqual(['invalidQuantity']);
    expect(linePayload(checks)).toBeNull();
    selection = setLineQuantity(selection, I2, '2');
    const next = checkSelection(items, selection);
    expect(next[1]?.issues).toEqual(['exceeds']);
    // A warning only: the server decides (409 QUANTITY_EXCEEDS_CONTRACT).
    expect(linePayload(next)).toEqual([
      { contractItemId: I1, quantity: '4.5' },
      { contractItemId: I2, quantity: '2' },
    ]);
    expect(toggleLine(selection, I1).map((line) => line.contractItemId)).toEqual([I2]);
  });

  it('knows whether the project can get its work order', async () => {
    const summary = { id: I1, number: 'WO-1' } as never;
    const items = [available(I1, 'A-1', '5')];
    expect(
      await readGate({
        listWorkOrders: () => Promise.resolve({ items: [summary] }),
        contractItems: () => Promise.reject(new Error('not called')),
      }),
    ).toEqual({ status: 'exists', workOrder: summary });
    expect(
      await readGate({
        listWorkOrders: () => Promise.resolve({ items: [] }),
        contractItems: () => Promise.resolve({ items, contractNumber: 'TR-1' }),
      }),
    ).toEqual({ status: 'ready', items, contractNumber: 'TR-1' });
    expect(
      await readGate({
        listWorkOrders: () => Promise.resolve({ items: [] }),
        contractItems: () =>
          Promise.reject(
            new ApiError('CONFLICT', 409, undefined, { reason: 'CONTRACT_NOT_APPROVED' }),
          ),
      }),
    ).toEqual({ status: 'blocked', reason: 'CONTRACT_NOT_APPROVED' });
    await expect(
      readGate({
        listWorkOrders: () => Promise.resolve({ items: [] }),
        contractItems: () => Promise.reject(new ApiError('NETWORK', 0)),
      }),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it('puts a refused call in the web words', () => {
    expect(
      workOrderProblemOf(
        new ApiError('CONFLICT', 409, undefined, {
          reason: 'QUANTITY_EXCEEDS_CONTRACT',
          code: 'A-1',
          availableQuantity: '5',
          requestedQuantity: 7,
        }),
      ),
    ).toEqual({
      key: 'workOrders.reasons.QUANTITY_EXCEEDS_CONTRACT',
      params: { code: 'A-1', availableQuantity: '5', requestedQuantity: '7' },
    });
    expect(workOrderProblemOf(new ApiError('CONFLICT', 409))).toEqual({
      key: 'workOrders.numberTaken',
    });
    expect(
      workOrderProblemOf(new ApiError('CONFLICT', 409, undefined, { reason: 'VERSION_MISMATCH' })),
    ).toEqual({ key: 'workOrders.conflictOnUpdate' });
    expect(workOrderProblemOf(new ApiError('NETWORK', 0))).toEqual({ key: 'errors.NETWORK' });
    expect(workOrderProblemOf(new Error('x'))).toEqual({ key: 'errors.INTERNAL' });
  });
});

describe('work-order sites (ADR-049, both ways)', () => {
  it('adds a table after the typed names, skipping repeats, and checks every row', () => {
    const saved = rowsFromSites([{ id: I1, name: 'موقع 1' }]);
    const typed = addRow(addRow(saved, 'موقع 2'), '');
    const merged = mergeTableNames(typed, ['موقع 2', 'موقع 3', '  ']);
    expect(merged.rows.map((row) => row.name)).toEqual(['موقع 1', 'موقع 2', 'موقع 3']);
    expect(merged.skipped).toBe(1);
    const withRepeat = addRow(merged.rows, ' موقع 3 ');
    const errors = validateRows(withRepeat);
    expect(Object.values(errors)).toEqual(['sites.repeated']);
    expect(sitesPayload(merged.rows, 4)).toEqual({
      expectedVersion: 4,
      sites: [{ id: I1, name: 'موقع 1' }, { name: 'موقع 2' }, { name: 'موقع 3' }],
    });
  });
});

describe('new project (the web form)', () => {
  it('suggests the EPSG and language most used, and checks the fields', () => {
    const projects = [
      { crsEpsg: 32635, locale: 'ar' },
      { crsEpsg: 32635, locale: 'en' },
      { crsEpsg: 32636, locale: 'ar' },
    ] as Project[];
    expect(initialProjectForm(projects)).toEqual({
      name: '',
      contractId: '',
      crsEpsg: '32635',
      locale: 'ar',
    });
    expect(initialProjectForm([])).toMatchObject({ crsEpsg: '32636', locale: 'ar' });
    expect(validateProjectForm({ name: ' ', contractId: '', crsEpsg: 'x', locale: 'ar' })).toEqual({
      ok: false,
      errors: {
        name: 'validation.required',
        contractId: 'admin.validation.contract',
        crsEpsg: 'admin.validation.crs',
      },
    });
    expect(
      validateProjectForm({ name: 'مشروع', contractId: C1, crsEpsg: '٣٢٦٣٥', locale: 'ar' }),
    ).toEqual({
      ok: true,
      payload: { name: 'مشروع', contractId: C1, crsEpsg: 32635, locale: 'ar' },
    });
  });
});

describe('a quantity typed with a leading dot', () => {
  it('is a valid line quantity', () => {
    expect(checkLine(undefined, '.35')).toEqual([]);
    expect(checkLine(undefined, '٫٣٥')).toEqual([]);
    expect(checkLine(undefined, '.')).toEqual(['invalidQuantity']);
  });
});
