import { render, screen, waitFor } from '@testing-library/react-native';
import type { SiteDrawingsResponse } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ProjectScreen, type DrawingsSnapshot } from './ProjectScreen';

const SITE = '00000000-0000-4000-8000-0000000000b3';

/** A site with no drawing yet: «مستنيك دلوقتي» asks for its first upload. */
const emptySite: SiteDrawingsResponse = {
  sites: [{ siteId: SITE, name: 'S-02', drawings: [] }],
  unassigned: [],
};

const storage = new InMemoryLocaleStorage();

function page(load: () => Promise<DrawingsSnapshot>, refreshKey: number) {
  return (
    <I18nProvider storage={storage}>
      <ProjectScreen
        projectName="P"
        sections={['map', 'drawings']}
        onBack={() => undefined}
        onOpen={() => undefined}
        loadDrawings={load}
        refreshKey={refreshKey}
      />
    </I18nProvider>
  );
}

describe('ProjectScreen', () => {
  it('reads the drawings again when the page comes back into view', async () => {
    let server: SiteDrawingsResponse = emptySite;
    const load = jest.fn(async (): Promise<DrawingsSnapshot> => ({ drawings: server, files: [] }));
    const view = await render(page(load, 0));
    expect(await screen.findByTestId('project-waiting')).toBeTruthy();
    // The language settles first (it may read the drawings twice at the start), then nothing more.
    await waitFor(() => expect(load).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    const reads = load.mock.calls.length;
    await view.rerender(page(load, 0));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(load.mock.calls.length).toBe(reads);
    // Back from «الرسومات» where the site was finished: the card follows what is waiting now.
    server = { sites: [], unassigned: [] };
    await view.rerender(page(load, 1));
    await waitFor(() => expect(load.mock.calls.length).toBe(reads + 1));
    await waitFor(() => expect(screen.queryByTestId('project-waiting')).toBeNull());
  });
});
