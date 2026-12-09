import type { AuthApi } from '../../auth/api/api-client';
import { createDrawingsApi } from './drawings-api';
import { D1, drawingView, F1, P1, SITE1 } from '../model/drawings-fixtures';

describe('createDrawingsApi (ADR-074 part 5-A)', () => {
  it('uses the web routes and methods', async () => {
    const call = jest.fn<Promise<unknown>, unknown[]>(async () => ({ log: 'x' }));
    const api = createDrawingsApi({
      call: call as unknown as AuthApi['call'],
      upload: jest.fn() as unknown as AuthApi['upload'],
    });
    await api.siteDrawings(P1);
    await api.listFiles(P1);
    await api.getFile(P1, F1);
    expect(await api.fileLog(P1, F1)).toBe('x');
    await api.reprocess(P1, F1);
    await api.assignSite(P1, D1, SITE1);
    await api.withdraw(P1, D1);
    expect(
      call.mock.calls.map((args) => [args[0], (args[2] as { method?: string })?.method]),
    ).toEqual([
      [`/projects/${P1}/site-drawings`, undefined],
      [`/projects/${P1}/cad-files`, undefined],
      [`/projects/${P1}/cad-files/${F1}`, undefined],
      [`/projects/${P1}/cad-files/${F1}/log`, undefined],
      [`/projects/${P1}/cad-files/${F1}/reprocess`, 'POST'],
      [`/projects/${P1}/site-drawings/${D1}/assign-site`, 'POST'],
      [`/projects/${P1}/site-drawings/${D1}/withdraw`, 'POST'],
    ]);
    expect(call.mock.calls[5]?.[2]).toEqual({ method: 'POST', body: { siteId: SITE1 } });
  });

  it('asks for the drawing view on the web routes and reads it (ADR-077)', async () => {
    const call = jest.fn<Promise<unknown>, unknown[]>(async () => null);
    const api = createDrawingsApi({
      call: call as unknown as AuthApi['call'],
      upload: jest.fn() as unknown as AuthApi['upload'],
    });
    await api.viewState(P1, F1);
    await api.requestView(P1, F1);
    await api.view(P1, F1);
    expect(
      call.mock.calls.map((args) => [args[0], (args[2] as { method?: string })?.method]),
    ).toEqual([
      [`/projects/${P1}/cad-files/${F1}/view/status`, undefined],
      [`/projects/${P1}/cad-files/${F1}/view`, 'POST'],
      [`/projects/${P1}/cad-files/${F1}/view`, undefined],
    ]);
    const reader = call.mock.calls[2]?.[1] as { parse(value: unknown): unknown };
    expect(reader.parse(drawingView())).toEqual(drawingView());
    expect(() => reader.parse({ version: 9 })).toThrow();
  });

  it('uploads the picked file with the site, kind and target in the query', async () => {
    const upload = jest.fn<Promise<unknown>, unknown[]>(async () => null);
    const api = createDrawingsApi({
      call: jest.fn() as unknown as AuthApi['call'],
      upload: upload as unknown as AuthApi['upload'],
    });
    const file = { name: 'a.dxf', size: 10, mimeType: 'image/vnd.dxf', uri: 'file:///a.dxf' };
    await api.upload(P1, { siteId: SITE1, kind: 'general', target: 'new_drawing' }, file);
    await api.upload(
      P1,
      { siteId: SITE1, kind: 'secondary', target: 'new_version', drawingId: D1 },
      file,
    );
    expect(upload.mock.calls[0]?.[0]).toBe(
      `/projects/${P1}/cad-files?siteId=${SITE1}&kind=general&target=new_drawing`,
    );
    expect(upload.mock.calls[1]?.[0]).toBe(
      `/projects/${P1}/cad-files?siteId=${SITE1}&kind=secondary&target=new_version&drawingId=${D1}`,
    );
    const form = (upload.mock.calls[0]?.[2] as () => FormData)();
    expect(form).toBeInstanceOf(FormData);
  });
});
