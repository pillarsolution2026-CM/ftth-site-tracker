import { beforeEach, describe, expect, it } from 'vitest';
import {
  RECENT_PROJECTS_KEY,
  RECENT_PROJECTS_MAX,
  readRecentProjects,
  rememberProject,
} from './recent-projects';

describe('recent projects', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the newest first, without repeats, up to the limit', () => {
    for (const id of ['a', 'b', 'c', 'd', 'e', 'b']) rememberProject(id);
    expect(readRecentProjects()).toEqual(['b', 'e', 'd', 'c']);
    expect(readRecentProjects()).toHaveLength(RECENT_PROJECTS_MAX);
  });

  it('ignores a damaged stored value', () => {
    localStorage.setItem(RECENT_PROJECTS_KEY, '{not json');
    expect(readRecentProjects()).toEqual([]);
    localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify([1, 'x']));
    expect(readRecentProjects()).toEqual(['x']);
  });
});
