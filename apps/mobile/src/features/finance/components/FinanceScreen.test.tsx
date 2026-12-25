import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { translate } from '@ftth/i18n';
import { unitText } from '../../../shared/model/unit-text';
import type { TakeoffRow } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { FinanceApi } from '../api/finance-api';
import { C1, CC1, I1, P1, R1, W1, fakeFinanceApi } from '../model/test-fixtures';
import { FinanceScreen } from './FinanceScreen';

const ROW: TakeoffRow = {
  workOrderItemId: I1,
  lineNo: 1,
  code: '1.1',
  description: 'حفر',
  unit: 'm',
  workType: 'civil',
  contractQuantity: '100',
  workOrderQuantity: '50',
  executed: '60',
  accepted: '55',
  invoiced: '20',
  clientCutOpen: '0',
  current: '30',
  cumulative: '50',
  remaining: '0',
  percentDone: '100',
  aboveWorkOrder: '5',
};

async function setup(api: FinanceApi) {
  const onOpen = jest.fn();
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <FinanceScreen
        projectId={P1}
        api={api}
        onBack={jest.fn()}
        onOpenCertificate={onOpen}
        onNewCertificate={jest.fn()}
        onOpenContractorCertificate={onOpen}
        onNewContractorCertificate={jest.fn()}
      />
    </I18nProvider>,
  );
  return onOpen;
}

describe('FinanceScreen (ADR-074 part 2)', () => {
  it('reloads both certificate lists on return (a certificate issued above shows)', async () => {
    const listCertificates = jest.fn(async () => ({ items: [] }));
    const listContractorCertificates = jest.fn(async () => ({ items: [] }));
    const api = fakeFinanceApi({ listCertificates, listContractorCertificates });
    const storage = new InMemoryLocaleStorage();
    const finance = (refreshKey: number) => (
      <I18nProvider storage={storage}>
        <FinanceScreen
          projectId={P1}
          api={api}
          onBack={jest.fn()}
          onOpenCertificate={jest.fn()}
          onNewCertificate={jest.fn()}
          onOpenContractorCertificate={jest.fn()}
          onNewContractorCertificate={jest.fn()}
          refreshKey={refreshKey}
        />
      </I18nProvider>
    );
    const { rerender } = await render(finance(0));
    await waitFor(() => expect(listCertificates).toHaveBeenCalledTimes(1));
    await fireEvent.press(screen.getByTestId('finance-tab-contractors'));
    await waitFor(() => expect(listContractorCertificates).toHaveBeenCalledTimes(1));
    await rerender(finance(1));
    await waitFor(() => expect(listCertificates).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(listContractorCertificates).toHaveBeenCalledTimes(2));
  });

  it('lists the certificates and opens one', async () => {
    const api = fakeFinanceApi({
      listCertificates: jest.fn(async () => ({
        items: [
          {
            id: C1,
            number: 4,
            status: 'issued' as const,
            version: 1,
            issueDate: '2026-12-01',
            currency: 'EGP',
            createdAt: '2026-12-01T10:00:00+02:00',
            clientApprovedOn: null,
            grandTotal: '1234.5678',
            lineCount: 3,
          },
        ],
      })),
    });
    const onOpen = await setup(api);
    // The number kept left to right, no «#» read «4#» on an Arabic line (user test item 17).
    expect(await screen.findByText('مستخلص \u20664\u2069')).toBeTruthy();
    expect(screen.getByText('1234.568')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`certificate-${C1}`));
    expect(onOpen).toHaveBeenCalledWith(C1);
  });

  it('says when it is offline', async () => {
    const api = fakeFinanceApi({
      listCertificates: jest.fn(async () => Promise.reject(new ApiError('NETWORK', 0))),
    });
    await setup(api);
    expect(await screen.findByTestId('finance-problem')).toBeTruthy();
  });

  it('says the project has no contract yet instead of a failure (404 on the list)', async () => {
    const api = fakeFinanceApi({
      listCertificates: jest.fn(async () =>
        Promise.reject(
          new ApiError('NOT_FOUND', 404, 'The project has no work order under a contract'),
        ),
      ),
    });
    await setup(api);
    expect(
      await screen.findByText('هذا المشروع ليس له أمر تكليف تحت عقد بعد، فلا توجد مستخلصات.'),
    ).toBeTruthy();
    expect(screen.queryByTestId('finance-problem')).toBeNull();
    expect(screen.queryByTestId('finance-new')).toBeNull();
  });

  it('says the same in the contractor tab', async () => {
    const api = fakeFinanceApi({
      listCertificates: jest.fn(async () => ({ items: [] })),
      listContractorCertificates: jest.fn(async () =>
        Promise.reject(
          new ApiError('NOT_FOUND', 404, 'The project has no work order under a contract'),
        ),
      ),
    });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('finance-tab-contractors'));
    expect(
      await screen.findByText('هذا المشروع ليس له أمر تكليف تحت عقد بعد، فلا توجد مستخلصات.'),
    ).toBeTruthy();
    expect(screen.queryByTestId('finance-problem')).toBeNull();
    expect(screen.queryByTestId('contractor-new')).toBeNull();
  });

  it('no longer sends the edited Word to the web (it is on the phone since ADR-074 5-D1)', async () => {
    await setup(fakeFinanceApi({ listCertificates: jest.fn(async () => ({ items: [] })) }));
    expect(
      await screen.findByText('مستخلصات العميل والمقاولين وحصر أمر التكليف. تحتاج إلى الإنترنت.'),
    ).toBeTruthy();
  });

  it('opens the takeoff of the only work order and warns above the work order', async () => {
    const api = fakeFinanceApi({
      listCertificates: jest.fn(async () => ({ items: [] })),
      listWorkOrders: jest.fn(async () => ({
        items: [{ id: W1, number: 'WO-1', title: null } as never],
      })),
      takeoff: jest.fn(async () => ({
        workOrder: { id: W1, number: 'WO-1', title: null },
        rows: [ROW],
      })),
    });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('finance-tab-takeoff'));
    expect(await screen.findByTestId('takeoff-row-1')).toBeTruthy();
    expect(screen.getByTestId('takeoff-above-1')).toBeTruthy();
    // The unit once, on its own line; the figures are numbers only (owner trial 2026-12-07).
    expect(screen.getByTestId('takeoff-unit-1').props.children).toEqual([
      translate('ar', 'items.unit'),
      ': ',
      unitText('m'),
    ]);
    expect(within(screen.getByTestId('takeoff-row-1')).queryByText(/ m$/)).toBeNull();
    await waitFor(() => expect(api.takeoff).toHaveBeenCalledWith(P1, W1));
  });

  it('lists the contractor certificates in their tab', async () => {
    const api = fakeFinanceApi({
      listCertificates: jest.fn(async () => ({ items: [] })),
      listContractorCertificates: jest.fn(async () => ({
        items: [
          {
            id: CC1,
            contractorId: R1,
            contractorName: 'شركة النور',
            number: 2,
            status: 'issued' as const,
            version: 1,
            issueDate: '2026-12-02',
            currency: 'EGP',
            total: '80',
            createdAt: '2026-12-01T10:00:00+02:00',
            lineCount: 1,
          },
        ],
      })),
    });
    const onOpen = await setup(api);
    await fireEvent.press(await screen.findByTestId('finance-tab-contractors'));
    // «الرقم 2», kept left to right, never «#2» read «2#» (user test item 17).
    expect(await screen.findByText(/الرقم \u20662\u2069 · /)).toBeTruthy();
    await fireEvent.press(await screen.findByTestId(`contractor-certificate-${CC1}`));
    expect(onOpen).toHaveBeenCalledWith(CC1);
  });

  it('says «مسودة» once on a draft contractor certificate (item 18)', async () => {
    const api = fakeFinanceApi({
      listCertificates: jest.fn(async () => ({ items: [] })),
      listContractorCertificates: jest.fn(async () => ({
        items: [
          {
            id: CC1,
            contractorId: R1,
            contractorName: 'شركة النور',
            number: null,
            status: 'draft' as const,
            version: 1,
            issueDate: null,
            currency: 'EGP',
            total: '80',
            createdAt: '2026-12-01T10:00:00+02:00',
            lineCount: 1,
          },
        ],
      })),
    });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('finance-tab-contractors'));
    await screen.findByTestId(`contractor-certificate-${CC1}`);
    expect(screen.getAllByText('مسودة')).toHaveLength(1);
  });
});
