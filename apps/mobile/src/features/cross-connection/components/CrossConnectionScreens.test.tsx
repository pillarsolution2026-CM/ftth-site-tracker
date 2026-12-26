import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { CrossConnectionApi } from '../api/cross-connection-api';
import {
  LIST,
  P1,
  SITE_A,
  SITE_B,
  fakeCrossConnectionApi,
  sheetValues,
} from '../model/test-fixtures';
import { CabinetSheetScreen } from './CabinetSheetScreen';
import { CrossConnectionScreen } from './CrossConnectionScreen';

const wrap = (node: React.ReactNode) => (
  <I18nProvider storage={new InMemoryLocaleStorage()}>{node}</I18nProvider>
);

describe('CrossConnectionScreen (user test item 8)', () => {
  it('lists the cabinets by site with what is missing, and opens one', async () => {
    const onOpenCabinet = jest.fn();
    const api = fakeCrossConnectionApi();
    await render(
      wrap(
        <CrossConnectionScreen
          projectId={P1}
          api={api}
          onBack={jest.fn()}
          onOpenCabinet={onOpenCabinet}
        />,
      ),
    );
    expect(await screen.findByText('Site one')).toBeTruthy();
    expect(screen.getByText('Site two')).toBeTruthy();
    const first = screen.getByTestId(`cc-cabinet-${SITE_A}-CAB 1/x`);
    expect(within(first).getByText('CAB-1')).toBeTruthy();
    expect(within(first).getByText('2 بوكس')).toBeTruthy();
    expect(within(first).getByText('2 ناقص')).toBeTruthy();
    expect(within(screen.getByTestId(`cc-cabinet-${SITE_B}-CAB-2`)).getByText('كامل')).toBeTruthy();
    expect(screen.getByText(/ملف الإكسيل يُنزَّل من الويب/)).toBeTruthy();
    await fireEvent.press(first);
    expect(onOpenCabinet).toHaveBeenCalledWith(LIST.cabinets[0]);
    expect(api.list).toHaveBeenCalledWith(P1);
  });

  it('says when no secondary drawing is published', async () => {
    const api = fakeCrossConnectionApi({ list: jest.fn(async () => ({ cabinets: [] })) });
    await render(
      wrap(
        <CrossConnectionScreen
          projectId={P1}
          api={api}
          onBack={jest.fn()}
          onOpenCabinet={jest.fn()}
        />,
      ),
    );
    expect(await screen.findByTestId('cc-empty')).toBeTruthy();
  });

  it('shows why the read failed and reads again on retry', async () => {
    const list = jest
      .fn<ReturnType<CrossConnectionApi['list']>, []>()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(LIST);
    const api = fakeCrossConnectionApi({ list });
    await render(
      wrap(
        <CrossConnectionScreen
          projectId={P1}
          api={api}
          onBack={jest.fn()}
          onOpenCabinet={jest.fn()}
        />,
      ),
    );
    expect(await screen.findByText('تعذّر الاتصال بالخادم، تحقق من الشبكة')).toBeTruthy();
    await fireEvent.press(screen.getByText('إعادة المحاولة'));
    expect(await screen.findByText('CAB-1')).toBeTruthy();
  });
});

async function openCabinet(api: CrossConnectionApi, cabinetKey = 'CAB 1/x', siteId = SITE_A) {
  await render(
    wrap(
      <CabinetSheetScreen
        projectId={P1}
        siteId={siteId}
        cabinetKey={cabinetKey}
        api={api}
        onBack={jest.fn()}
      />,
    ),
  );
}

describe('CabinetSheetScreen (user test item 8, ADR-089)', () => {
  it('opens on what is missing, with the reason and the reviewer comment', async () => {
    const api = fakeCrossConnectionApi();
    await openCabinet(api);
    expect(await screen.findByText('شيت الكابينة \u2066CAB-1\u2069')).toBeTruthy();
    expect(api.sheet).toHaveBeenCalledWith(P1, SITE_A, 'CAB 1/x');
    expect(screen.getByTestId('cc-tab-missing').props.accessibilityState).toMatchObject({
      selected: true,
    });
    const cards = screen.getAllByTestId('cc-missing');
    expect(cards).toHaveLength(2);
    const [cabinetCard, boxCard] = cards;
    if (!cabinetCard || !boxCard) throw new Error('fixture');
    expect(within(cabinetCard).getByText('الكابينة')).toBeTruthy();
    expect(within(boxCard).getByText('Box 2 (CAB-1/2)')).toBeTruthy();
    expect(within(boxCard).getByText('wrong capacity')).toBeTruthy();
    expect(within(boxCard).getByText('2026-12-20')).toBeTruthy();
  });

  it('keeps a code made of digits in its own order inside the Arabic title', async () => {
    const api = fakeCrossConnectionApi({
      sheet: jest.fn(async () => sheetValues({ cabinetKey: '1-4', cabinetName: '1-4' })),
    });
    await openCabinet(api, '1-4');
    // Left-to-right isolate: «1-4» would read «4-1» after Arabic text (staging, 2026-12-25).
    expect(await screen.findByText('شيت الكابينة \u20661-4\u2069')).toBeTruthy();
  });

  it('shows the cabinet values and the boxes in three views', async () => {
    await openCabinet(fakeCrossConnectionApi());
    await fireEvent.press(await screen.findByTestId('cc-tab-values'));
    const feeder = screen.getByTestId('cc-cabinet-group-feeder');
    expect(within(feeder).getByText('كابل التغذية')).toBeTruthy();
    expect(within(feeder).getByText('950')).toBeTruthy();
    // An empty value reads «—», heard as «فارغ».
    expect(
      within(screen.getByTestId('cc-cabinet-group-feederBundle')).getAllByLabelText('فارغ'),
    ).toHaveLength(5);

    const box1 = () => screen.getByTestId('cc-box-f-1');
    expect(within(box1()).getByText('ODF2/C1')).toBeTruthy();
    expect(within(box1()).getByText('1-4')).toBeTruthy();
    expect(within(screen.getByTestId('cc-box-f-2')).getAllByLabelText('فارغ')).toHaveLength(3);

    await fireEvent.press(screen.getByTestId('cc-view-box'));
    expect(within(box1()).getByText('8 core + splitter 1:4')).toBeTruthy();
    expect(within(box1()).getByText('30.044420')).toBeTruthy();
    expect(within(box1()).queryByText('ODF2/C1')).toBeNull();

    await fireEvent.press(screen.getByTestId('cc-view-cable'));
    expect(within(box1()).getByText('أزرق')).toBeTruthy();
    expect(within(box1()).getByText('1×12way 7/3.5')).toBeTruthy();
  });

  it('opens a complete cabinet on its values', async () => {
    const api = fakeCrossConnectionApi({
      sheet: jest.fn(async () =>
        sheetValues({ siteId: SITE_B, cabinetKey: 'CAB-2', cabinetName: 'CAB-2', missingCount: 0 }),
      ),
    });
    await openCabinet(api, 'CAB-2', SITE_B);
    expect(await screen.findByTestId('cc-cabinet-group-inside')).toBeTruthy();
    expect(screen.getByTestId('cc-missing-count')).toBeTruthy();
    expect(screen.getByText('كامل')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cc-tab-missing'));
    expect(screen.getByText('لا يوجد ناقص في هذه الكابينة.')).toBeTruthy();
  });

  it('says when the drawing has no boxes for the cabinet', async () => {
    const [first] = LIST.cabinets;
    if (!first) throw new Error('fixture');
    const api = fakeCrossConnectionApi({
      list: jest.fn(async () => ({ cabinets: [{ ...first, missing: [] }] })),
      sheet: jest.fn(async () => sheetValues({ boxes: [] })),
    });
    await openCabinet(api);
    expect(await screen.findByText('لا توجد بوكسات في الرسمة لهذه الكابينة.')).toBeTruthy();
    expect(screen.queryByTestId('cc-views')).toBeNull();
  });

  it('shows a cabinet that is not found, and reads again on retry', async () => {
    const sheet = jest
      .fn<ReturnType<CrossConnectionApi['sheet']>, [string, string, string]>()
      .mockRejectedValueOnce(new ApiError('NOT_FOUND', 404))
      .mockResolvedValueOnce(sheetValues());
    await openCabinet(fakeCrossConnectionApi({ sheet }));
    expect(await screen.findByText('العنصر غير موجود')).toBeTruthy();
    await fireEvent.press(screen.getByText('إعادة المحاولة'));
    await waitFor(() => expect(screen.getByText('شيت الكابينة \u2066CAB-1\u2069')).toBeTruthy());
  });
});
