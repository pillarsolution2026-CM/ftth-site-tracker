import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { MeResponse, Project } from '@ftth/shared';
import { renderScreen } from '@/test-utils/render';
import { HOME_PAGE_SIZE, HomeView, searchForm } from './home-view';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const project = (id: string, name: string): Project => ({
  id,
  name,
  client: 'C',
  crsEpsg: 32636,
  currency: 'EGP',
  locale: 'ar',
  contractId: null,
});
const me = (overrides: Partial<MeResponse>): MeResponse => ({
  id: A,
  email: 'u@example.com',
  displayName: 'U',
  locale: 'en',
  isAdmin: false,
  memberships: [],
  contractor: null,
  ...overrides,
});
const base = { loading: false, failureCode: null, loggingOut: false, onLogout: () => {} };

describe('HomeView', () => {
  it('shows an admin every project, each linking to its page, and the admin link', () => {
    renderScreen(
      <HomeView
        {...base}
        me={me({ isAdmin: true })}
        allProjects={[project(A, 'Alpha'), project(B, 'Beta')]}
        allProjectsLoading={false}
      />,
    );
    expect(screen.getByRole('link', { name: 'Alpha' })).toHaveAttribute(
      'href',
      `/en/projects/${A}`,
    );
    expect(screen.getByRole('link', { name: 'Beta' })).toHaveAttribute('href', `/en/projects/${B}`);
    expect(screen.getByRole('link', { name: 'Manage projects and users' })).toBeInTheDocument();
  });

  it('falls back to memberships when the admin list is unavailable', () => {
    renderScreen(
      <HomeView
        {...base}
        me={me({
          isAdmin: true,
          memberships: [
            { projectId: A, projectName: 'Alpha', role: 'pm', zoneIds: [], siteIds: [] },
          ],
        })}
        allProjects={null}
        allProjectsLoading={false}
      />,
    );
    expect(screen.getByRole('link', { name: 'Alpha' })).toBeInTheDocument();
  });

  it('shows a non-admin only their memberships and no admin link', () => {
    renderScreen(
      <HomeView
        {...base}
        me={me({
          memberships: [
            { projectId: B, projectName: 'Beta', role: 'supervisor', zoneIds: [A], siteIds: [] },
          ],
        })}
        allProjects={null}
        allProjectsLoading={false}
      />,
    );
    expect(screen.getByRole('link', { name: 'Beta' })).toBeInTheDocument();
    expect(screen.getByText('Supervisor')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Manage projects and users' })).toBeNull();
  });
  describe('with many projects', () => {
    const id = (n: number) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
    const many = Array.from({ length: 30 }, (_, i) => ({
      ...project(id(i + 1), `Project ${String(i + 1).padStart(2, '0')}`),
      client: i % 3 === 0 ? 'أحمد للمقاولات' : 'Orange',
    }));
    const renderMany = (recentIds: string[] = []) =>
      renderScreen(
        <HomeView
          {...base}
          me={me({ isAdmin: true })}
          allProjects={many}
          allProjectsLoading={false}
          recentIds={recentIds}
        />,
      );
    const listed = () =>
      within(screen.getByRole('region', { name: /^All projects/ })).queryAllByRole('listitem');

    it('shows twelve a page with the client under each name, and pages through the rest', async () => {
      const user = userEvent.setup();
      renderMany();
      expect(listed()).toHaveLength(HOME_PAGE_SIZE);
      expect(screen.getAllByText('Orange').length).toBeGreaterThan(0);
      expect(screen.getByText('30 projects')).toBeInTheDocument();
      expect(screen.getByText('2 clients')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /Next/ }));
      await user.click(screen.getByRole('button', { name: /Next/ }));
      expect(listed()).toHaveLength(6);
      expect(screen.getByRole('link', { name: 'Project 30' })).toBeInTheDocument();
    });

    it('finds a project by name or client, ignoring hamza, and says when nothing matches', async () => {
      const user = userEvent.setup();
      renderMany();
      const search = screen.getByRole('searchbox', { name: 'Find a project' });
      await user.type(search, 'project 07');
      expect(listed()).toHaveLength(1);
      expect(screen.getByText('1 of 30')).toBeInTheDocument();
      await user.clear(search);
      await user.type(search, 'احمد');
      expect(listed()).toHaveLength(HOME_PAGE_SIZE - 2);
      await user.clear(search);
      await user.type(search, 'zzz');
      expect(screen.getByText('No project matches the search')).toBeInTheDocument();
    });

    it('filters by client', async () => {
      const user = userEvent.setup();
      renderMany();
      await user.selectOptions(screen.getByRole('combobox', { name: 'Client' }), 'Orange');
      expect(screen.getByText('20 of 30')).toBeInTheDocument();
      expect(listed()).toHaveLength(HOME_PAGE_SIZE);
      for (const card of listed()) expect(card).toHaveTextContent('Orange');
    });

    it('puts the projects opened last on top, skipping ids not in the list', () => {
      renderMany([id(5), 'ffffffff-1111-4111-8111-111111111111', id(2)]);
      const recent = screen.getByRole('region', { name: 'Recently opened' });
      const links = within(recent).getAllByRole('link');
      expect(links.map((link) => link.textContent)).toEqual(['Project 05', 'Project 02']);
    });

    it('has no search, pager or recent row for a short list', () => {
      renderScreen(
        <HomeView
          {...base}
          me={me({ isAdmin: true })}
          allProjects={[project(A, 'Alpha')]}
          allProjectsLoading={false}
          recentIds={[A]}
        />,
      );
      expect(screen.queryByRole('searchbox')).toBeNull();
      expect(screen.queryByRole('navigation')).toBeNull();
      expect(screen.queryByRole('region', { name: 'Recently opened' })).toBeNull();
    });
  });

  it('normalises Arabic letters for search', () => {
    expect(searchForm('  أحمد  مدرسة إلى ')).toBe(searchForm('احمد مدرسه الي'));
  });
});
