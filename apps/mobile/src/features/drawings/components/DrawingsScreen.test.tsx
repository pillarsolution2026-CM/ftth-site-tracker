import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { SiteDrawingsResponse } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { PickerUnavailableError } from '../../../shared/device/pick-file';
import { ApiError } from '../../auth/api/api-client';
import type { DrawingsApi } from '../api/drawings-api';
import type { MappingApi } from '../api/mapping-api';
import type { PublishApi } from '../api/publish-api';
import {
  D1,
  D2,
  F1,
  F2,
  P1,
  SITE1,
  SITE2,
  R1,
  drawing,
  drawingView,
  fakeDrawingsApi,
  fakeMappingApi,
  mappingView,
  savedMapping,
  fakePublishApi,
  readiness,
  revisionDetail,
  fileDetail,
  fileSummary,
} from '../model/drawings-fixtures';
import { DrawingsScreen } from './DrawingsScreen';

const DATA: SiteDrawingsResponse = {
  sites: [
    { siteId: SITE1, name: 'Site A', drawings: [drawing()] },
    { siteId: SITE2, name: 'Site B', drawings: [] },
  ],
  unassigned: [],
};

const PICKED = { name: 'b.dxf', size: 2048, mimeType: 'image/vnd.dxf', uri: 'file:///b.dxf' };

function api(overrides: Partial<DrawingsApi> = {}): DrawingsApi {
  return fakeDrawingsApi({
    siteDrawings: jest.fn(async () => DATA),
    listFiles: jest.fn(async () => ({ items: [fileSummary()] })),
    ...overrides,
  });
}

async function setup(
  drawingsApi: DrawingsApi,
  canWrite: boolean,
  pick = jest.fn(),
  publishApi: PublishApi = fakePublishApi(),
  mappingApi: MappingApi = fakeMappingApi(),
) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <DrawingsScreen
        projectId={P1}
        canWrite={canWrite}
        api={drawingsApi}
        publishApi={publishApi}
        mappingApi={mappingApi}
        onBack={jest.fn()}
        pick={pick}
      />
    </I18nProvider>,
  );
}

jest.setTimeout(30_000);

describe('DrawingsScreen (ADR-074 parts 5-A, 5-B, 5-C1)', () => {
  it('opens a processed drawing in «عارض الرسومات» and comes back (ADR-077)', async () => {
    const drawingsApi = api({
      viewState: jest.fn(async () => ({
        cadFileId: F1,
        status: 'ready' as const,
        errorCode: null,
        sizeBytes: 1024,
        renderedAt: null,
      })),
      view: jest.fn(async () => drawingView()),
    });
    await setup(drawingsApi, false);
    await fireEvent.press(await screen.findByTestId(`drawing-more-${D1}`));
    await fireEvent.press(await screen.findByTestId(`drawing-view-${D1}`));
    expect(await screen.findByTestId('viewer-area')).toBeTruthy();
    expect(drawingsApi.view).toHaveBeenCalledWith(P1, F1);
    await fireEvent.press(screen.getByTestId('viewer-back'));
    expect(await screen.findByText('Site A')).toBeTruthy();
  });

  it('has no «افتح الرسمة» while the server is still reading the file', async () => {
    await setup(
      api({ listFiles: jest.fn(async () => ({ items: [fileSummary({ status: 'processing' })] })) }),
      true,
    );
    expect(await screen.findByText('Site A')).toBeTruthy();
    expect(screen.queryByTestId(`drawing-view-${D1}`)).toBeNull();
  });

  it('a PM uploads a new Secondary picked from the phone', async () => {
    const upload = jest.fn(async () => fileSummary({ id: F2 }));
    const drawingsApi = api({ upload });
    const pick = jest.fn(async () => ({ file: PICKED }));
    await setup(drawingsApi, true, pick);
    expect(await screen.findByText('Site A')).toBeTruthy();
    expect(screen.getByTestId(`site-step-${SITE1}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`drawings-upload-${SITE1}`));
    // The site has its General: only a new Secondary or a version of it.
    await fireEvent.press(screen.getByTestId('upload-target-box'));
    expect(screen.queryByTestId('upload-target-option-new-general')).toBeNull();
    await fireEvent.press(screen.getByTestId('upload-target-option-new-secondary'));
    await fireEvent.press(screen.getByTestId('upload-pick'));
    await waitFor(() => expect(pick).toHaveBeenCalledWith(['dwg', 'dxf']));
    await fireEvent.press(screen.getByTestId('upload-send'));
    await waitFor(() =>
      expect(upload).toHaveBeenCalledWith(
        P1,
        { siteId: SITE1, kind: 'secondary', target: 'new_drawing' },
        PICKED,
      ),
    );
    await waitFor(() => expect(drawingsApi.siteDrawings).toHaveBeenCalledTimes(2));
  });

  it('a new version keeps its drawing, and a refusal is shown in words', async () => {
    const upload = jest.fn(async () => {
      throw new ApiError('CONFLICT', 409, 'x', { reason: 'DRAWING_UNASSIGNED', drawingId: D1 });
    });
    await setup(
      api({ upload }),
      true,
      jest.fn(async () => ({ file: PICKED })),
    );
    await fireEvent.press(await screen.findByTestId(`drawings-upload-${SITE1}`));
    await fireEvent.press(screen.getByTestId('upload-target-box'));
    await fireEvent.press(screen.getByTestId(`upload-target-option-${D1}`));
    await fireEvent.press(screen.getByTestId('upload-pick'));
    await fireEvent.press(await screen.findByTestId('upload-send'));
    await waitFor(() =>
      expect(upload).toHaveBeenCalledWith(
        P1,
        { siteId: SITE1, kind: 'general', target: 'new_version', drawingId: D1 },
        PICKED,
      ),
    );
    expect(
      await screen.findByText('هذه الرسمة غير مربوطة بموقع بعد. اربطها بموقع أولًا ثم ارفع.'),
    ).toBeTruthy();
  });

  it('says when the file is not a drawing, or the app is too old to pick', async () => {
    const pick = jest
      .fn()
      .mockResolvedValueOnce({ wrongType: 'photo.jpg' })
      .mockRejectedValueOnce(new PickerUnavailableError());
    await setup(api(), true, pick);
    await fireEvent.press(await screen.findByTestId(`drawings-upload-${SITE2}`));
    await fireEvent.press(screen.getByTestId('upload-pick'));
    expect((await screen.findByTestId('upload-message')).props.children).toContain('photo.jpg');
    await fireEvent.press(screen.getByTestId('upload-pick'));
    expect(
      await screen.findByText('هذه النسخة من التطبيق لا تستطيع اختيار ملف. نزّل آخر نسخة APK.'),
    ).toBeTruthy();
    expect(screen.getByTestId('upload-send').props.accessibilityState?.disabled).toBe(true);
  });

  it('QC reads the result of a file but cannot upload, reprocess or withdraw', async () => {
    const getFile = jest.fn(async () =>
      fileDetail({
        warnings: [{ code: 'UNSUPPORTED_ENTITY', count: 2, params: { entityType: 'HATCH' } }],
      }),
    );
    await setup(
      api({ getFile }),
      false,
      jest.fn(),
      fakePublishApi(),
      fakeMappingApi({ getMapping: jest.fn(async () => mappingView()) }),
    );
    await fireEvent.press(await screen.findByTestId(`drawing-more-${D1}`));
    expect(screen.queryByTestId(`drawings-upload-${SITE1}`)).toBeNull();
    expect(screen.queryByTestId(`drawing-withdraw-${D1}`)).toBeNull();
    await fireEvent.press(screen.getByTestId(`drawing-mapping-${D1}`));
    // «نتيجة القراءة» is folded under the layers, and the converter's log is never offered.
    await fireEvent.press(await screen.findByTestId('mapping-read-toggle'));
    expect(await screen.findByText(/تم تخطي نوع كيان غير مدعوم: HATCH/)).toBeTruthy();
    expect(screen.queryByTestId(`cad-reprocess-${F1}`)).toBeNull();
    expect(screen.queryByTestId(`cad-log-${F1}`)).toBeNull();
  });

  it('shows why a file failed, and reprocesses it', async () => {
    const reprocess = jest.fn(async () => fileSummary({ status: 'queued' }));
    const getFile = jest.fn(async () =>
      fileDetail({ status: 'failed', errorCode: 'DXF_UNREADABLE', counts: null }),
    );
    await setup(
      api({
        getFile,
        reprocess,
        listFiles: jest.fn(async () => ({ items: [fileSummary({ status: 'failed' })] })),
      }),
      true,
    );
    expect(await screen.findByText('تعذّرت قراءة ملف DXF')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`cad-reprocess-${F1}`));
    await waitFor(() => expect(reprocess).toHaveBeenCalledWith(P1, F1));
  });

  it('withdraws an unpublished drawing after the confirm, and words a refusal', async () => {
    const withdraw = jest.fn(async () => {
      throw new ApiError('CONFLICT', 409, 'x', { reason: 'DRAWING_PUBLISHED' });
    });
    await setup(api({ withdraw }), true);
    await fireEvent.press(await screen.findByTestId(`drawing-more-${D1}`));
    await fireEvent.press(await screen.findByTestId(`drawing-withdraw-${D1}`));
    await fireEvent.press(screen.getByTestId(`drawing-withdraw-yes-${D1}`));
    await waitFor(() => expect(withdraw).toHaveBeenCalledWith(P1, D1));
    expect(await screen.findByText('لا يمكن سحب هذه الرسمة لأنها نُشرت من قبل.')).toBeTruthy();
  });

  it('links a drawing from before sites to a site', async () => {
    const assignSite = jest.fn(async () => null);
    const old = drawing({
      id: D2,
      siteId: null,
      siteName: null,
      kind: 'secondary',
      currentFileId: null,
    });
    await setup(
      api({
        siteDrawings: jest.fn(async () => ({ ...DATA, unassigned: [old] })),
        assignSite,
      }),
      true,
    );
    await fireEvent.press(await screen.findByTestId(`link-site-${D2}-box`));
    await fireEvent.press(screen.getByTestId(`link-site-${D2}-option-${SITE2}`));
    await fireEvent.press(screen.getByTestId(`link-yes-${D2}`));
    await waitFor(() => expect(assignSite).toHaveBeenCalledWith(P1, D2, SITE2));
  });

  it('reads the site checklist and publishes after the open-items acknowledgement', async () => {
    const publish = jest.fn(async () => revisionDetail({ status: 'published', revNo: 2 }));
    const siteReadiness = jest.fn(async () => readiness({ needsAcknowledgement: true }));
    const drawingsApi = api();
    await setup(drawingsApi, true, jest.fn(), fakePublishApi({ siteReadiness, publish }));
    await screen.findByTestId(`publish-${SITE1}`);
    expect(await screen.findByTestId(`publish-summary-${SITE1}`)).toHaveTextContent(/جاهز للنشر/);
    expect(screen.getByTestId(`publish-done-toggle-${SITE1}`)).toBeTruthy();
    expect(screen.getByTestId(`publish-yes-${SITE1}`).props.accessibilityState?.disabled).toBe(
      true,
    );
    await fireEvent(screen.getByTestId(`publish-ack-${SITE1}`), 'valueChange', true);
    await fireEvent.press(screen.getByTestId(`publish-yes-${SITE1}`));
    await waitFor(() => expect(publish).toHaveBeenCalledWith(P1, R1, true));
    await waitFor(() => expect(drawingsApi.siteDrawings).toHaveBeenCalledTimes(2));
  });

  it('after «نشر الموقع» the open review says «منشورة» and the page says it was published (item 45)', async () => {
    let published = false;
    const publish = jest.fn(async () => {
      published = true;
      return revisionDetail({ status: 'published', revNo: 2 });
    });
    const getRevision = jest.fn(async () =>
      revisionDetail(published ? { status: 'published', revNo: 2 } : {}),
    );
    const drawingsApi = api({
      siteDrawings: jest.fn(async () => ({
        ...DATA,
        sites: [
          {
            siteId: SITE1,
            name: 'Site A',
            drawings: [
              published
                ? drawing({
                    latestPublished: { id: R1, revNo: 2, publishedAt: '2026-12-26T10:00:00.000Z' },
                  })
                : drawing({ openRevision: { id: R1, status: 'draft' as const } }),
            ],
          },
        ],
      })),
    });
    await setup(
      drawingsApi,
      true,
      jest.fn(),
      fakePublishApi({
        siteReadiness: jest.fn(async () => readiness()),
        publish,
        getRevision,
        problems: jest.fn(async () => ({ items: [], total: 0 }) as never),
      }),
    );
    await fireEvent.press(await screen.findByTestId(`drawing-more-${D1}`));
    await fireEvent.press(await screen.findByTestId(`drawing-revision-${D1}`));
    expect(await screen.findByText('مسودة لم تُنشر')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId(`publish-yes-${SITE1}`));
    await waitFor(() => expect(publish).toHaveBeenCalled());
    expect(await screen.findByText('منشورة')).toBeTruthy();
    expect(screen.queryByText('مسودة لم تُنشر')).toBeNull();
    expect(screen.getByTestId('drawings-success')).toHaveTextContent(
      'تم نشر الموقع. سيراه المشرفون فور فتح التطبيق',
      { exact: false },
    );
  });

  it('a refused publish shows its reason with the figures', async () => {
    const publish = jest.fn(async () => {
      throw new ApiError('CONFLICT', 409, 'x', {
        reason: 'PROBLEMS_OPEN',
        drawingKind: 'general',
        drawingId: D1,
        ordinal: 1,
        problemCount: 4,
      });
    });
    await setup(
      api(),
      true,
      jest.fn(),
      fakePublishApi({ siteReadiness: jest.fn(async () => readiness()), publish }),
    );
    await screen.findByTestId(`publish-${SITE1}`);
    await fireEvent.press(await screen.findByTestId(`publish-yes-${SITE1}`));
    expect((await screen.findByTestId(`publish-message-${SITE1}`)).props.children).toMatch(/4/);
  });

  it('QC reads a locked checklist without a publish button', async () => {
    const locked = readiness({
      canPublish: false,
      checks: readiness().checks.map((check) =>
        check.key === 'no_problems' ? { ...check, ok: false, count: 2 } : check,
      ),
    });
    await setup(
      api(),
      false,
      jest.fn(),
      fakePublishApi({ siteReadiness: jest.fn(async () => locked) }),
    );
    await screen.findByTestId(`publish-${SITE1}`);
    expect(await screen.findByText(/غير جاهز للنشر بعد/)).toBeTruthy();
    expect(screen.getByTestId('check-no_problems')).toHaveTextContent(/توجد أخطاء في الرسمة/);
    expect(screen.getByTestId('check-no_problems')).toHaveTextContent(/2/);
    // The done checks are folded into one line, and no count is ever empty.
    expect(screen.queryByText(/\(\s*\)/)).toBeNull();
    expect(screen.queryByTestId(`publish-yes-${SITE1}`)).toBeNull();
  });

  it('opens a draft revision with its errors, and discards it after the confirm', async () => {
    const discard = jest.fn(async () => revisionDetail({ status: 'discarded' }));
    const publishApi = fakePublishApi({
      getRevision: jest.fn(async () => revisionDetail()),
      problems: jest.fn(async () => ({
        items: [{ code: 'ROUTE_SPLIT' as const, severity: 'error' as const, count: 2, items: [] }],
        total: 2,
        warningTotal: 0,
      })),
      discard,
    });
    await setup(
      api({
        siteDrawings: jest.fn(async () => ({
          ...DATA,
          sites: [
            {
              siteId: SITE1,
              name: 'Site A',
              drawings: [drawing({ openRevision: { id: R1, status: 'draft' as const } })],
            },
          ],
        })),
      }),
      true,
      jest.fn(),
      publishApi,
    );
    await fireEvent.press(await screen.findByTestId(`drawing-more-${D1}`));
    await fireEvent.press(await screen.findByTestId(`drawing-revision-${D1}`));
    expect(await screen.findByText(/خطوط مسار مقطوعة/)).toBeTruthy();
    expect(screen.getByText(/طول المسارات \(م\): \W?120\.500/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`revision-discard-${R1}`));
    await fireEvent.press(screen.getByTestId(`revision-discard-yes-${R1}`));
    await waitFor(() => expect(discard).toHaveBeenCalledWith(P1, R1));
  });

  it('maps a file: a cabinet layer needs its role, then save and build', async () => {
    const saveMapping = jest.fn(async () => savedMapping({ version: 1 }));
    const build = jest.fn(async () => ({}) as never);
    const drawingsApi = api();
    const mappingApi = fakeMappingApi({
      getMapping: jest.fn(async () => mappingView()),
      saveMapping,
      build,
    });
    await setup(drawingsApi, true, jest.fn(), fakePublishApi(), mappingApi);
    await fireEvent.press(await screen.findByTestId(`drawing-more-${D1}`));
    await fireEvent.press(await screen.findByTestId(`drawing-mapping-${D1}`));
    await fireEvent.press(await screen.findByTestId('mapping-layers-toggle'));
    expect(await screen.findByTestId('layer-ROUTE-12W')).toBeTruthy();
    // An empty layer is hidden until asked for.
    expect(screen.queryByTestId('layer-EMPTY')).toBeNull();
    await fireEvent.press(screen.getByTestId('layer-edit-CAB'));
    await fireEvent.press(screen.getByTestId('layer-target-CAB-cabinet'));
    expect(screen.getByTestId('mapping-invalid')).toBeTruthy();
    expect(screen.getByTestId('mapping-save').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('layer-role-CAB-sub'));
    expect(screen.getByTestId('mapping-build').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('mapping-save'));
    await waitFor(() => expect(saveMapping).toHaveBeenCalled());
    const input = (saveMapping.mock.calls[0] as unknown[])[2] as {
      rules: { source: string; target: string; role?: string }[];
      crsEpsg: number;
      version: number | null;
    };
    expect(input.version).toBeNull();
    expect(input.crsEpsg).toBe(32636);
    expect(input.rules).toContainEqual({
      source: 'layer',
      layer: 'CAB',
      target: 'cabinet',
      role: 'sub',
    });
    // The block's suggestion is kept as on the web's first save.
    expect(input.rules).toContainEqual({ source: 'block', block: 'HH', target: 'hhi' });
    await fireEvent.press(await screen.findByTestId('mapping-build'));
    await waitFor(() => expect(build).toHaveBeenCalledWith(P1, F1, 1));
    await waitFor(() => expect(drawingsApi.siteDrawings).toHaveBeenCalledTimes(2));
  });

  it("rebuilds the drawing's draft, and offers a reload when the mapping moved on", async () => {
    const rebuild = jest.fn(async () => {
      throw new ApiError('CONFLICT', 409, 'x', { reason: 'MAPPING_VERSION_MISMATCH' });
    });
    const mappingApi = fakeMappingApi({
      getMapping: jest.fn(async () => mappingView({ mapping: savedMapping() })),
      rebuild,
    });
    await setup(
      api({
        siteDrawings: jest.fn(async () => ({
          ...DATA,
          sites: [
            {
              siteId: SITE1,
              name: 'Site A',
              drawings: [drawing({ openRevision: { id: R1, status: 'draft' as const } })],
            },
          ],
        })),
      }),
      true,
      jest.fn(),
      fakePublishApi(),
      mappingApi,
    );
    await fireEvent.press(await screen.findByTestId(`drawing-more-${D1}`));
    await fireEvent.press(await screen.findByTestId(`drawing-mapping-${D1}`));
    await fireEvent.press(await screen.findByTestId('mapping-build'));
    await waitFor(() => expect(rebuild).toHaveBeenCalledWith(P1, R1, 3));
    expect(await screen.findByText('إعادة التحميل')).toBeTruthy();
  });

  it('marks the site on step 1 with one next action, and judges nothing before a build', async () => {
    const siteReadiness = jest.fn(async () =>
      readiness({ siteRevisionIds: [], canPublish: false }),
    );
    await setup(api(), true, jest.fn(), fakePublishApi({ siteReadiness }));
    // Site A has its General only: the next action is to upload the missing Secondary.
    expect(await screen.findByTestId(`steps-${SITE1}-1-current`)).toBeTruthy();
    // The one next action is the button itself, said once.
    expect(screen.getByTestId(`drawings-upload-${SITE1}`)).toHaveTextContent(/ناقص رسمة/);
    expect(screen.queryByTestId(`site-next-${SITE1}`)).toBeNull();
    // The checklist is always there, and says to build first instead of empty «()» counts.
    expect(await screen.findByTestId(`publish-not-built-${SITE1}`)).toBeTruthy();
    expect(screen.queryByTestId('check-control_point')).toBeNull();
    expect(screen.queryByText(/\(\s*\)/)).toBeNull();
  });

  it('the layers list has a short hint and a button that hides and shows it', async () => {
    const mappingApi = fakeMappingApi({ getMapping: jest.fn(async () => mappingView()) });
    await setup(api(), true, jest.fn(), fakePublishApi(), mappingApi);
    await fireEvent.press(await screen.findByTestId(`drawing-more-${D1}`));
    await fireEvent.press(await screen.findByTestId(`drawing-mapping-${D1}`));
    // The list starts closed (owner, 2026-12-12): the screen opens short.
    expect(await screen.findByTestId('mapping-layers-toggle')).toHaveTextContent(/إظهار الطبقات/);
    expect(screen.queryByTestId('layer-ROUTE-12W')).toBeNull();
    expect(screen.getByTestId('step-progress')).toHaveTextContent(/خطوة 2 من 5/);
    await fireEvent.press(screen.getByTestId('mapping-layers-toggle'));
    expect(screen.getByTestId('layer-ROUTE-12W')).toBeTruthy();
    expect(screen.getByTestId('mapping-layers-hint')).toHaveTextContent(
      'مقترح من اسم الطبقة؛ لا يُحفظ إلا عند الضغط على حفظ',
    );
    await fireEvent.press(screen.getByTestId('mapping-layers-toggle'));
    expect(screen.queryByTestId('layer-ROUTE-12W')).toBeNull();
  });
});
