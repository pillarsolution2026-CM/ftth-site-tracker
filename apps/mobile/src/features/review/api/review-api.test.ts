import type { AuthApi } from '../../auth/api/api-client';
import { createReviewApi } from './review-api';

const P1 = '11111111-1111-4111-8111-111111111111';
const U1 = '33333333-3333-4333-8333-333333333333';

/** A fake `call` that answers `result` and records its arguments. */
function fakeCall(result: unknown) {
  const fn = jest.fn<Promise<unknown>, unknown[]>(async () => result);
  return { fn, call: fn as unknown as AuthApi['call'] };
}

describe('createReviewApi', () => {
  it('lists the pending lines of the project, page by page', async () => {
    const { fn, call } = fakeCall({ items: [], total: 0, sites: [] });
    await createReviewApi({ call }).listPending(P1, 20);
    expect(fn).toHaveBeenCalledWith(
      `/projects/${P1}/execution-updates?lineStatus=pending&limit=20&offset=20`,
      expect.anything(),
    );
  });

  it('posts the decisions with the above-work-order answer', async () => {
    const { fn, call } = fakeCall({ lines: [] });
    const decision = {
      updateId: U1,
      lineNo: 1,
      decision: 'approve' as const,
      reason: null,
      expectedDecisionCount: 0,
      expectedCorrectionCount: 0,
    };
    await createReviewApi({ call }).decide(P1, [decision], true);
    expect(fn).toHaveBeenCalledWith(
      `/projects/${P1}/execution-review/decisions`,
      expect.anything(),
      { method: 'POST', body: { decisions: [decision], confirmAboveWorkOrder: true } },
    );
  });
});
