import type { AuthApi } from '../../auth/api/api-client';
import { createCrossConnectionApi } from './cross-connection-api';
import { LIST, P1, SITE_A, sheetValues } from '../model/test-fixtures';

function fakeCall(result: unknown) {
  const fn = jest.fn<Promise<unknown>, unknown[]>(async () => result);
  return { fn, call: fn as unknown as AuthApi['call'] };
}

describe('createCrossConnectionApi (user test item 8)', () => {
  it('reads the cabinets of the project', async () => {
    const { fn, call } = fakeCall(LIST);
    await createCrossConnectionApi({ call }).list(P1);
    expect(fn).toHaveBeenCalledWith(`/projects/${P1}/cross-connection`, expect.anything());
  });

  it('reads one cabinet sheet with its key encoded (ADR-089)', async () => {
    const { fn, call } = fakeCall(sheetValues());
    await createCrossConnectionApi({ call }).sheet(P1, SITE_A, 'CAB 1/x');
    expect(fn).toHaveBeenCalledWith(
      `/projects/${P1}/cross-connection/${SITE_A}/sheet?cabinet=CAB%201%2Fx`,
      expect.anything(),
    );
  });

  it('parses the answers with the shared schemas', async () => {
    const { fn, call } = fakeCall(LIST);
    await createCrossConnectionApi({ call }).list(P1);
    const schema = fn.mock.calls[0]?.[1] as { parse(value: unknown): unknown };
    expect(schema.parse(LIST)).toEqual(LIST);
    expect(() => schema.parse({ cabinets: 'x' })).toThrow();
  });
});
