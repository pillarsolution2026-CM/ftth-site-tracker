import type { AuthApi } from '../../auth/api/api-client';
import { createPublishApi } from './publish-api';
import { P1, R1, SITE1 } from '../model/drawings-fixtures';

describe('createPublishApi (ADR-074 part 5-B)', () => {
  it('uses the web routes, methods and bodies', async () => {
    const call = jest.fn<Promise<unknown>, unknown[]>(async () => null);
    const api = createPublishApi({ call: call as unknown as AuthApi['call'] });
    await api.siteReadiness(P1, SITE1);
    await api.publish(P1, R1, true);
    await api.getRevision(P1, R1);
    await api.problems(P1, R1);
    await api.discard(P1, R1);
    expect(
      call.mock.calls.map((args) => [args[0], (args[2] as { method?: string })?.method]),
    ).toEqual([
      [`/projects/${P1}/sites/${SITE1}/publish-readiness`, undefined],
      [`/projects/${P1}/design-revisions/${R1}/publish`, 'POST'],
      [`/projects/${P1}/design-revisions/${R1}`, undefined],
      [`/projects/${P1}/design-revisions/${R1}/problems`, undefined],
      [`/projects/${P1}/design-revisions/${R1}/discard`, 'POST'],
    ]);
    expect(call.mock.calls[1]?.[2]).toEqual({
      method: 'POST',
      body: { acknowledgeOpenItems: true },
    });
  });
});
