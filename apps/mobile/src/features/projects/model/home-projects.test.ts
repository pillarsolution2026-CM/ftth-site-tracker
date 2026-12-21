import { filterHomeProjects, homeProjects, searchForm, type HomeProject } from './home-projects';

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const S1 = '33333333-3333-4333-8333-333333333333';

describe('homeProjects', () => {
  it('shows only the memberships of a user who is not an admin', () => {
    const cards = homeProjects({
      isAdmin: false,
      memberships: [
        { projectId: P1, projectName: 'Rabaa', role: 'supervisor', zoneIds: [], siteIds: [S1] },
      ],
      adminProjects: [{ projectId: P2, projectName: 'Al-Fath' }],
    });
    expect(cards).toEqual([
      { projectId: P1, projectName: 'Rabaa', role: 'supervisor', siteIds: [S1] },
    ]);
  });

  it('adds every other project for an admin, opened as admin (ADR-073)', () => {
    const cards = homeProjects({
      isAdmin: true,
      memberships: [{ projectId: P1, projectName: 'Rabaa', role: 'pm', zoneIds: [], siteIds: [] }],
      adminProjects: [
        { projectId: P2, projectName: 'Al-Fath' },
        { projectId: P1, projectName: 'Rabaa' },
      ],
    });
    expect(cards).toEqual([
      { projectId: P1, projectName: 'Rabaa', role: 'pm', siteIds: [] },
      { projectId: P2, projectName: 'Al-Fath', role: 'admin', siteIds: [] },
    ]);
  });

  it('keeps working with a profile saved before the list existed', () => {
    expect(homeProjects({ isAdmin: true, memberships: [] })).toEqual([]);
  });
});

describe('filterHomeProjects', () => {
  const card = (projectId: string, projectName: string): HomeProject => ({
    projectId,
    projectName,
    role: 'pm',
    siteIds: [],
  });
  const cards = [card(P1, 'سنترال الفتح'), card(P2, 'Rabaa East'), card(S1, 'مدرسة أحمد عرابي')];

  it('keeps every card for an empty query', () => {
    expect(filterHomeProjects(cards, '  ')).toEqual(cards);
  });

  it('finds by part of the name, ignoring case, hamza and taa marbuta', () => {
    expect(filterHomeProjects(cards, 'rabaa').map((c) => c.projectId)).toEqual([P2]);
    expect(filterHomeProjects(cards, 'مدرسه احمد').map((c) => c.projectId)).toEqual([S1]);
    expect(filterHomeProjects(cards, 'zzz')).toEqual([]);
  });

  it('normalises Arabic letters', () => {
    expect(searchForm(' إلى  أحمد ')).toBe('الي احمد');
  });
});
