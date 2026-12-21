import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { ContractorsApi } from '../api/contractors-api';
import {
  K1,
  L1,
  L2,
  R1,
  contractor,
  fakeContractorsApi,
  line,
  projectContractors,
  registration,
} from '../model/contractor-fixtures';
import { P1, U1, fakePeopleApi } from '../model/test-fixtures';
import { fakeContractsApi } from '../model/contract-fixtures';
import { AdminScreen } from './AdminScreen';
import { ProjectContractorsSection } from './ProjectContractorsSection';
import type { pickFile } from '../../../shared/device/pick-file';
import type { ImportApi } from '../../excel-import/api/import-api';
import { XLSX, fakeImportApi, previewResponse } from '../../excel-import/model/import-fixtures';
import { pickDate } from '../../../shared/ui/date-field-testing';
import { fakeWorkOrdersApi } from '../../work-orders/model/work-order-fixtures';

async function renderAdmin(contractorsApi: ContractorsApi) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <AdminScreen
        api={fakePeopleApi({ listUsers: jest.fn(async () => ({ items: [] })) })}
        contractorsApi={contractorsApi}
        contractsApi={fakeContractsApi()}
        workOrdersApi={fakeWorkOrdersApi()}
        onOpenWorkOrder={jest.fn()}
        onOpenContract={jest.fn()}
        onBack={jest.fn()}
      />
    </I18nProvider>,
  );
  await fireEvent.press(await screen.findByTestId('admin-tab-contractors'));
}

async function renderProject(
  api: ContractorsApi,
  isAdmin = true,
  importApi: ImportApi = fakeImportApi(),
  pick?: typeof pickFile,
) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <ProjectContractorsSection
        projectId={P1}
        isAdmin={isAdmin}
        api={api}
        importApi={importApi}
        pick={pick}
      />
    </I18nProvider>,
  );
}

describe('contractors on the phone (ADR-074 part 3-B)', () => {
  it('creates a contractor after the checks', async () => {
    const createContractor = jest.fn(async () => contractor({ id: L2, name: 'Delta' }));
    const api = fakeContractorsApi({
      listContractors: jest.fn(async () => ({ items: [contractor()] })),
      createContractor,
    });
    await renderAdmin(api);
    expect(await screen.findByTestId(`contractor-${K1}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('contractor-new'));
    await fireEvent.press(screen.getByTestId('contractor-save'));
    expect(createContractor).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('contractor-name'), 'Delta');
    await fireEvent.changeText(screen.getByTestId('contractor-contactName'), 'Omar');
    await fireEvent.changeText(screen.getByTestId('contractor-contactPhone'), '0100 200');
    await fireEvent.press(screen.getByTestId('contractor-save'));
    expect(await screen.findByTestId(`contractor-${L2}`)).toBeTruthy();
    expect(createContractor).toHaveBeenCalledWith({
      name: 'Delta',
      contactName: 'Omar',
      contactPhone: '0100 200',
      commercialRegister: null,
      taxCard: null,
    });
  });

  it('edits with the version read and says when another user changed it', async () => {
    const updateContractor = jest.fn(async () => {
      throw new ApiError('CONFLICT', 409, 'x', { reason: 'STALE_VERSION' });
    });
    const api = fakeContractorsApi({
      listContractors: jest.fn(async () => ({ items: [contractor()] })),
      updateContractor,
    });
    await renderAdmin(api);
    await fireEvent.press(await screen.findByTestId(`contractor-edit-${K1}`));
    await fireEvent.changeText(screen.getByTestId('contractor-contactName'), 'Mona');
    await fireEvent.press(screen.getByTestId('contractor-save'));
    await waitFor(() =>
      expect(updateContractor).toHaveBeenCalledWith(
        K1,
        expect.objectContaining({ contactName: 'Mona' }),
        2,
      ),
    );
    expect(await screen.findByTestId('contractors-problem')).toBeTruthy();
  });

  it('a PM reads the lines; no edit buttons', async () => {
    const projectContractorsFn = jest.fn(async () => projectContractors());
    await renderProject(fakeContractorsApi({ projectContractors: projectContractorsFn }), false);
    await fireEvent.press(await screen.findByTestId(`registration-lines-${R1}`));
    expect(screen.getByTestId(`line-${L1}`)).toBeTruthy();
    expect(screen.queryByTestId(`line-quantity-${L1}`)).toBeNull();
    expect(screen.queryByTestId(`registration-accounts-${R1}`)).toBeNull();
    expect(screen.queryByTestId('contractor-import-new')).toBeNull();
    expect(screen.queryByTestId(`registration-import-${R1}`)).toBeNull();
    expect(projectContractorsFn).toHaveBeenCalledWith(P1, false);
  });

  it('an admin changes a quantity within the free amount, adds a price, removes a line', async () => {
    const updated = projectContractors({
      registrations: [registration({ lines: [line({ quantity: '60' }), line({ id: L2 })] })],
    });
    const updateLineQuantity = jest.fn(async () => updated);
    const addPrice = jest.fn(async () => updated);
    const removeLine = jest.fn(async () =>
      projectContractors({ registrations: [registration({ lines: [line()] })] }),
    );
    const api = fakeContractorsApi({
      projectContractors: jest.fn(async () => projectContractors()),
      updateLineQuantity,
      addPrice,
      removeLine,
    });
    await renderProject(api);
    await fireEvent.press(await screen.findByTestId(`registration-lines-${R1}`));

    await fireEvent.press(screen.getByTestId(`line-quantity-${L1}`));
    await fireEvent.changeText(screen.getByTestId(`line-quantity-input-${L1}`), '95');
    await fireEvent.press(screen.getByTestId(`line-quantity-save-${L1}`));
    expect(updateLineQuantity).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId(`line-quantity-input-${L1}`), '60');
    await fireEvent.press(screen.getByTestId(`line-quantity-save-${L1}`));
    await waitFor(() => expect(updateLineQuantity).toHaveBeenCalledWith(P1, R1, L1, '60'));

    await fireEvent.press(await screen.findByTestId(`line-price-${L1}`));
    await pickDate(`line-price-date-${L1}`, '2026-12-05');
    await fireEvent.changeText(screen.getByTestId(`line-price-input-${L1}`), '85');
    await fireEvent.press(screen.getByTestId(`line-price-save-${L1}`));
    await waitFor(() =>
      expect(addPrice).toHaveBeenCalledWith(P1, R1, L1, {
        effectiveFrom: '2026-12-05',
        unitPrice: '85',
      }),
    );

    await fireEvent.press(await screen.findByTestId(`line-remove-${L2}`));
    expect(removeLine).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId(`line-remove-yes-${L2}`));
    await waitFor(() => expect(removeLine).toHaveBeenCalledWith(P1, R1, L2));
    // The last line cannot be removed: no button.
    await waitFor(() => expect(screen.queryByTestId(`line-remove-${L1}`)).toBeNull());
  });

  it('shows the server reason with its figures', async () => {
    const api = fakeContractorsApi({
      projectContractors: jest.fn(async () => projectContractors()),
      removeRegistration: jest.fn(async () => {
        throw new ApiError('CONFLICT', 409, 'x', { reason: 'LINE_HAS_WORK' });
      }),
    });
    await renderProject(api);
    await fireEvent.press(await screen.findByTestId(`registration-remove-${R1}`));
    await fireEvent.press(screen.getByTestId(`registration-remove-yes-${R1}`));
    expect(
      await screen.findByText('لا يمكن الحذف: يوجد عمل مسجل على المقاول في هذا البند.'),
    ).toBeTruthy();
  });

  it('manages the contractor login accounts', async () => {
    const account = {
      userId: U1,
      email: 'site@nile.example',
      displayName: 'Site office',
      locale: 'ar' as const,
      isActive: true,
      createdAt: '2026-12-01T10:00:00+02:00',
    };
    const setAccountActive = jest.fn(async () => ({ ...account, isActive: false }));
    const createAccount = jest.fn(async () => ({
      ...account,
      userId: L2,
      email: 'new@nile.example',
    }));
    const api = fakeContractorsApi({
      projectContractors: jest.fn(async () => projectContractors()),
      listAccounts: jest.fn(async () => ({ contractorId: K1, items: [account] })),
      setAccountActive,
      createAccount,
    });
    await renderProject(api);
    await fireEvent.press(await screen.findByTestId(`registration-accounts-${R1}`));
    await fireEvent.press(await screen.findByTestId(`account-toggle-${U1}`));
    await waitFor(() => expect(setAccountActive).toHaveBeenCalledWith(P1, R1, U1, false));

    await fireEvent.press(screen.getByTestId('account-new'));
    await fireEvent.changeText(screen.getByTestId('account-email'), 'new@nile.example');
    await fireEvent.changeText(screen.getByTestId('account-name'), 'New');
    await fireEvent.changeText(screen.getByTestId('account-password'), 'twelve-chars-ok');
    await fireEvent.press(screen.getByTestId('account-create'));
    expect(await screen.findByTestId(`account-${L2}`)).toBeTruthy();
    expect(createAccount).toHaveBeenCalledWith(P1, R1, {
      email: 'new@nile.example',
      displayName: 'New',
      password: 'twelve-chars-ok',
      locale: 'ar',
    });
  });

  it('says to add a contractor first when there is none, with the link', async () => {
    const onAddContractor = jest.fn();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <ProjectContractorsSection
          projectId={P1}
          isAdmin
          api={fakeContractorsApi({
            projectContractors: jest.fn(async () => projectContractors()),
            listContractors: jest.fn(async () => ({ items: [] })),
          })}
          importApi={fakeImportApi()}
          onAddContractor={onAddContractor}
        />
      </I18nProvider>,
    );
    await fireEvent.press(await screen.findByTestId('contractor-import-new'));
    expect(await screen.findByTestId('import-no-contractors')).toBeTruthy();
    expect(screen.queryByTestId('import-contractor-box')).toBeNull();
    await fireEvent.press(screen.getByTestId('import-add-contractor'));
    expect(onAddContractor).toHaveBeenCalledTimes(1);
  });

  it('shows the error when the contractor list cannot be loaded', async () => {
    await renderProject(
      fakeContractorsApi({
        projectContractors: jest.fn(async () => projectContractors()),
        listContractors: jest.fn(async () => {
          throw new ApiError('FORBIDDEN', 403, 'x');
        }),
      }),
    );
    await fireEvent.press(await screen.findByTestId('contractor-import-new'));
    expect(await screen.findByTestId('import-problem')).toBeTruthy();
    expect(screen.queryByTestId('import-no-contractors')).toBeNull();
  });

  it('registers a contractor from a sheet after choosing him and the date (5-D2)', async () => {
    const other = contractor({ id: L2, name: 'Delta' });
    const previewContractor = jest.fn(async () =>
      previewResponse({ summary: { ...previewResponse().summary, duplicateCodes: [] } }),
    );
    const commitContractor = jest.fn(async () =>
      projectContractors({ registrations: [registration(), registration({ id: L1 })] }),
    );
    const pick = jest.fn(async () => ({ file: XLSX }));
    await renderProject(
      fakeContractorsApi({
        projectContractors: jest.fn(async () => projectContractors()),
        listContractors: jest.fn(async () => ({ items: [contractor(), other] })),
      }),
      true,
      fakeImportApi({ previewContractor, commitContractor }),
      pick as unknown as typeof pickFile,
    );
    await fireEvent.press(await screen.findByTestId('contractor-import-new'));
    // Already registered: in the list but cannot be chosen; no file before a contractor is chosen.
    await fireEvent.press(await screen.findByTestId('import-contractor-box'));
    const taken = screen.getByTestId(`import-contractor-option-${K1}`);
    expect(taken.props.accessibilityState?.disabled).toBe(true);
    expect(screen.getByText(/مسجَّل بالفعل/)).toBeTruthy();
    expect(screen.getByTestId('import-pick').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId(`import-contractor-option-${L2}`));
    await pickDate('import-registered-on', '2026-12-01');
    await fireEvent.press(screen.getByTestId('import-pick'));
    await waitFor(() => expect(previewContractor).toHaveBeenCalled());
    expect(previewContractor).toHaveBeenCalledWith(P1, XLSX, {
      target: { kind: 'new', contractorId: L2, registeredOn: '2026-12-01' },
    });
    expect(await screen.findByTestId('import-mapping')).toBeTruthy();
    expect(screen.queryByTestId('import-duplicates')).toBeNull();
    await fireEvent(screen.getByTestId('import-exclude-errors'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('import-commit'));
    await waitFor(() => expect(commitContractor).toHaveBeenCalled());
    expect(commitContractor).toHaveBeenCalledWith(
      P1,
      XLSX,
      expect.objectContaining({
        excludedRowNumbers: [5],
        target: { kind: 'new', contractorId: L2, registeredOn: '2026-12-01' },
      }),
    );
    expect(await screen.findByTestId(`registration-${L1}`)).toBeTruthy();
  });

  it('adds lines to an existing registration from a sheet', async () => {
    const previewContractor = jest.fn(async () => previewResponse());
    const pick = jest.fn(async () => ({ file: XLSX }));
    await renderProject(
      fakeContractorsApi({ projectContractors: jest.fn(async () => projectContractors()) }),
      true,
      fakeImportApi({ previewContractor }),
      pick as unknown as typeof pickFile,
    );
    await fireEvent.press(await screen.findByTestId(`registration-import-${R1}`));
    await fireEvent.press(screen.getByTestId('import-pick'));
    await waitFor(() =>
      expect(previewContractor).toHaveBeenCalledWith(P1, XLSX, {
        target: { kind: 'append', registrationId: R1 },
      }),
    );
  });
});
