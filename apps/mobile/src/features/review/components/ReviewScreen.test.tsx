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
    part: null,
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

async function setup(
  decide: ReviewApi['decide'],
  items: UpdateListItem[] = [UPDATE],
  after: UpdateListItem[] = items,
) {
  let calls = 0;
  const api: ReviewApi = {
    listPending: jest.fn(async () => {
      calls += 1;
      const shown = calls === 1 ? items : after;
      return { items: shown, total: shown.length, sites: [] } satisfies UpdateListResponse;
    }),
    decide: jest.fn(decide),
    photo: jest.fn(async () => 'data:image/jpeg;base64,AAAA'),
  };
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
    await fireEvent.press(screen.getByTestId('review-line-1-confirm'));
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
    await fireEvent.press(screen.getByTestId(`review-approve-all-confirm-${U1}`));
    await fireEvent.press(await screen.findByTestId('review-above-confirm'));
    await waitFor(() => expect(api.decide).toHaveBeenCalledTimes(2));
    const [, decisions, confirm] = jest.mocked(api.decide).mock.calls[1] ?? [];
    expect(decisions?.map((d) => d.lineNo)).toEqual([1, 2]);
    expect(confirm).toBe(true);
  });

  // ADR-092 (user test item 11): one tap approved with no question and no word after it.
  it('asks before approving a line, then says it is done', async () => {
    const api = await setup(async () => ({ lines: [] }), [UPDATE], []);
    await fireEvent.press(await screen.findByTestId('review-line-1-approve'));
    expect(api.decide).not.toHaveBeenCalled();
    expect(
      screen.getByText('اعتماد البند \u20661.1\u2069 بكمية \u206610\u2069 \u2068m\u2069؟'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId('review-line-1-cancel'));
    expect(screen.queryByTestId('review-line-1-confirm')).toBeNull();
    await fireEvent.press(screen.getByTestId('review-line-1-approve'));
    await fireEvent.press(screen.getByTestId('review-line-1-confirm'));
    expect(await screen.findByText('تم اعتماد البند · كابينة \u2066C-1\u2069')).toBeTruthy();
    expect(api.decide).toHaveBeenCalledTimes(1);
  });

  it('asks before approving every line of an element, then says how many', async () => {
    const api = await setup(async () => ({ lines: [] }), [UPDATE], []);
    await fireEvent.press(await screen.findByTestId(`review-approve-all-${U1}`));
    expect(api.decide).not.toHaveBeenCalled();
    expect(screen.getByText('اعتماد كل بنود هذا العنصر (2)؟')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`review-approve-all-confirm-${U1}`));
    expect(await screen.findByText('تم اعتماد البنود (2) · كابينة \u2066C-1\u2069')).toBeTruthy();
    expect(jest.mocked(api.decide).mock.calls[0]?.[1]).toHaveLength(2);
  });

  it('keeps the done word on the card when some of its lines still wait', async () => {
    const left = { ...UPDATE, lines: [line(2)] } as unknown as UpdateListItem;
    await setup(async () => ({ lines: [] }), [UPDATE], [left]);
    await fireEvent.press(await screen.findByTestId('review-line-1-approve'));
    await fireEvent.press(screen.getByTestId('review-line-1-confirm'));
    expect(await screen.findByTestId(`review-done-${U1}`)).toBeTruthy();
    expect(screen.getByTestId('review-line-2')).toBeTruthy();
  });

  it('says a rejection was sent', async () => {
    await setup(async () => ({ lines: [] }), [UPDATE], []);
    await fireEvent.press(await screen.findByTestId('review-line-2-reject'));
    await fireEvent.changeText(screen.getByTestId('review-line-2-reason'), 'wrong item');
    await fireEvent.press(screen.getByTestId('review-line-2-send'));
    expect(await screen.findByText('تم رفض البند · كابينة \u2066C-1\u2069')).toBeTruthy();
  });

  // ADR-092 (user test item 9): no materials, no part (install / splice), no photos on the card.
  it('shows the materials of a line and the part each contractor did', async () => {
    const withMaterials = {
      ...UPDATE,
      lines: [
        {
          ...line(1),
          performer: { kind: 'contractor', contractorName: 'Contractor A', scope: 'Install' },
          materials: [
            {
              id: '66666666-6666-4666-8666-666666666666',
              name: 'ABF 8',
              unit: 'm',
              kind: 'cable',
              specs: {},
              main: 'Cables',
              quantity: '70',
              details: {
                drumStart: '2000',
                drumEnd: '2070',
                bundleNo: 1,
                tubeColour: 'Red',
                address: null,
              },
              versions: [],
            },
          ],
        },
        { ...line(2), materialsMissing: true },
      ],
    } as unknown as UpdateListItem;
    await setup(async () => ({ lines: [] }), [withMaterials]);
    expect(await screen.findByText(/Contractor A — Install/)).toBeTruthy();
    expect(screen.getByText('ABF 8')).toBeTruthy();
    expect(screen.getByText('\u206670\u2069 \u2068m\u2069')).toBeTruthy();
    expect(screen.getByText('الدرام: من 2000 إلى 2070 (الفرق 70)')).toBeTruthy();
    expect(screen.getByText('رقم الباندل: 1')).toBeTruthy();
    expect(screen.getByText('لون الأنبوب: Red')).toBeTruthy();
    expect(screen.getByTestId('review-line-2-materials-missing')).toBeTruthy();
  });

  it('shows the photos of an update when asked, one still uploading', async () => {
    const PH1 = '77777777-7777-4777-8777-777777777777';
    const PH2 = '88888888-8888-4888-8888-888888888888';
    const withPhotos = {
      ...UPDATE,
      photos: [
        { photoId: PH1, requirementKey: 'general', stored: true },
        { photoId: PH2, requirementKey: 'general', stored: false },
      ],
    } as unknown as UpdateListItem;
    const api = await setup(async () => ({ lines: [] }), [withPhotos]);
    await fireEvent.press(await screen.findByTestId(`review-photos-${U1}`));
    expect(await screen.findByTestId(`review-photo-${PH1}`)).toBeTruthy();
    expect(api.photo).toHaveBeenCalledWith(P1, PH1);
    expect(api.photo).toHaveBeenCalledTimes(1);
    expect(screen.getByText('جارٍ رفع صورة 2')).toBeTruthy();
  });

  it('says there are no photos', async () => {
    await setup(async () => ({ lines: [] }), [{ ...UPDATE, photos: [] } as UpdateListItem]);
    expect(await screen.findByText('لا توجد صور')).toBeTruthy();
  });

  // ADR-092 (user test item 12): a corrected line came back looking like a new one.
  it('marks a corrected line with the quantity before and after, the reason and the note', async () => {
    const corrected = {
      ...UPDATE,
      lines: [
        {
          ...line(1),
          quantity: '70',
          review: {
            ...line(1).review,
            quantity: '68',
            recordedQuantity: '70',
            decisionCount: 1,
            correctionCount: 1,
            decisions: [
              {
                decisionNo: 1,
                decision: 'return',
                reason: 'measure again',
                decidedByName: 'QC',
                decidedAt: '2026-12-23T10:00:00+02:00',
              },
            ],
            corrections: [
              {
                correctionNo: 1,
                quantityBefore: '70',
                quantityAfter: '68',
                note: 'measured on site',
                correctedByName: 'Sami',
                correctedAt: '2026-12-23T11:00:00+02:00',
              },
            ],
          },
        },
      ],
    } as unknown as UpdateListItem;
    await setup(async () => ({ lines: [] }), [corrected]);
    expect(
      await screen.findByText(
        'صحّح Sami الكمية من \u206670\u2069 إلى \u206668\u2069 \u2068m\u2069',
      ),
    ).toBeTruthy();
    expect(screen.getByText('سبب الإرجاع: measure again')).toBeTruthy();
    expect(screen.getByText('ملاحظة التصحيح: measured on site')).toBeTruthy();
    expect(screen.getByText(/الكمية: \u206668\u2069/)).toBeTruthy();
  });
});
