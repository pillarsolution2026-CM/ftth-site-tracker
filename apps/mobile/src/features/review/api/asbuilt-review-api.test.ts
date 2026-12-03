import type { AuthApi } from '../../auth/api/api-client';
import { createAsBuiltReviewApi } from './asbuilt-review-api';

const P1 = '11111111-1111-4111-8111-111111111111';
const E1 = '33333333-3333-4333-8333-333333333333';

/** A fake `call` that answers `result` and records its arguments. */
function fakeCall(result: unknown) {
  const fn = jest.fn<Promise<unknown>, unknown[]>(async () => result);
  return { fn, call: fn as unknown as AuthApi['call'] };
}

describe('createAsBuiltReviewApi', () => {
  it('lists the pending edits page by page', async () => {
    const { fn, call } = fakeCall({ items: [], total: 0 });
    await createAsBuiltReviewApi({ call }).listPending(P1, 0);
    expect(fn).toHaveBeenCalledWith(
      `/projects/${P1}/asbuilt/edits?status=pending&limit=20&offset=0`,
      expect.anything(),
    );
  });

  it('approves with an empty body and rejects with the trimmed reason', async () => {
    const { fn, call } = fakeCall({});
    const api = createAsBuiltReviewApi({ call });
    await api.approve(P1, E1);
    await api.reject(P1, E1, '  wrong side of the road ');
    expect(fn).toHaveBeenNthCalledWith(
      1,
      `/projects/${P1}/asbuilt/edits/${E1}/approve`,
      expect.anything(),
      { method: 'POST', body: {} },
    );
    expect(fn).toHaveBeenNthCalledWith(
      2,
      `/projects/${P1}/asbuilt/edits/${E1}/reject`,
      expect.anything(),
      { method: 'POST', body: { reason: 'wrong side of the road' } },
    );
  });
});
