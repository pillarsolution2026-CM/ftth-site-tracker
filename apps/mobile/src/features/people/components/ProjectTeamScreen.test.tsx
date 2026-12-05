import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { PeopleApi } from '../api/people-api';
import {
  A1,
  P1,
  S1,
  S2,
  SITES,
  U1,
  U2,
  assignment,
  fakePeopleApi,
  user,
} from '../model/test-fixtures';
import { fakeContractorsApi } from '../model/contractor-fixtures';
import { fakeImportApi } from '../../excel-import/model/import-fixtures';
import { ProjectTeamScreen } from './ProjectTeamScreen';

async function setup(api: PeopleApi, isAdmin: boolean) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <ProjectTeamScreen
        projectId={P1}
        isAdmin={isAdmin}
        api={api}
        contractorsApi={fakeContractorsApi()}
        importApi={fakeImportApi()}
        onBack={jest.fn()}
      />
    </I18nProvider>,
  );
}

describe('ProjectTeamScreen (ADR-074 part 3-A)', () => {
  it('a PM sees only the supervisor sites, and saves a change', async () => {
    const [first] = SITES.supervisors;
    if (!first) throw new Error('fixture');
    const replaceSupervisorSites = jest.fn(async () => ({
      ...first,
      siteIds: [S1, S2],
    }));
    const api = fakePeopleApi({
      supervisorSites: jest.fn(async () => SITES),
      replaceSupervisorSites,
    });
    await setup(api, false);
    expect(screen.queryByTestId('team-tab-team')).toBeNull();
    await fireEvent.press(await screen.findByTestId(`supervisor-edit-${U1}`));
    await fireEvent.press(screen.getByTestId(`site-${U1}-${S2}`));
    await fireEvent.press(screen.getByTestId(`supervisor-save-${U1}`));
    await waitFor(() => expect(replaceSupervisorSites).toHaveBeenCalledWith(P1, U1, [S1, S2]));
    expect(await screen.findByText('تم حفظ مواقع المشرف')).toBeTruthy();
  });

  it('shows why a sites save failed', async () => {
    const api = fakePeopleApi({
      supervisorSites: jest.fn(async () => SITES),
      replaceSupervisorSites: jest.fn(async () => {
        throw new ApiError('NOT_FOUND', 404);
      }),
    });
    await setup(api, false);
    await fireEvent.press(await screen.findByTestId(`supervisor-edit-${U1}`));
    await fireEvent.press(screen.getByTestId(`site-${U1}-${S1}`));
    await fireEvent.press(screen.getByTestId(`supervisor-save-${U1}`));
    expect(await screen.findByText('هذا المستخدم ليس مشرفًا في هذا المشروع')).toBeTruthy();
  });

  it('an admin assigns a user with a role and removes one after the confirm', async () => {
    const assign = jest.fn(async () =>
      assignment({
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        userId: U2,
        role: 'qc',
        userDisplayName: 'Mona',
      }),
    );
    const unassign = jest.fn(async () => null);
    const api = fakePeopleApi({
      listAssignments: jest.fn(async () => ({ items: [assignment()] })),
      listUsers: jest.fn(async () => ({
        items: [user(), user({ id: U2, displayName: 'Mona', email: 'mona@example.com' })],
      })),
      supervisorSites: jest.fn(async () => SITES),
      assign,
      unassign,
    });
    await setup(api, true);
    expect(await screen.findByTestId(`assignment-${A1}`)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('assign-new'));
    await fireEvent.press(screen.getByTestId('assign-role-qc'));
    await fireEvent.press(screen.getByTestId(`assign-user-${U2}`));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(P1, U2, 'qc'));
    expect(await screen.findByText('Mona')).toBeTruthy();

    await fireEvent.press(screen.getByTestId(`assignment-remove-${A1}`));
    expect(unassign).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId(`assignment-remove-yes-${A1}`));
    await waitFor(() => expect(unassign).toHaveBeenCalledWith(P1, A1));
    await waitFor(() => expect(screen.queryByTestId(`assignment-${A1}`)).toBeNull());
  });
});
