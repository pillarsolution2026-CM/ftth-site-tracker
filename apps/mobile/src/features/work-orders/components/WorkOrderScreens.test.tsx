import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { translate, type MessageKey } from '@ftth/i18n';
import type { WorkOrderSummary } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { pickDate } from '../../../shared/ui/date-field-testing';
import { LeaveGuardProvider } from '../../../shared/ui/DiscardConfirm';
import { ApiError } from '../../auth/api/api-client';
import { XLSX, previewResponse, previewRow } from '../../excel-import/model/import-fixtures';
import type { WorkOrdersApi } from '../api/work-orders-api';
import {
  ATTACHMENT,
  CONTRACT,
  ITEM_B,
  LINE_A,
  PROJECT,
  WORK_ORDER,
  attachment,
  availability,
  fakeWorkOrdersApi,
  line,
  project,
  workOrder,
} from '../model/work-order-fixtures';
import { ProjectsSection } from './ProjectsSection';
import { WorkOrderScreen } from './WorkOrderScreen';

const tr = (key: MessageKey, params?: Record<string, string | number>) =>
  translate('ar', key, params);

const ITEMS = [
  availability(),
  availability({ contractItemId: ITEM_B, lineNo: 2, code: 'B-2', availableQuantity: '3' }),
];
const SUMMARY = { ...workOrder(), items: undefined } as unknown as WorkOrderSummary;
const SITE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

async function renderScreen(api: WorkOrdersApi, pick = jest.fn(), share = jest.fn()) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <WorkOrderScreen projectId={PROJECT} api={api} pick={pick} share={share} onBack={jest.fn()} />
    </I18nProvider>,
  );
}

/** A project with its work order: the list, the detail, the contract items and no sites. */
function existingApi(overrides: Partial<WorkOrdersApi> = {}): WorkOrdersApi {
  return fakeWorkOrdersApi({
    listWorkOrders: jest.fn(async () => ({ items: [SUMMARY] })),
    getWorkOrder: jest.fn(async () => workOrder()),
    contractItems: jest.fn(async () => ({
      contractId: CONTRACT,
      contractNumber: 'TR-1',
      items: ITEMS,
    })),
    getSites: jest.fn(async () => ({ version: 2, items: [] })),
    ...overrides,
  });
}

jest.setTimeout(30_000);

describe('projects in «الإدارة» (ADR-075)', () => {
  it('lists projects with their contract and creates one with the web fields', async () => {
    const onOpenWorkOrder = jest.fn();
    const createProject = jest.fn(async () => project({ id: ITEM_B, name: 'جديد' }));
    const api = fakeWorkOrdersApi({
      listProjects: jest.fn(async () => ({ items: [project()] })),
      listContracts: jest.fn(async () => ({
        items: [
          {
            id: CONTRACT,
            number: 'TR-1',
            name: 'عقد',
            client: 'عميل',
            currency: 'EGP',
            status: 'approved',
          },
        ],
      })) as unknown as WorkOrdersApi['listContracts'],
      createProject,
    });
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <ProjectsSection api={api} onOpenWorkOrder={onOpenWorkOrder} />
      </I18nProvider>,
    );
    const card = await screen.findByTestId(`admin-project-${PROJECT}`);
    expect(within(card).getByText('TR-1')).toBeTruthy();
    await fireEvent.press(within(card).getByTestId(`admin-project-work-order-${PROJECT}`));
    expect(onOpenWorkOrder).toHaveBeenCalledWith(PROJECT);

    await fireEvent.press(screen.getByTestId('project-new'));
    expect(screen.getByTestId('project-crs').props.value).toBe('32636');
    await fireEvent.press(screen.getByTestId('project-save'));
    expect(screen.getByTestId('project-contract')).toHaveTextContent(
      tr('admin.validation.contract'),
      { exact: false },
    );
    expect(createProject).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('project-name'), ' مشروع جديد ');
    await fireEvent.press(screen.getByTestId('project-contract-box'));
    await fireEvent.press(screen.getByTestId(`project-contract-option-${CONTRACT}`));
    await fireEvent.press(screen.getByTestId('project-save'));
    await waitFor(() =>
      expect(createProject).toHaveBeenCalledWith({
        name: 'مشروع جديد',
        contractId: CONTRACT,
        crsEpsg: 32636,
        locale: 'ar',
      }),
    );
    expect(onOpenWorkOrder).toHaveBeenLastCalledWith(ITEM_B);
  });
});

describe('the work order on the phone (ADR-075)', () => {
  it('says why there is no work order under a draft contract', async () => {
    await renderScreen(
      fakeWorkOrdersApi({
        listWorkOrders: jest.fn(async () => ({ items: [] })),
        contractItems: jest.fn(async () =>
          Promise.reject(
            new ApiError('CONFLICT', 409, undefined, { reason: 'CONTRACT_NOT_APPROVED' }),
          ),
        ),
      }),
    );
    expect(await screen.findByText(tr('workOrders.reasons.CONTRACT_NOT_APPROVED'))).toBeTruthy();
  });

  it('makes it by hand: the header, then contract lines with a quantity each', async () => {
    const createWorkOrder = jest.fn(async () => workOrder());
    const listWorkOrders = jest
      .fn()
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValue({ items: [SUMMARY] });
    const api = existingApi({
      listWorkOrders,
      createWorkOrder: createWorkOrder as unknown as WorkOrdersApi['createWorkOrder'],
    });
    await renderScreen(api);
    await fireEvent.press(await screen.findByTestId('wo-way-byHand'));
    await fireEvent.press(screen.getByTestId('wo-create'));
    expect(screen.getByText(tr('validation.required'))).toBeTruthy();
    expect(createWorkOrder).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('wo-number'), 'WO-9');
    await fireEvent.changeText(screen.getByTestId('wo-central'), 'سنترال');
    await pickDate('wo-issuedOn', '2026-12-08');
    await fireEvent(screen.getByTestId('wo-line-pick-B-2'), 'valueChange', true);
    await fireEvent.changeText(screen.getByTestId('wo-line-qty-B-2'), '٥');
    // Above what is left: a warning only, the server decides.
    expect(screen.getByTestId('wo-line-exceeds-B-2')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('wo-create'));
    await waitFor(() =>
      expect(createWorkOrder).toHaveBeenCalledWith(PROJECT, {
        number: 'WO-9',
        title: null,
        issuedOn: '2026-12-08',
        notes: null,
        central: 'سنترال',
        governorate: null,
        allowancePercent: null,
        lines: [{ contractItemId: ITEM_B, quantity: '5' }],
      }),
    );
    expect(await screen.findByTestId('wo-detail')).toBeTruthy();
  });

  it('makes it from Excel: the header above the BOQ wizard, code and quantity only', async () => {
    const previewImport = jest.fn(async () =>
      previewResponse({
        rows: [previewRow(3)],
        summary: { ...previewResponse().summary, errorRowCount: 0, duplicateCodes: [] },
      }),
    );
    const commitImport = jest.fn(async () => workOrder({ source: 'import' }));
    const listWorkOrders = jest
      .fn()
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValue({ items: [SUMMARY] });
    const pick = jest.fn(async () => ({ file: XLSX }));
    await renderScreen(
      existingApi({
        listWorkOrders,
        previewImport,
        commitImport: commitImport as unknown as WorkOrdersApi['commitImport'],
      }),
      pick,
    );
    await fireEvent.press(await screen.findByTestId('wo-way-excel'));
    await fireEvent.press(screen.getByTestId('import-pick'));
    await waitFor(() => expect(previewImport).toHaveBeenCalledWith(PROJECT, XLSX, {}));
    expect(
      await screen.findByText(tr('import.mapping.workOrderNote'), { exact: false }),
    ).toBeTruthy();
    // Only the code and quantity are required: an unmapped unit is no problem here.
    await fireEvent.press(screen.getByTestId('import-field-unit-box'));
    await fireEvent.press(screen.getByTestId('import-field-unit-option-none'));
    expect(screen.queryByText(tr('import.mapping.required'))).toBeNull();
    await fireEvent.press(screen.getByTestId('import-field-unit-box'));
    await fireEvent.press(screen.getByTestId('import-field-unit-option-2'));
    // No number yet: the header blocks the commit.
    expect(screen.getByTestId('import-blockers')).toHaveTextContent(
      tr('import.blockers.headerInvalid'),
      { exact: false },
    );
    await fireEvent.changeText(screen.getByTestId('wo-number'), 'WO-7');
    await waitFor(() => expect(screen.queryByTestId('import-blockers')).toBeNull());
    await fireEvent.press(screen.getByTestId('import-commit'));
    await waitFor(() => expect(commitImport).toHaveBeenCalled());
    expect(commitImport.mock.calls[0]).toEqual([
      PROJECT,
      XLSX,
      expect.objectContaining({
        fileSha256: 'b'.repeat(64),
        sheetName: 'BOQ',
        headerRow: 1,
        excludedRowNumbers: [],
        workOrder: expect.objectContaining({ number: 'WO-7' }),
      }),
    ]);
    expect(await screen.findByTestId('wo-detail')).toBeTruthy();
  });

  it('edits the header with the version read, and says so when someone changed it', async () => {
    const updateWorkOrder = jest
      .fn()
      .mockResolvedValueOnce(workOrder({ governorate: 'الجيزة', version: 3 }))
      .mockRejectedValueOnce(
        new ApiError('CONFLICT', 409, undefined, { reason: 'VERSION_MISMATCH' }),
      );
    await renderScreen(existingApi({ updateWorkOrder }));
    await fireEvent.press(await screen.findByTestId('wo-header-edit'));
    await fireEvent.changeText(screen.getByTestId('wo-governorate'), 'الجيزة');
    await fireEvent.press(screen.getByTestId('wo-header-save'));
    await waitFor(() =>
      expect(updateWorkOrder).toHaveBeenCalledWith(PROJECT, WORK_ORDER, {
        governorate: 'الجيزة',
        expectedVersion: 2,
      }),
    );
    await fireEvent.press(await screen.findByTestId('wo-header-edit'));
    await fireEvent.changeText(screen.getByTestId('wo-title'), 'آخر');
    await fireEvent.press(screen.getByTestId('wo-header-save'));
    expect(await screen.findByText(tr('workOrders.conflictOnUpdate'))).toBeTruthy();
  });

  it('changes a quantity, adds a contract line and deletes a line', async () => {
    const updateItem = jest.fn(async () => line({ quantity: '25' }));
    const addItem = jest.fn(async () => line({ id: ITEM_B, code: 'B-2' }));
    const deleteItem = jest.fn(async () => null);
    await renderScreen(existingApi({ updateItem, addItem, deleteItem }));
    await fireEvent.press(await screen.findByTestId('wo-item-edit-A-1'));
    await fireEvent.changeText(screen.getByTestId('wo-item-qty-A-1'), '٢٥');
    await fireEvent.press(screen.getByTestId('wo-item-save-A-1'));
    await waitFor(() => expect(updateItem).toHaveBeenCalledWith(PROJECT, WORK_ORDER, LINE_A, '25'));

    await fireEvent.press(await screen.findByTestId('wo-add-line'));
    // A-1 is already a line of the work order: it cannot be picked again.
    expect(screen.getByTestId('wo-line-pick-A-1').props.disabled).toBe(true);
    await fireEvent(screen.getByTestId('wo-line-pick-B-2'), 'valueChange', true);
    await fireEvent.changeText(screen.getByTestId('wo-line-qty-B-2'), '2');
    await fireEvent.press(screen.getByTestId('wo-add-lines-save'));
    await waitFor(() =>
      expect(addItem).toHaveBeenCalledWith(PROJECT, WORK_ORDER, {
        contractItemId: ITEM_B,
        quantity: '2',
      }),
    );

    await fireEvent.press(await screen.findByTestId('wo-item-delete-A-1'));
    await fireEvent.press(screen.getByTestId('wo-item-delete-yes-A-1'));
    await waitFor(() => expect(deleteItem).toHaveBeenCalledWith(PROJECT, WORK_ORDER, LINE_A));
  });

  it('asks «حذف التعديلات / إلغاء» before «إلغاء» or «رجوع» drops what was typed (owner trial 2026-12-21)', async () => {
    const onBack = jest.fn();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <LeaveGuardProvider back={jest.fn()}>
          <WorkOrderScreen
            projectId={PROJECT}
            api={existingApi()}
            pick={jest.fn()}
            share={jest.fn()}
            onBack={onBack}
          />
        </LeaveGuardProvider>
      </I18nProvider>,
    );
    // Opened and closed with nothing typed: no question.
    await fireEvent.press(await screen.findByTestId('wo-item-edit-A-1'));
    await fireEvent.press(screen.getByTestId('wo-item-cancel-A-1'));
    expect(screen.queryByTestId('wo-item-qty-A-1')).toBeNull();

    await fireEvent.press(screen.getByTestId('wo-item-edit-A-1'));
    await fireEvent.changeText(screen.getByTestId('wo-item-qty-A-1'), '٢٥');
    await fireEvent.press(screen.getByTestId('wo-item-cancel-A-1'));
    expect(screen.getByTestId('discard')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('discard-no'));
    expect(screen.getByTestId('wo-item-qty-A-1').props.value).toBe('٢٥');

    // The screen's «رجوع» asks too while the quantity is typed.
    await fireEvent.press(screen.getByText(tr('mobileFinance.back')));
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.getByTestId('leave')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('leave-no'));
    expect(screen.getByTestId('wo-item-qty-A-1').props.value).toBe('٢٥');

    await fireEvent.press(screen.getByTestId('wo-item-cancel-A-1'));
    await fireEvent.press(screen.getByTestId('discard-yes'));
    expect(screen.queryByTestId('wo-item-qty-A-1')).toBeNull();
    await fireEvent.press(screen.getByText(tr('mobileFinance.back')));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('shows the server words when a quantity goes above the contract', async () => {
    const updateItem = jest.fn(async () =>
      Promise.reject(
        new ApiError('CONFLICT', 409, undefined, {
          reason: 'QUANTITY_EXCEEDS_CONTRACT',
          code: 'A-1',
          contractQuantity: '100',
          reservedQuantity: '20',
          requestedQuantity: '500',
          availableQuantity: '80',
        }),
      ),
    );
    await renderScreen(existingApi({ updateItem }));
    await fireEvent.press(await screen.findByTestId('wo-item-edit-A-1'));
    await fireEvent.changeText(screen.getByTestId('wo-item-qty-A-1'), '500');
    await fireEvent.press(screen.getByTestId('wo-item-save-A-1'));
    expect(
      await screen.findByText(
        tr('workOrders.reasons.QUANTITY_EXCEEDS_CONTRACT', {
          code: 'A-1',
          contractQuantity: '100',
          reservedQuantity: '20',
          requestedQuantity: '500',
          availableQuantity: '80',
        }),
      ),
    ).toBeTruthy();
  });

  it('edits the sites both ways: typed names and an Excel table, then saves the list', async () => {
    const previewSitesTable = jest.fn(async () => ({
      sheetName: 'S',
      names: ['موقع 1', 'موقع 2', 'موقع 3'],
      repeated: ['موقع 2'],
      tooLongRows: [],
    }));
    const replaceSites = jest.fn(async () => ({ version: 3, items: [] }));
    const pick = jest.fn(async () => ({ file: XLSX }));
    await renderScreen(
      existingApi({
        getSites: jest.fn(async () => ({
          version: 2,
          items: [
            {
              id: SITE,
              workOrderId: WORK_ORDER,
              name: 'موقع 1',
              position: 1,
              createdAt: '2026-12-08T00:00:00.000Z',
              updatedAt: '2026-12-08T00:00:00.000Z',
            },
          ],
        })),
        previewSitesTable,
        replaceSites,
      }),
      pick,
    );
    await fireEvent.press(await screen.findByTestId('wo-sites-edit'));
    await fireEvent.press(screen.getByTestId('wo-site-add'));
    await fireEvent.changeText(screen.getByTestId('wo-site-name-2'), 'موقع 2');
    await fireEvent.press(screen.getByTestId('wo-sites-table'));
    await waitFor(() => expect(previewSitesTable).toHaveBeenCalledWith(PROJECT, WORK_ORDER, XLSX));
    expect(await screen.findByTestId('wo-sites-table-note')).toHaveTextContent(
      tr('sites.tableAdded', { added: 1, skipped: 3 }),
    );
    await fireEvent.press(screen.getByTestId('wo-sites-save'));
    await waitFor(() =>
      expect(replaceSites).toHaveBeenCalledWith(PROJECT, WORK_ORDER, {
        expectedVersion: 2,
        sites: [{ id: SITE, name: 'موقع 1' }, { name: 'موقع 2' }, { name: 'موقع 3' }],
      }),
    );
  });

  it('keeps the work order PDFs: upload, open and share, delete after a confirmation', async () => {
    const PDF_FILE = {
      name: 'برقية.pdf',
      size: 2048,
      mimeType: 'application/pdf',
      uri: 'file:///b.pdf',
    };
    const getWorkOrder = jest
      .fn()
      .mockResolvedValueOnce(workOrder())
      .mockResolvedValue(workOrder({ attachments: [attachment()] }));
    const uploadAttachment = jest.fn(async () => attachment());
    const attachmentFile = jest.fn(async () => ({
      bytes: new Uint8Array([1, 2]),
      contentType: 'application/pdf',
    }));
    const deleteAttachment = jest.fn(async () => null);
    const pick = jest.fn(async () => ({ file: PDF_FILE }));
    const share = jest.fn(async () => undefined);
    await renderScreen(
      existingApi({ getWorkOrder, uploadAttachment, attachmentFile, deleteAttachment }),
      pick,
      share,
    );
    await fireEvent.press(await screen.findByTestId('attachment-upload'));
    await waitFor(() =>
      expect(uploadAttachment).toHaveBeenCalledWith(PROJECT, WORK_ORDER, PDF_FILE),
    );
    await fireEvent.press(await screen.findByTestId(`attachment-open-${ATTACHMENT}`));
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith('برقية.pdf', new Uint8Array([1, 2]), 'application/pdf'),
    );
    expect(attachmentFile).toHaveBeenCalledWith(PROJECT, WORK_ORDER, ATTACHMENT);
    await fireEvent.press(screen.getByTestId(`attachment-delete-${ATTACHMENT}`));
    await fireEvent.press(screen.getByTestId(`attachment-delete-yes-${ATTACHMENT}`));
    await waitFor(() =>
      expect(deleteAttachment).toHaveBeenCalledWith(PROJECT, WORK_ORDER, ATTACHMENT),
    );
  });
});
