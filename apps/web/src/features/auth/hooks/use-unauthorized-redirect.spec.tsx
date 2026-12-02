import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { useUnauthorizedRedirect } from './use-unauthorized-redirect';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

function setup(unauthorized: boolean) {
  const client = new QueryClient();
  client.setQueryData(['projects', 'p1', 'work-orders'], { items: ['private'] });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <LocaleProvider locale="ar">{children}</LocaleProvider>
    </QueryClientProvider>
  );
  const hook = renderHook(({ dead }) => useUnauthorizedRedirect(dead), {
    wrapper,
    initialProps: { dead: unauthorized },
  });
  return { client, ...hook };
}

describe('useUnauthorizedRedirect (ADR-069)', () => {
  it('does nothing while the session is alive', () => {
    const { client } = setup(false);
    expect(replace).not.toHaveBeenCalled();
    expect(client.getQueryData(['projects', 'p1', 'work-orders'])).toBeDefined();
  });

  it('clears the cached data of the dead session, then goes to the login page', async () => {
    replace.mockClear();
    const { client } = setup(true);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/ar/login'));
    expect(client.getQueryData(['projects', 'p1', 'work-orders'])).toBeUndefined();
    expect(replace).toHaveBeenCalledTimes(1);
  });
});
