import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { ContractsApi } from '../api/contracts-api';
import {
  K1,
  T1,
  contractDetail,
  fakeContractFilesApi,
  fakeContractsApi,
} from '../model/contract-fixtures';
import { fakeContractorsApi } from '../model/contractor-fixtures';
import { fakePeopleApi } from '../model/test-fixtures';
import { AdminScreen } from './AdminScreen';
import { ContractScreen } from './ContractScreen';

const conflict = (reason: string, details: Record<string, unknown> = {}) =>
  new ApiError('CONFLICT', 409, reason, { reason, ...details });

async function renderContract(api: ContractsApi) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <ContractScreen
        contractId={K1}
        api={api}
        filesApi={fakeContractFilesApi()}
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
});
