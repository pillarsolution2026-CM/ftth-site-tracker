import { fireEvent, render, screen } from '@testing-library/react-native';
import type { MeResponse } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ProjectsScreen } from './ProjectsScreen';

let mockMe: MeResponse;
jest.mock('../../auth/hooks/AuthProvider', () => ({ useAuth: () => ({ me: mockMe }) }));
jest.mock('../model/last-place', () => ({ readLastPlace: () => Promise.resolve(null) }));

const id = (n: number) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const user = (count: number): MeResponse => ({
  id: id(99),
  email: 'pm@example.com',
  displayName: 'Mona Ahmed',
  locale: 'ar',
  isAdmin: false,
  contractor: null,
  memberships: Array.from({ length: count }, (_, i) => ({
    projectId: id(i + 1),
    projectName: i === 2 ? 'مدرسة أحمد عرابي' : `Project ${String(i + 1)}`,
    role: 'pm' as const,
    zoneIds: [],
    siteIds: [],
  })),
});

function screenWith(count: number) {
  mockMe = user(count);
  return render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <ProjectsScreen onOpen={() => undefined} />
    </I18nProvider>,
  );
}

describe('ProjectsScreen', () => {
  it('has no search box for a few projects', async () => {
    await screenWith(3);
    expect(screen.getByTestId(`project-${id(1)}`)).toBeOnTheScreen();
    expect(screen.queryByTestId('home-search')).toBeNull();
  });

  it('finds a project among many by part of its name, ignoring hamza', async () => {
    await screenWith(9);
    const search = screen.getByTestId('home-search');
    await fireEvent.changeText(search, 'احمد');
    expect(screen.getByTestId(`project-${id(3)}`)).toBeOnTheScreen();
    expect(screen.queryByTestId(`project-${id(1)}`)).toBeNull();
    await fireEvent.changeText(search, 'zzz');
    expect(screen.getByTestId('home-no-match')).toBeOnTheScreen();
    await fireEvent.changeText(search, '');
    expect(screen.getByTestId(`project-${id(9)}`)).toBeOnTheScreen();
  });
});
