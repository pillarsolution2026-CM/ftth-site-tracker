import { Text } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { MeResponse } from '@ftth/shared';
import { ApiError, type AuthApi } from '../api/api-client';
import { AuthProvider, useAuth } from './AuthProvider';

const SUPERVISOR: MeResponse = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 's@example.com',
  displayName: 'Mona',
  locale: 'ar',
  isAdmin: false,
  contractor: null,
  memberships: [],
};

function Status() {
  const { status, me } = useAuth();
  return <Text testID="status">{`${status}:${me?.displayName ?? ''}`}</Text>;
}

function api(me: () => Promise<MeResponse>): AuthApi {
  return {
    login: jest.fn(),
    me,
    contractorPortal: jest.fn(),
    logout: jest.fn(),
    hasSession: async () => true,
    accessToken: async () => 'token',
    refreshSession: async () => true,
    call: jest.fn(),
    download: jest.fn(),
    upload: jest.fn(),
  };
}

describe('AuthProvider start (ADR-072)', () => {
  it('keeps the profile of an online start for the next offline one', async () => {
    const rememberMe = jest.fn(async () => undefined);
    await render(
      <AuthProvider api={api(async () => SUPERVISOR)} rememberMe={rememberMe}>
        <Status />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signedIn:Mona'));
    expect(rememberMe).toHaveBeenCalledWith(SUPERVISOR);
  });

  it('opens signed in for a supervisor with no network, from the kept profile', async () => {
    const onSignedOut = jest.fn(async () => undefined);
    await render(
      <AuthProvider
        api={api(async () => {
          throw new ApiError('NETWORK', 0);
        })}
        offlineMe={async () => SUPERVISOR}
        onSignedOut={onSignedOut}
      >
        <Status />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signedIn:Mona'));
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  it('asks to sign in when the server ended the session, and wipes what was kept', async () => {
    const onSignedOut = jest.fn(async () => undefined);
    await render(
      <AuthProvider
        api={api(async () => {
          throw new ApiError('TOKEN_INVALID', 401);
        })}
        offlineMe={async () => SUPERVISOR}
        onSignedOut={onSignedOut}
      >
        <Status />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signedOut:'));
    expect(onSignedOut).toHaveBeenCalled();
  });
});

function Refresh() {
  const { refreshMe } = useAuth();
  return <Text testID="refresh" onPress={() => void refreshMe()} />;
}

describe('AuthProvider refreshMe (home on return)', () => {
  it('reads the profile again, so a project created meanwhile shows on home', async () => {
    const rememberMe = jest.fn(async () => undefined);
    const me = jest
      .fn<Promise<MeResponse>, []>()
      .mockResolvedValueOnce(SUPERVISOR)
      .mockResolvedValue({ ...SUPERVISOR, displayName: 'Mona B' });
    await render(
      <AuthProvider api={api(me)} rememberMe={rememberMe}>
        <Status />
        <Refresh />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signedIn:Mona'));
    await fireEvent.press(screen.getByTestId('refresh'));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signedIn:Mona B'));
    expect(rememberMe).toHaveBeenLastCalledWith({ ...SUPERVISOR, displayName: 'Mona B' });
  });

  it('keeps the current profile when the profile cannot be read (no network)', async () => {
    const me = jest
      .fn<Promise<MeResponse>, []>()
      .mockResolvedValueOnce(SUPERVISOR)
      .mockRejectedValue(new ApiError('NETWORK', 0));
    await render(
      <AuthProvider api={api(me)}>
        <Status />
        <Refresh />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signedIn:Mona'));
    await fireEvent.press(screen.getByTestId('refresh'));
    await waitFor(() => expect(me).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('status')).toHaveTextContent('signedIn:Mona');
  });
});
