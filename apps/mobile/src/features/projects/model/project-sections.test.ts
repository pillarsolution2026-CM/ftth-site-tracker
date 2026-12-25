import { parseLastPlace } from './last-place';
import { projectNameOf, projectSections } from './project-sections';

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const S1 = '33333333-3333-4333-8333-333333333333';

describe('projectSections', () => {
  it('gives a site supervisor the map and the cross-connection of his sites (user test item 8)', () => {
    const me = {
      isAdmin: false,
      memberships: [
        {
          projectId: P1,
          projectName: 'Rabaa',
          role: 'supervisor' as const,
          zoneIds: [],
          siteIds: [S1],
        },
      ],
    };
    expect(projectSections(me, P1)).toEqual(['map', 'crossConnection']);
  });

  it('gives someone with no reading role in the project the map only', () => {
    const me = { isAdmin: false, memberships: [] };
    expect(projectSections(me, P1)).toEqual(['map']);
  });

  it('gives a platform admin every section, in the page order', () => {
    const me = {
      isAdmin: true,
      memberships: [],
      adminProjects: [{ projectId: P2, projectName: 'Al-Fath' }],
    };
    expect(projectSections(me, P2)).toEqual([
      'map',
      'drawings',
      'review',
      'crossConnection',
      'workOrder',
      'finance',
      'team',
    ]);
    expect(projectNameOf(me, P2)).toBe('Al-Fath');
    expect(projectNameOf(null, P2)).toBe('');
  });
});

describe('parseLastPlace', () => {
  it('reads a saved place and refuses anything else', () => {
    expect(parseLastPlace(JSON.stringify({ projectId: P1, section: 'drawings' }))).toEqual({
      projectId: P1,
      section: 'drawings',
    });
    expect(parseLastPlace(JSON.stringify({ projectId: P1, section: 'crossConnection' }))).toEqual({
      projectId: P1,
      section: 'crossConnection',
    });
    expect(parseLastPlace(JSON.stringify({ projectId: P1, section: 'nowhere' }))).toBeNull();
    expect(parseLastPlace('not json')).toBeNull();
    expect(parseLastPlace(null)).toBeNull();
  });
});
