import { backToProject, type BackRouter } from './back-to-project';

const routerWith = (canGoBack: boolean) => {
  const calls: string[] = [];
  const router: BackRouter = {
    canGoBack: () => canGoBack,
    back: () => calls.push('back'),
    replace: (href) => calls.push(`replace ${href}`),
  };
  return { router, calls };
};

describe('backToProject (ADR-072)', () => {
  it('goes back when there is a screen to go back to', () => {
    const { router, calls } = routerWith(true);
    backToProject(router, 'p1');
    expect(calls).toEqual(['back']);
  });

  it("opens the project's drawing when the screen was opened from its address", () => {
    const { router, calls } = routerWith(false);
    backToProject(router, 'p1');
    expect(calls).toEqual(['replace /project/p1']);
  });
});
