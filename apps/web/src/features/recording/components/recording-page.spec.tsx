import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { renderScreen, PM_ACCESS } from '@/test-utils/render';
import { USER, fakeServices } from '../testing/fixtures';

const ME_A = { id: USER, displayName: 'Supervisor one' };
const ME_B = { id: '0f8fad5b-d9cb-469f-a165-70867728952b', displayName: 'Supervisor two' };

let setMe: (me: typeof ME_A) => void = () => undefined;
vi.mock('@/features/auth/api/queries', () => ({
  useMeQuery: () => {
    const [me, set] = useState(ME_A);
    setMe = set;
    return { data: me, isError: false };
  },
}));

const fake = fakeServices();
vi.mock('../api/browser-services', () => ({ browserServices: () => fake.services }));

import { RecordingPage } from './recording-screen';

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

describe('RecordingPage (ADR-069)', () => {
  it('starts the screen again when another user is signed in: no draft carries over', async () => {
    const user = userEvent.setup();
    renderScreen(<RecordingPage projectId="0f8fad5b-d9cb-469f-a165-70867728950e" />, {
      access: {
        ...(PM_ACCESS as Extract<typeof PM_ACCESS, { status: 'member' }>),
        roles: ['supervisor'],
      },
    });
    await user.click(await screen.findByRole('button', { name: /R-100/ }));
    expect(await screen.findByRole('radio', { name: 'Civil' })).toBeInTheDocument();

    act(() => setMe(ME_B));

    // The element chosen by the first user is gone: the second one starts on a clean screen.
    expect(await screen.findByRole('button', { name: /R-100/ })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Civil' })).not.toBeInTheDocument();
  });
});
