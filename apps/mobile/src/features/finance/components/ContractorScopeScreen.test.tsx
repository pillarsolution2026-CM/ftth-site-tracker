import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import type { FinanceApi } from '../api/finance-api';
import {
  CC1,
  CONTRACTOR_OPTIONS,
  F1,
  P1,
  R1,
  S1,
  contractorCertificate,
  fakeFinanceApi,
} from '../model/test-fixtures';
import { ContractorScopeScreen } from './ContractorScopeScreen';

async function setup(api: FinanceApi, certificateId?: string, onRegister?: () => void) {
  const onSaved = jest.fn();
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <ContractorScopeScreen
        projectId={P1}
        certificateId={certificateId}
        api={api}
        onBack={jest.fn()}
        onSaved={onSaved}
        onRegisterContractor={onRegister}
      />
    </I18nProvider>,
  );
  return onSaved;
}

describe('ContractorScopeScreen (ADR-074 part 2-B)', () => {
  it('picks the contractor first, then his cabinets and elements', async () => {
    const api = fakeFinanceApi({
      contractorOptions: jest.fn(async () => CONTRACTOR_OPTIONS),
      createContractorCertificate: jest.fn(async () => contractorCertificate()),
    });
    const onSaved = await setup(api);
    await fireEvent.press(await screen.findByTestId('contractor-save'));
    expect(screen.getByTestId('contractor-pick-error')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('contractor-pick-box'));
    await fireEvent.press(screen.getByTestId(`contractor-pick-option-${R1}`));
    await waitFor(() => expect(api.contractorOptions).toHaveBeenLastCalledWith(P1, R1));
    await fireEvent.press(await screen.findByTestId(`contractor-site-${S1}`));
    await fireEvent.press(screen.getByTestId('contractor-cabinet-1-4'));
    await fireEvent.press(screen.getByTestId(`contractor-element-${F1}`));
    await fireEvent.press(screen.getByTestId('contractor-save'));
    await waitFor(() =>
      expect(api.createContractorCertificate).toHaveBeenCalledWith(P1, R1, {
        siteIds: [S1],
        cabinets: [{ siteId: S1, cabinetName: '1-4' }],
        mainElementFeatureIds: [F1],
      }),
    );
    expect(onSaved).toHaveBeenCalledWith(CC1);
  });

  it('tells there is no contractor and opens the place to register one', async () => {
    const api = fakeFinanceApi({
      contractorOptions: jest.fn(async () => ({ ...CONTRACTOR_OPTIONS, contractors: [] })),
    });
    const onRegister = jest.fn();
    await setup(api, undefined, onRegister);
    expect(await screen.findByTestId('contractor-none')).toBeTruthy();
    expect(screen.queryByTestId('contractor-pick-box')).toBeNull();
    await fireEvent.press(screen.getByTestId('contractor-register'));
    expect(onRegister).toHaveBeenCalledTimes(1);
  });

  it('says it is loading, never «لا يوجد مقاولون» before the list comes (item 19)', async () => {
    let answer: (value: typeof CONTRACTOR_OPTIONS) => void = () => undefined;
    const api = fakeFinanceApi({
      contractorOptions: jest.fn(
        () =>
          new Promise<typeof CONTRACTOR_OPTIONS>((resolve) => {
            answer = resolve;
          }),
      ),
    });
    await setup(api);
    expect(screen.getByTestId('contractor-loading')).toHaveTextContent('جارٍ تحميل المقاولين…');
    expect(screen.queryByTestId('contractor-none')).toBeNull();
    await act(async () => answer(CONTRACTOR_OPTIONS));
    expect(await screen.findByTestId('contractor-pick-box')).toBeTruthy();
    expect(screen.queryByTestId('contractor-loading')).toBeNull();
    // «المقاول» once: the list's own label, no title above it (item 18).
    expect(screen.getAllByText('المقاول')).toHaveLength(1);
  });

  it('revises an issued one with a reason and the version read', async () => {
    const issued = contractorCertificate({ status: 'issued', number: 5, version: 3 });
    const api = fakeFinanceApi({
      getContractorCertificate: jest.fn(async () => issued),
      contractorOptions: jest.fn(async () => CONTRACTOR_OPTIONS),
      reviseContractorCertificate: jest.fn(async () => issued),
    });
    await setup(api, CC1);
    await fireEvent.press(await screen.findByTestId('contractor-save'));
    expect(api.reviseContractorCertificate).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('contractor-reason'), 'سعر غلط');
    await fireEvent.press(screen.getByTestId('contractor-save'));
    await waitFor(() =>
      expect(api.reviseContractorCertificate).toHaveBeenCalledWith(P1, CC1, {
        scope: issued.scope,
        issueDate: undefined,
        reason: 'سعر غلط',
        expectedVersion: 3,
      }),
    );
  });
});
