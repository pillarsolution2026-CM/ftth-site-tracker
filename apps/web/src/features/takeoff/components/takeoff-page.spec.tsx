import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@/shared/api/bff-client';
import { PROJECT_ID, QC_ACCESS, renderScreen } from '@/test-utils/render';
import { takeoffResponse, takeoffRow } from '@/test-utils/takeoff';
import { WORK_ORDER_ID } from '@/test-utils/work-orders';
import { TakeoffPage } from './takeoff-page';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const SITE = 'd1000000-0000-4000-8000-000000000001';
const getTakeoff = vi.fn();
vi.mock('../api/takeoff-api', () => ({
  getTakeoff: (...args: unknown[]) => getTakeoff(...args),
}));
vi.mock('@/features/work-orders/api/work-orders-api', () => ({
  getSites: () =>
    Promise.resolve({
      version: 1,
      items: [
        {
          id: SITE,
          workOrderId: WORK_ORDER_ID,
          name: 'Site one',
          position: 1,
          createdAt: '2026-11-01T00:00:00.000Z',
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    }),
}));
vi.mock('@/features/contractors/api/contractors-api', () => ({
  getProjectContractors: () =>
    Promise.resolve({
      projectId: PROJECT_ID,
      workOrderId: WORK_ORDER_ID,
      currency: 'EGP',
      registrations: [],
      availability: [],
    }),
}));

function renderPage(access?: Parameters<typeof renderScreen>[1]) {
  return renderScreen(
    <TakeoffPage projectId={PROJECT_ID} workOrderId={WORK_ORDER_ID} backPath="/en/back" />,
    access,
  );
}

beforeEach(() => {
  getTakeoff.mockReset().mockResolvedValue(takeoffResponse());
});

describe('TakeoffPage', () => {
  it('shows exact quantity strings and dashes for nulls', async () => {
    getTakeoff.mockResolvedValue(
      takeoffResponse([
        takeoffRow(),
        takeoffRow({
          lineNo: 2,
          code: 'B-2',
          contractQuantity: null,
          percentDone: null,
          workOrderItemId: 'b1000000-0000-4000-8000-000000000002',
        }),
      ]),
    );
    renderPage();
    const row = await screen.findByRole('row', { name: /A-1/ });
    expect(within(row).getAllByText('12.3456')).toHaveLength(2); // accepted and cumulative
    expect(within(row).getByText('37.6544')).toBeInTheDocument();
    expect(within(row).getByText('24.69%')).toBeInTheDocument();
    const second = screen.getByRole('row', { name: /B-2/ });
    expect(within(second).getAllByText('—')).toHaveLength(2);
    expect(screen.getByRole('columnheader', { name: 'Executed' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Accepted' })).toBeInTheDocument();
  });

  it('marks a row above the work order with a warning and its value', async () => {
    getTakeoff.mockResolvedValue(
      takeoffResponse([
        takeoffRow({ aboveWorkOrder: '4.5' }),
        takeoffRow({
          lineNo: 2,
          code: 'B-2',
          workOrderItemId: 'b1000000-0000-4000-8000-000000000002',
        }),
      ]),
    );
    renderPage();
    const row = await screen.findByRole('row', { name: /A-1/ });
    expect(row).toHaveAttribute('data-above-work-order', 'true');
    expect(within(row).getByText('4.5')).toBeInTheDocument();
    expect(within(row).getByText(/Above the work order/)).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /B-2/ })).not.toHaveAttribute('data-above-work-order');
  });

  it('puts the filters into the query', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('row', { name: /A-1/ });
    expect(getTakeoff).toHaveBeenLastCalledWith(PROJECT_ID, WORK_ORDER_ID, {});
    await user.selectOptions(screen.getByLabelText('Work type'), 'civil');
    await waitFor(() =>
      expect(getTakeoff).toHaveBeenLastCalledWith(PROJECT_ID, WORK_ORDER_ID, { workType: 'civil' }),
    );
    await user.selectOptions(await screen.findByLabelText('Site'), SITE);
    await waitFor(() =>
      expect(getTakeoff).toHaveBeenLastCalledWith(PROJECT_ID, WORK_ORDER_ID, {
        workType: 'civil',
        siteId: SITE,
      }),
    );
  });

  it('shows the lines with work first, and every line on request (user test item 21)', async () => {
    const user = userEvent.setup();
    const idle = { executed: '0', accepted: '0', invoiced: '0', clientCutOpen: '0' };
    getTakeoff.mockResolvedValue(
      takeoffResponse([
        takeoffRow(),
        takeoffRow({
          ...idle,
          lineNo: 2,
          code: 'B-2',
          workOrderItemId: 'b1000000-0000-4000-8000-000000000002',
        }),
        takeoffRow({
          ...idle,
          lineNo: 3,
          code: 'C-3',
          clientCutOpen: '1',
          workOrderItemId: 'b1000000-0000-4000-8000-000000000003',
        }),
      ]),
    );
    renderPage();
    expect(await screen.findByRole('row', { name: /A-1/ })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /C-3/ })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /B-2/ })).toBeNull();
    expect(screen.getByText('Lines with work: 2 of 3')).toBeInTheDocument();
    const only = screen.getByLabelText('Only lines with work');
    expect(only).toBeChecked();
    await user.click(only);
    expect(screen.getByRole('row', { name: /B-2/ })).toBeInTheDocument();
    expect(screen.queryByText('Lines with work: 2 of 3')).toBeNull();
  });

  it('says so when no line has work yet', async () => {
    getTakeoff.mockResolvedValue(
      takeoffResponse([
        takeoffRow({ executed: '0', accepted: '0', invoiced: '0', clientCutOpen: '0' }),
      ]),
    );
    renderPage();
    expect(await screen.findByText('No work is recorded on any line yet.')).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /A-1/ })).toBeNull();
  });

  it('shows the empty state', async () => {
    getTakeoff.mockResolvedValue(takeoffResponse([]));
    renderPage();
    expect(await screen.findByText('This work order has no items.')).toBeInTheDocument();
  });

  it('shows an error when the request fails', async () => {
    getTakeoff.mockRejectedValue(new ApiClientError('INTERNAL', 500));
    renderPage();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('refuses a user without certificates:read and does not load', async () => {
    renderPage({ access: QC_ACCESS });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(getTakeoff).not.toHaveBeenCalled();
  });
});
