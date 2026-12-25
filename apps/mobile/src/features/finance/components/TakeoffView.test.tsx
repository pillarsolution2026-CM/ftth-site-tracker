import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { TakeoffRow, WorkOrderSummary } from '@ftth/shared';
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

const row = (lineNo: number, over: Partial<TakeoffRow> = {}): TakeoffRow => ({
  workOrderItemId: `00000000-0000-4000-8000-${String(lineNo).padStart(12, '0')}`,
  lineNo,
  code: `A-${String(lineNo)}`,
  description: 'Trench',
  unit: 'm',
  workType: 'civil',
  contractQuantity: '100',
  workOrderQuantity: '50',
  executed: '0',
  accepted: '0',
  invoiced: '0',
  clientCutOpen: '0',
  current: '0',
  cumulative: '0',
  remaining: '50',
  percentDone: '0',
  aboveWorkOrder: '0',
  ...over,
});

async function showTakeoff(rows: TakeoffRow[]) {
  const api = fakeFinanceApi({
    listWorkOrders: jest.fn(async () => ({ items: [order('w1', 'WO-1', null)] })),
    takeoff: jest.fn(async () => ({ workOrder: { id: 'w1', number: 'WO-1', title: null }, rows })),
  });
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <TakeoffView projectId={P1} api={api} />
    </I18nProvider>,
  );
}

describe('TakeoffView lines with work (user test item 21)', () => {
  it('shows the lines with work first, and every line on request', async () => {
    await showTakeoff([row(1, { executed: '3' }), row(2), row(3, { invoiced: '1' })]);
    expect(await screen.findByTestId('takeoff-row-1')).toBeTruthy();
    expect(screen.getByTestId('takeoff-row-3')).toBeTruthy();
    expect(screen.queryByTestId('takeoff-row-2')).toBeNull();
    expect(screen.getByTestId('takeoff-count')).toHaveTextContent('البنود التي فيها عمل: 2 من 3');
    await fireEvent.press(screen.getByTestId('takeoff-toggle'));
    expect(screen.getByTestId('takeoff-row-2')).toBeTruthy();
    expect(screen.queryByTestId('takeoff-count')).toBeNull();
    await fireEvent.press(screen.getByTestId('takeoff-toggle'));
    expect(screen.queryByTestId('takeoff-row-2')).toBeNull();
  });

  it('says so when no line has work yet', async () => {
    await showTakeoff([row(1), row(2)]);
    expect(await screen.findByTestId('takeoff-no-work')).toHaveTextContent(
      'لا يوجد عمل مسجّل على أي بند بعد.',
    );
    expect(screen.queryByTestId('takeoff-row-1')).toBeNull();
  });
});
