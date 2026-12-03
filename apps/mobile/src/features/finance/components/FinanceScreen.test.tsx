import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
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
    expect(await screen.findByText('#4')).toBeTruthy();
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
    await fireEvent.press(await screen.findByTestId(`contractor-certificate-${CC1}`));
    expect(onOpen).toHaveBeenCalledWith(CC1);
  });
});
