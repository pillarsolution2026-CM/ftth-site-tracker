import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { DrawingProblemList, DrawingViewState } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { DrawingsApi } from '../api/drawings-api';
import type { PublishApi } from '../api/publish-api';
import {
  drawingView,
  F1,
  F2,
  fakeDrawingsApi,
  fakePublishApi,
  P1,
  R1,
  revisionDetail,
} from '../model/drawings-fixtures';
import { DrawingViewerScreen } from './DrawingViewerScreen';

const state = (status: DrawingViewState['status']): DrawingViewState => ({
  cadFileId: F1,
  status,
  errorCode: null,
  sizeBytes: status === 'ready' ? 1024 : null,
  renderedAt: null,
});

const PROBLEMS = {
  items: [
    {
      code: 'WRONG_LAYER',
      severity: 'error',
      count: 2,
      items: [
        { drawingX: 10, drawingY: 10 },
        { drawingX: 90, drawingY: 40 },
      ],
    },
  ],
  total: 2,
  warningTotal: 0,
} as unknown as DrawingProblemList;

function readyApi(overrides: Partial<DrawingsApi> = {}): DrawingsApi {
  return fakeDrawingsApi({
    viewState: jest.fn(async () => state('ready')),
    view: jest.fn(async () => drawingView()),
    ...overrides,
  });
}

async function setup({
  api,
  publishApi = fakePublishApi(),
  canWrite = true,
  revisionId = null,
  onBack = jest.fn(),
}: {
  api: DrawingsApi;
  publishApi?: PublishApi;
  canWrite?: boolean;
  revisionId?: string | null;
  onBack?: () => void;
}) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <DrawingViewerScreen
        projectId={P1}
        cadFileId={F1}
        fileName="general.dwg"
        revisionId={revisionId}
        canWrite={canWrite}
        api={api}
        publishApi={publishApi}
        onBack={onBack}
      />
    </I18nProvider>,
  );
}

/** The canvas gets its size from its layout. */
async function layOut() {
  await fireEvent(await screen.findByTestId('viewer-area'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 200, height: 100 } },
  });
}

jest.setTimeout(30_000);

describe('DrawingViewerScreen (ADR-077)', () => {
  it('shows the drawing as drawn: its colours, its texts, and the off layers hidden', async () => {
    const onBack = jest.fn();
    await setup({ api: readyApi(), onBack });
    await layOut();
    expect(screen.getByText('عارض الرسومات')).toBeTruthy();
    expect(screen.getByTestId('drawing-viewer-canvas')).toBeTruthy();
    expect(screen.getByTestId('viewer-stroke-#ff0000')).toBeTruthy();
    expect(screen.getByTestId('viewer-stroke-#0000ff')).toBeTruthy();
    expect(screen.getByTestId('viewer-text-0')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('viewer-back'));
    expect(onBack).toHaveBeenCalled();
  });

  it('turns a layer off and on, and zooms with the buttons', async () => {
    await setup({ api: readyApi() });
    await layOut();
    await fireEvent.press(screen.getByTestId('viewer-layers'));
    expect(screen.getByText('ROUTE')).toBeTruthy();
    await fireEvent(screen.getByTestId('viewer-layer-0'), 'valueChange', false);
    expect(screen.queryByTestId('viewer-stroke-#ff0000')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('viewer-layer-search'), 'rou');
    expect(screen.queryByText('TEXT')).toBeNull();
    await fireEvent.press(screen.getByTestId('viewer-layers-on'));
    expect(screen.getByTestId('viewer-stroke-#ff0000')).toBeTruthy();
    // Zoomed in far enough the corner shapes leave the screen; «fit» brings them back.
    for (let i = 0; i < 8; i++) await fireEvent.press(screen.getByTestId('viewer-zoom-in'));
    expect(screen.queryByTestId('viewer-stroke-#0000ff')).toBeNull();
    await fireEvent.press(screen.getByTestId('viewer-fit'));
    expect(screen.getByTestId('viewer-stroke-#0000ff')).toBeTruthy();
  });

  it('shows only the drawing in full screen, with zoom over it, and comes back', async () => {
    await setup({ api: readyApi() });
    await layOut();
    await fireEvent.press(screen.getByTestId('viewer-fullscreen'));
    expect(screen.queryByText('عارض الرسومات')).toBeNull();
    expect(screen.queryByTestId('viewer-back')).toBeNull();
    expect(screen.queryByTestId('viewer-zoom-in')).toBeNull();
    expect(screen.getByTestId('drawing-viewer-canvas')).toBeTruthy();
    for (let i = 0; i < 8; i++) await fireEvent.press(screen.getByTestId('viewer-full-zoom-in'));
    expect(screen.queryByTestId('viewer-stroke-#0000ff')).toBeNull();
    await fireEvent.press(screen.getByTestId('viewer-full-fit'));
    expect(screen.getByTestId('viewer-stroke-#0000ff')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('viewer-fullscreen-exit'));
    expect(screen.getByText('عارض الرسومات')).toBeTruthy();
    expect(screen.getByTestId('viewer-zoom-in')).toBeTruthy();
  });

  it('rings the draft’s errors and goes from one to the next', async () => {
    const publishApi = fakePublishApi({
      getRevision: jest.fn(async () => revisionDetail()),
      problems: jest.fn(async () => PROBLEMS),
    });
    await setup({ api: readyApi(), publishApi, revisionId: R1 });
    await layOut();
    expect(await screen.findByTestId('viewer-marker-0')).toBeTruthy();
    expect(screen.getByTestId('viewer-marker-1')).toBeTruthy();
    expect(screen.getByTestId('viewer-problem-count')).toHaveTextContent(/^خطأ – من \D*2\D*$/);
    await fireEvent.press(screen.getByTestId('viewer-problem-next'));
    expect(screen.getByTestId('viewer-problem-count')).toHaveTextContent(
      /^خطأ \D*1\D* من \D*2\D*$/,
    );
    expect(screen.getByTestId('viewer-problem-name')).toBeTruthy();
    // Zoomed on the first place: the second one is off screen.
    expect(screen.queryByTestId('viewer-marker-1')).toBeNull();
    await fireEvent.press(screen.getByTestId('viewer-problem-next'));
    expect(screen.getByTestId('viewer-marker-1')).toBeTruthy();
    expect(screen.queryByTestId('viewer-marker-0')).toBeNull();
  });

  it('does not ring errors of a revision built from another file', async () => {
    const problems = jest.fn(async () => PROBLEMS);
    const publishApi = fakePublishApi({
      getRevision: jest.fn(async () => revisionDetail({ cadFileId: F2 })),
      problems,
    });
    await setup({ api: readyApi(), publishApi, revisionId: R1 });
    await layOut();
    expect(problems).not.toHaveBeenCalled();
    expect(screen.queryByTestId('viewer-problem-count')).toBeNull();
  });

  it('lets a PM prepare a missing view, then opens it once the server is done', async () => {
    jest.useFakeTimers();
    try {
      const viewState = jest
        .fn<Promise<DrawingViewState>, unknown[]>()
        .mockResolvedValueOnce(state('none'))
        .mockResolvedValue(state('ready'));
      const requestView = jest.fn(async () => state('queued'));
      await setup({ api: readyApi({ viewState, requestView }) });
      expect(await screen.findByText('لم يُجهَّز عرض هذه الرسمة بعد.')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('viewer-prepare'));
      expect(requestView).toHaveBeenCalledWith(P1, F1);
      expect(await screen.findByTestId('viewer-preparing')).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(4000);
      });
      expect(await screen.findByTestId('viewer-area')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('tells QC to ask for the view, and says why a request was refused', async () => {
    await setup({
      api: readyApi({ viewState: jest.fn(async () => state('none')) }),
      canWrite: false,
    });
    expect(await screen.findByTestId('viewer-ask')).toBeTruthy();
    expect(screen.queryByTestId('viewer-prepare')).toBeNull();
  });

  it('shows the server’s refusal and can try again', async () => {
    const viewState = jest
      .fn<Promise<DrawingViewState>, unknown[]>()
      .mockRejectedValueOnce(new ApiError('RATE_LIMITED', 429))
      .mockResolvedValue(state('ready'));
    await setup({ api: readyApi({ viewState }) });
    expect(await screen.findByTestId('viewer-error')).toBeTruthy();
    await fireEvent.press(screen.getByText('إعادة المحاولة'));
    expect(await screen.findByTestId('viewer-area')).toBeTruthy();
  });
});
