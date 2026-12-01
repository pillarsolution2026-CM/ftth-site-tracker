import { describe, expect, it } from 'vitest';
import { InMemoryMemberships, InMemoryUsers } from '../testing/in-memory.js';
import type { User } from '../domain/user.js';
import { ResolveProjectAccessUseCase } from './resolve-project-access.use-case.js';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const user = (patch: Partial<User> = {}): User => ({
  id: 'u1',
  email: 'a@x.test',
  displayName: 'A',
  passwordHash: 'x',
  locale: 'ar',
  isAdmin: true,
  isActive: true,
  ...patch,
});

function make(u: User | null, withMembership = false) {
  const memberships = new InMemoryMemberships(
    withMembership
      ? [{ userId: 'u1', projectId: PROJECT, projectName: 'P', role: 'supervisor', siteIds: [] }]
      : [],
  );
  return new ResolveProjectAccessUseCase(memberships, new InMemoryUsers(u ? [u] : []));
}
const input = { userId: 'u1', isAdmin: true, projectId: PROJECT };

describe('ResolveProjectAccessUseCase: an admin in the token is re-read (ADR-069)', () => {
  it('keeps a live admin an admin', async () => {
    const result = await make(user()).resolve(input);
    expect(result.isAdmin).toBe(true);
    expect(result.access.roles).toEqual(['admin']);
  });

  it('refuses a deactivated admin, even with a membership', async () => {
    await expect(make(user({ isActive: false }), true).resolve(input)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('refuses a user who no longer exists', async () => {
    await expect(make(null).resolve(input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('refuses a demoted admin without a membership', async () => {
    await expect(make(user({ isAdmin: false })).resolve(input)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('leaves a demoted admin with just his membership', async () => {
    const result = await make(user({ isAdmin: false }), true).resolve(input);
    expect(result.isAdmin).toBe(false);
    expect(result.access.roles).toEqual(['supervisor']);
  });

  it('does not read the user for a token that is not admin', async () => {
    const result = await make(null, true).resolve({ ...input, isAdmin: false });
    expect(result.isAdmin).toBe(false);
  });
});
