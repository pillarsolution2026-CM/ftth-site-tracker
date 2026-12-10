import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { ltr, translate } from '@ftth/i18n';
import type { MessageKey } from '@ftth/i18n';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { ContractsApi } from '../api/contracts-api';
import {
  K1,
  T1,
  contractDetail,
  contractItem,
  fakeContractFilesApi,
  fakeContractsApi,
} from '../model/contract-fixtures';
import { fakeContractorsApi } from '../model/contractor-fixtures';
import { unitText } from '../../../shared/model/unit-text';
import { fakePeopleApi } from '../model/test-fixtures';
import { AdminScreen } from './AdminScreen';
import { ContractScreen } from './ContractScreen';

const tr = (key: MessageKey) => translate('ar', key);
import type { pickFile } from '../../../shared/device/pick-file';
import type { ImportApi } from '../../excel-import/api/import-api';
import { XLSX, fakeImportApi, previewResponse } from '../../excel-import/model/import-fixtures';
import { fakeWorkOrdersApi } from '../../work-orders/model/work-order-fixtures';

const conflict = (reason: string, details: Record<string, unknown> = {}) =>
  new ApiError('CONFLICT', 409, reason, { reason, ...details });

async function renderContract(
  api: ContractsApi,
  importApi: ImportApi = fakeImportApi(),
  pick?: typeof pickFile,
) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <ContractScreen
        contractId={K1}
        api={api}
        filesApi={fakeContractFilesApi()}
        importApi={importApi}
        pick={pick}
        onBack={jest.fn()}
      />
    </I18nProvider>,
  );
  await screen.findByTestId('contract-summary');
}

jest.setTimeout(30_000);

describe('contracts on the phone (ADR-074 part 4)', () => {
  it('creates a contract and opens it', async () => {
    const onOpen = jest.fn();
    const createContract = jest.fn(async () => contractDetail());
    const contractsApi = fakeContractsApi({
      listContracts: jest.fn(async () => ({ items: [] })),
      createContract,
    });
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <AdminScreen
          api={fakePeopleApi({ listUsers: jest.fn(async () => ({ items: [] })) })}
          contractorsApi={fakeContractorsApi()}
          contractsApi={contractsApi}
          workOrdersApi={fakeWorkOrdersApi()}
          onOpenWorkOrder={jest.fn()}
          onBack={jest.fn()}
          onOpenContract={onOpen}
        />
      </I18nProvider>,
    );
    await fireEvent.press(await screen.findByTestId('admin-tab-contracts'));
    await fireEvent.press(await screen.findByTestId('contract-new'));
    await fireEvent.changeText(screen.getByTestId('contract-number'), 'C-7');
    await fireEvent.changeText(screen.getByTestId('contract-name'), 'Giza');
    await fireEvent.changeText(screen.getByTestId('contract-client'), 'TE');
    await fireEvent.changeText(screen.getByTestId('contract-currency'), 'egp');
    await fireEvent.press(screen.getByTestId('contract-save'));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith(K1));
    expect(createContract).toHaveBeenCalledWith(
      expect.objectContaining({ number: 'C-7', currency: 'EGP' }),
    );
  });

  it('reloads the contracts list on return, so a contract approved inside shows approved', async () => {
    const listContracts = jest
      .fn()
      .mockResolvedValueOnce({ items: [contractDetail({ status: 'draft' })] })
      .mockResolvedValue({ items: [contractDetail({ status: 'approved' })] });
    const peopleApi = fakePeopleApi({ listUsers: jest.fn(async () => ({ items: [] })) });
    const contractorsApi = fakeContractorsApi();
    const contractsApi = fakeContractsApi({ listContracts });
    const storage = new InMemoryLocaleStorage();
    const admin = (refreshKey: number) => (
      <I18nProvider storage={storage}>
        <AdminScreen
          api={peopleApi}
          contractorsApi={contractorsApi}
          contractsApi={contractsApi}
          workOrdersApi={fakeWorkOrdersApi()}
          onOpenWorkOrder={jest.fn()}
          onBack={jest.fn()}
          onOpenContract={jest.fn()}
          refreshKey={refreshKey}
        />
      </I18nProvider>
    );
    const { rerender } = await render(admin(0));
    await fireEvent.press(await screen.findByTestId('admin-tab-contracts'));
    const card = await screen.findByTestId(`contract-${K1}`);
    expect(within(card).getByText(tr('admin.contracts.statuses.draft'))).toBeTruthy();

    await rerender(admin(1));
    await waitFor(() =>
      expect(
        within(screen.getByTestId(`contract-${K1}`)).getByText(
          tr('admin.contracts.statuses.approved'),
        ),
      ).toBeTruthy(),
    );
    expect(listContracts).toHaveBeenCalledTimes(2);
  });

  it('edits the VAT with the version read; a stale version offers a reload', async () => {
    const getContract = jest.fn(async () => contractDetail({ vatPercent: null }));
    const updateContract = jest.fn(async () => {
      throw conflict('STALE_VERSION');
    });
    await renderContract(fakeContractsApi({ getContract, updateContract }));
    await fireEvent.press(screen.getByTestId('contract-edit'));
    await fireEvent.changeText(screen.getByTestId('contract-vatPercent'), '14');
    await fireEvent.press(screen.getByTestId('contract-save'));
    await waitFor(() =>
      expect(updateContract).toHaveBeenCalledWith(
        K1,
        expect.objectContaining({ vatPercent: '14' }),
        5,
      ),
    );
    await fireEvent.press(await screen.findByTestId('contract-reload'));
    await waitFor(() => expect(getContract).toHaveBeenCalledTimes(2));
  });

  it('adds a line with a repeated code only after «keep separate»', async () => {
    const addItem = jest.fn(async () => contractDetail());
    await renderContract(
      fakeContractsApi({ getContract: jest.fn(async () => contractDetail()), addItem }),
    );
    await fireEvent.press(screen.getByTestId('boq-add-item'));
    await fireEvent.changeText(screen.getByTestId('boq-code'), '1-1');
    await fireEvent.changeText(screen.getByTestId('boq-description'), 'Duct');
    await fireEvent.changeText(screen.getByTestId('boq-unit'), 'm');
    await fireEvent.changeText(screen.getByTestId('boq-quantity'), '5');
    await fireEvent.changeText(screen.getByTestId('boq-unitPrice'), '2');
    await fireEvent.press(screen.getByTestId('boq-workType-installation'));
    await fireEvent.press(screen.getByTestId('boq-save'));
    expect(addItem).not.toHaveBeenCalled();
    expect(screen.getByTestId('boq-duplicate')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('boq-keep-separate'));
    await waitFor(() =>
      expect(addItem).toHaveBeenCalledWith(
        K1,
        {
          kind: 'item',
          code: '1-1',
          description: 'Duct',
          unit: 'm',
          quantity: '5',
          unitPrice: '2',
          workType: 'installation',
        },
        true,
        5,
      ),
    );
  });

  it('deletes a line after the confirm and sets a group', async () => {
    const removeItem = jest.fn(async () => contractDetail());
    const setItemGroup = jest.fn(async () => contractDetail());
    await renderContract(
      fakeContractsApi({
        getContract: jest.fn(async () => contractDetail()),
        removeItem,
        setItemGroup,
      }),
    );
    await fireEvent.press(screen.getByTestId(`boq-delete-${T1}`));
    expect(removeItem).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId(`boq-delete-yes-${T1}`));
    await waitFor(() => expect(removeItem).toHaveBeenCalledWith(K1, T1, 5));

    await fireEvent.press(await screen.findByTestId(`boq-group-${T1}`));
    await fireEvent.changeText(screen.getByTestId('group-main'), 'Ducts');
    await fireEvent.changeText(screen.getByTestId('group-sub'), '');
    await fireEvent.press(screen.getByTestId('group-save'));
    await waitFor(() =>
      expect(setItemGroup).toHaveBeenCalledWith(K1, T1, { main: 'Ducts', sub: null }, 5),
    );
  });

  it('shows the unit of a BOQ line on its own line, never right after a number', async () => {
    // Owner trial 2026-12-07: a Latin unit after the quantity read «1 to 150» on the iPhone.
    const unit = 'BULDING\n\n(1 to 8 unit/flat per building)';
    await renderContract(
      fakeContractsApi({
        getContract: jest.fn(async () =>
          contractDetail({ items: [contractItem({ unit, quantity: '150' })] }),
        ),
      }),
    );
    const facts = within(await screen.findByTestId(`boq-line-facts-${T1}`));
    expect(
      facts.getByText(`${tr('items.unit')}: \u2068BULDING (1 to 8 unit/flat per building)\u2069`),
    ).toBeTruthy();
    expect(facts.getByText(`${tr('admin.contracts.boq.quantity')}: ${ltr('150')}`)).toBeTruthy();
    expect(facts.getByText(new RegExp(`^${tr('items.unitPrice')}: `))).toBeTruthy();
  });

  it('approval lists the ungrouped codes the server refuses', async () => {
    const approve = jest.fn(async () => {
      throw conflict('CONTRACT_ITEMS_UNGROUPED', { codes: ['1-1', '1-2'] });
    });
    await renderContract(
      fakeContractsApi({ getContract: jest.fn(async () => contractDetail()), approve }),
    );
    await fireEvent.press(screen.getByTestId('contract-approve'));
    expect(approve).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('contract-approve-yes'));
    await waitFor(() => expect(approve).toHaveBeenCalledWith(K1, 5));
    expect(await screen.findByText('1-1, 1-2')).toBeTruthy();
  });

  it('has three inner pages side by side: BOQ, templates, attachments (owner trial)', async () => {
    await renderContract(fakeContractsApi({ getContract: jest.fn(async () => contractDetail()) }));
    expect(screen.getByText('المقايسة وبنود العقد')).toBeTruthy();
    expect(screen.getByText('القوالب')).toBeTruthy();
    expect(screen.getByText('المرفقات')).toBeTruthy();
    // The BOQ page opens first; the other pages are not below it any more.
    expect(screen.getByTestId('contract-tab-boq')).toBeSelected();
    expect(screen.getByTestId('boq-search')).toBeTruthy();
    expect(screen.queryByTestId('invoice-template')).toBeNull();
    expect(screen.queryByTestId('contract-attachments')).toBeNull();

    await fireEvent.press(screen.getByTestId('contract-tab-templates'));
    expect(await screen.findByTestId('invoice-template')).toBeTruthy();
    expect(screen.getByTestId('document-templates')).toBeTruthy();
    expect(screen.queryByTestId('boq-search')).toBeNull();
    expect(screen.queryByTestId('contract-attachments')).toBeNull();
    // Still the same page: the contract's header stays on top.
    expect(screen.getByTestId('contract-summary')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('contract-tab-attachments'));
    expect(screen.getByTestId('contract-attachments')).toBeTruthy();
    expect(screen.queryByTestId('invoice-template')).toBeNull();

    await fireEvent.press(screen.getByTestId('contract-tab-boq'));
    expect(screen.getByTestId('boq-search')).toBeTruthy();
  });

  it('an approved contract has a locked BOQ but groups stay editable', async () => {
    await renderContract(
      fakeContractsApi({
        getContract: jest.fn(async () => contractDetail({ status: 'approved' })),
      }),
    );
    expect(screen.queryByTestId('contract-approve')).toBeNull();
    expect(screen.queryByTestId('boq-add-item')).toBeNull();
    expect(screen.queryByTestId(`boq-edit-${T1}`)).toBeNull();
    expect(screen.getByTestId(`boq-group-${T1}`)).toBeTruthy();
  });

  it('imports the BOQ from Excel: review, decide, confirm the replace (5-D2)', async () => {
    const previewContract = jest.fn(async () => previewResponse());
    const commitContract = jest
      .fn()
      .mockRejectedValueOnce(
        new ApiError('IMPORT_INVALID', 422, 'x', {
          reason: 'FILE_CHANGED',
          fileIssues: [],
          rows: [],
          duplicateCodes: [],
        }),
      )
      .mockResolvedValueOnce(contractDetail({ name: 'Imported' }));
    const pick = jest.fn(async () => ({ file: XLSX }));
    await renderContract(
      fakeContractsApi({ getContract: jest.fn(async () => contractDetail()) }),
      fakeImportApi({ previewContract, commitContract }),
      pick as unknown as typeof pickFile,
    );
    await fireEvent.press(screen.getByTestId('contract-import'));
    await fireEvent.press(await screen.findByTestId('import-pick'));
    expect(await screen.findByTestId('import-mapping')).toBeTruthy();
    expect(previewContract).toHaveBeenCalledWith(K1, XLSX, {});
    expect(screen.getByTestId('import-commit').props.accessibilityState?.disabled).toBe(true);
    expect(screen.getByTestId('import-blockers')).toBeTruthy();
    // Unit, quantity, price and value each on their own text, never one mixed sentence.
    const facts = screen.getByTestId('import-row-facts-4');
    expect(within(facts).getByText(`${tr('items.unit')}: ${unitText('m')}`)).toBeTruthy();
    expect(within(facts).getByText(new RegExp(`^${tr('items.quantity')}: `))).toBeTruthy();
    expect(within(facts).getByText(new RegExp(`^${tr('items.unitPrice')}: `))).toBeTruthy();
    await fireEvent(screen.getByTestId('import-row-include-5'), 'valueChange', false);
    await fireEvent.press(screen.getByTestId('import-dup-C3-keep'));
    expect(screen.queryByTestId('import-blockers')).toBeNull();
    // The replace must be confirmed first.
    expect(screen.getByTestId('import-commit').props.accessibilityState?.disabled).toBe(true);
    await fireEvent(screen.getByTestId('import-confirm-replace'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('import-commit'));
    expect(await screen.findByTestId('import-invalid')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('import-commit'));
    await waitFor(() => expect(commitContract).toHaveBeenCalledTimes(2));
    expect(commitContract).toHaveBeenLastCalledWith(
      K1,
      XLSX,
      expect.objectContaining({ excludedRowNumbers: [5], acceptedDuplicateCodes: ['C3'] }),
    );
    expect(await screen.findByText(/Imported/)).toBeTruthy();
    expect(screen.queryByTestId('import-wizard')).toBeNull();
  });

  it('re-reads the file after a column change, and refuses a file that is not .xlsx', async () => {
    const previewContract = jest.fn(async () => previewResponse());
    const pick = jest
      .fn()
      .mockResolvedValueOnce({ wrongType: 'boq.xls' })
      .mockResolvedValueOnce({ file: XLSX });
    await renderContract(
      fakeContractsApi({ getContract: jest.fn(async () => contractDetail()) }),
      fakeImportApi({ previewContract }),
      pick as unknown as typeof pickFile,
    );
    await fireEvent.press(screen.getByTestId('contract-import'));
    await fireEvent.press(await screen.findByTestId('import-pick'));
    expect(await screen.findByTestId('import-problem')).toBeTruthy();
    expect(previewContract).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('import-pick'));
    expect(await screen.findByText(tr('import.mapping.title'))).toBeTruthy();
    expect(screen.getByTestId('import-field-unit-box')).toHaveTextContent('C — Unit');
    await fireEvent.press(screen.getByTestId('import-field-unit-box'));
    await fireEvent.press(screen.getByTestId('import-field-unit-option-none'));
    expect(screen.getByTestId('import-field-unit')).toHaveTextContent(
      tr('import.mapping.required'),
      {
        exact: false,
      },
    );
    expect(screen.getByTestId('import-reread').props.accessibilityState?.disabled).toBe(false);
    await fireEvent.press(screen.getByTestId('import-reread'));
    await waitFor(() => expect(previewContract).toHaveBeenCalledTimes(2));
    expect(previewContract).toHaveBeenLastCalledWith(
      K1,
      XLSX,
      expect.objectContaining({
        sheetName: 'BOQ',
        headerRow: 1,
        mapping: expect.objectContaining({ unit: null }),
      }),
    );
  });
});
