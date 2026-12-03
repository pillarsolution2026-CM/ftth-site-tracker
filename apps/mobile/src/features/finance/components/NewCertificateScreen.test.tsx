import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import type { FinanceApi } from '../api/finance-api';
import { C1, F1, I2, OPTIONS, P1, S1, certificate, fakeFinanceApi } from '../model/test-fixtures';
import { NewCertificateScreen } from './NewCertificateScreen';

async function setup(api: FinanceApi) {
  const onCreated = jest.fn();
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <NewCertificateScreen projectId={P1} api={api} onBack={jest.fn()} onCreated={onCreated} />
    </I18nProvider>,
  );
  return onCreated;
}

describe('NewCertificateScreen (ADR-074 part 2)', () => {
  it('saves the picked cabinet and element as a draft and opens it', async () => {
    const api = fakeFinanceApi({
      options: jest.fn(async () => OPTIONS),
      create: jest.fn(async () => certificate()),
    });
    const onCreated = await setup(api);
    await fireEvent.press(await screen.findByTestId(`picker-site-${S1}`));
    await fireEvent.press(screen.getByTestId('picker-cabinet-1-4-civil'));
    await fireEvent.press(screen.getByTestId(`picker-element-${F1}-both`));
    await fireEvent.press(screen.getByTestId('picker-save'));
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith(P1, {
        siteIds: [S1],
        cabinets: [{ siteId: S1, cabinetName: '1-4', part: 'civil' }],
        mainElements: [{ featureId: F1, part: 'both' }],
        addClientCuts: [],
      }),
    );
    expect(onCreated).toHaveBeenCalledWith(C1);
  });

  it('says what is missing instead of sending an empty scope', async () => {
    const api = fakeFinanceApi({ options: jest.fn(async () => OPTIONS) });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('picker-save'));
    expect(screen.getByTestId('picker-error')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`picker-site-${S1}`));
    await fireEvent.press(screen.getByTestId('picker-save'));
    expect(screen.getByTestId('picker-error')).toBeTruthy();
    expect(api.create).not.toHaveBeenCalled();
  });
});

describe('NewCertificateScreen editing (ADR-074 part 2-B)', () => {
  async function open(api: FinanceApi) {
    const onCreated = jest.fn();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <NewCertificateScreen
          projectId={P1}
          certificateId={C1}
          api={api}
          onBack={jest.fn()}
          onCreated={onCreated}
        />
      </I18nProvider>,
    );
    return onCreated;
  }

  it('saves a draft’s new scope with the version read', async () => {
    const api = fakeFinanceApi({
      options: jest.fn(async () => OPTIONS),
      getCertificate: jest.fn(async () => certificate()),
      updateScope: jest.fn(async () => certificate()),
    });
    const onCreated = await open(api);
    await fireEvent.changeText(await screen.findByTestId('picker-cut-1.2'), '2');
    await fireEvent.press(screen.getByTestId('picker-save'));
    await waitFor(() =>
      expect(api.updateScope).toHaveBeenCalledWith(
        P1,
        C1,
        {
          siteIds: [S1],
          cabinets: [],
          mainElements: [{ featureId: F1, part: 'civil' }],
          addClientCuts: [{ workOrderItemId: I2, quantity: '2' }],
        },
        3,
      ),
    );
    expect(onCreated).toHaveBeenCalledWith(C1);
  });

  it('revises an issued certificate only with a reason', async () => {
    const issued = certificate({ status: 'issued', number: 4, issueDate: '2026-12-01' });
    const api = fakeFinanceApi({
      options: jest.fn(async () => OPTIONS),
      getCertificate: jest.fn(async () => issued),
      revise: jest.fn(async () => issued),
    });
    await open(api);
    await fireEvent.press(await screen.findByTestId('picker-save'));
    expect(api.revise).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('picker-reason'), 'تصحيح كمية');
    await fireEvent.press(screen.getByTestId('picker-save'));
    await waitFor(() =>
      expect(api.revise).toHaveBeenCalledWith(P1, C1, {
        scope: expect.objectContaining({ siteIds: [S1] }),
        issueDate: undefined,
        confirmNoPlanning: false,
        reason: 'تصحيح كمية',
        expectedVersion: 3,
      }),
    );
  });
});
