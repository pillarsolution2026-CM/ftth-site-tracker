import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { WorkOrderSummary } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { P1, fakeFinanceApi } from '../model/test-fixtures';
import { TakeoffView } from './TakeoffView';

const order = (id: string, number: string, title: string | null): WorkOrderSummary =>
  ({ id, number, title }) as unknown as WorkOrderSummary;

describe('TakeoffView work order picker', () => {
  it('picks the work order from a list, not a row of buttons', async () => {
    const takeoff = jest.fn(async () => ({ rows: [] }) as never);
    const api = fakeFinanceApi({
      listWorkOrders: jest.fn(async () => ({
        items: [order('w1', '١', null), order('w2', '٢', 'سنترال')],
      })),
      takeoff,
    });
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <TakeoffView projectId={P1} api={api} />
      </I18nProvider>,
    );
    await fireEvent.press(await screen.findByTestId('takeoff-order-box'));
    await fireEvent.press(screen.getByTestId('takeoff-order-option-w2'));
    await waitFor(() => expect(takeoff).toHaveBeenLastCalledWith(P1, 'w2'));
  });
});
