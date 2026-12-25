import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { UpdateListItem, UpdateListLine, UpdateListResponse } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { ReviewApi } from '../api/review-api';
import { ReviewScreen } from './ReviewScreen';

const P1 = '11111111-1111-4111-8111-111111111111';
const U1 = '33333333-3333-4333-8333-333333333333';

function line(lineNo: number): UpdateListLine {
  return {
    lineNo,
    role: 'work',
    workOrderNumber: 'WO-1',
    itemCode: `1.${lineNo}`,
    itemDescription: 'Cable',
    unit: 'm',
    quantity: '10',
    dimensions: null,
    performer: null,
    review: {
      updateId: U1,
      lineNo,
      status: 'pending',
      quantity: '10',
      recordedQuantity: '10',
      decisionCount: 0,
      correctionCount: 0,
      reason: null,
      inCertificate: false,
      decisions: [],
      corrections: [],
    },
    canReview: true,
    canCorrect: false,
    mainGroup: null,
    materials: [],
    materialsMissing: false,
    offeredMaterials: [],
    odfPorts: [],
    recordsOdfPorts: false,
  };
}

const UPDATE = {
  id: U1,
  featureCode: 'C-1',
  featureType: 'cabinet',
  siteName: 'Site A',
  supervisorName: 'Sami',
  workDate: '2026-12-01',
  flags: [],
  note: null,
  lines: [line(1), line(2)],
} as unknown as UpdateListItem;

async function setup(decide: ReviewApi['decide'], items: UpdateListItem[] = [UPDATE]) {
  const page: UpdateListResponse = { items, total: 1, sites: [] };
  const api: ReviewApi = { listPending: jest.fn(async () => page), decide: jest.fn(decide) };
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <ReviewScreen projectId={P1} api={api} onBack={jest.fn()} />
    </I18nProvider>,
  );
  return api;
}

describe('ReviewScreen (ADR-073 step 2)', () => {
  // ADR-091 (user test item 10): the card showed «1-4/3» with no type, and every route as «مسار».
  it('names the element by type and code, and a route by its ends and length', async () => {
    const route = {
      ...UPDATE,
      id: '44444444-4444-4444-8444-444444444444',
      featureCode: null,
      featureType: 'route',
      featureLengthM: '68.4',
      routeEnds: { fromCode: '1-4', toCode: null },
    } as unknown as UpdateListItem;
    await setup(async () => ({ lines: [] }), [UPDATE, route]);
    expect(await screen.findByText('كابينة \u2066C-1\u2069')).toBeTruthy();
    expect(screen.getByText('مسار من \u20661-4\u2069 إلى … · 68 م')).toBeTruthy();
  });

  it('approves one line with the counts the reviewer saw', async () => {
    const api = await setup(async () => ({ lines: [] }));
    await fireEvent.press(await screen.findByTestId('review-line-1-approve'));
    await waitFor(() => expect(api.decide).toHaveBeenCalledTimes(1));
    expect(api.decide).toHaveBeenCalledWith(
      P1,
      [
        {
          updateId: U1,
          lineNo: 1,
          decision: 'approve',
          reason: null,
          expectedDecisionCount: 0,
          expectedCorrectionCount: 0,
        },
      ],
      false,
    );
  });

  it('asks for a reason before rejecting', async () => {
    const api = await setup(async () => ({ lines: [] }));
    await fireEvent.press(await screen.findByTestId('review-line-2-reject'));
    await fireEvent.press(screen.getByTestId('review-line-2-send'));
    expect(api.decide).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('review-line-2-reason'), 'wrong item');
    await fireEvent.press(screen.getByTestId('review-line-2-send'));
    await waitFor(() => expect(api.decide).toHaveBeenCalledTimes(1));
    expect(jest.mocked(api.decide).mock.calls[0]?.[1][0]).toMatchObject({
      lineNo: 2,
      decision: 'reject',
      reason: 'wrong item',
    });
  });

  it('sends the whole update again once the above-work-order warning is confirmed', async () => {
    let first = true;
    const api = await setup(async () => {
      if (first) {
        first = false;
        throw new ApiError('CONFLICT', 409, undefined, { reason: 'ABOVE_WORK_ORDER' });
      }
      return { lines: [] };
    });
    await fireEvent.press(await screen.findByTestId(`review-approve-all-${U1}`));
    await fireEvent.press(await screen.findByTestId('review-above-confirm'));
    await waitFor(() => expect(api.decide).toHaveBeenCalledTimes(2));
    const [, decisions, confirm] = jest.mocked(api.decide).mock.calls[1] ?? [];
    expect(decisions?.map((d) => d.lineNo)).toEqual([1, 2]);
    expect(confirm).toBe(true);
  });
});
