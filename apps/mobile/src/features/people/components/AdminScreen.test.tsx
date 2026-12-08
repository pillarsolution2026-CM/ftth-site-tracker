import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { PeopleApi } from '../api/people-api';
import { U1, U2, U3, fakePeopleApi, user } from '../model/test-fixtures';
import { fakeContractorsApi } from '../model/contractor-fixtures';
import { fakeContractsApi } from '../model/contract-fixtures';
import { AdminScreen } from './AdminScreen';
import { fakeWorkOrdersApi } from '../../work-orders/model/work-order-fixtures';

async function setup(api: PeopleApi) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <AdminScreen
        api={api}
        contractorsApi={fakeContractorsApi()}
        contractsApi={fakeContractsApi()}
        workOrdersApi={fakeWorkOrdersApi()}
        onOpenWorkOrder={jest.fn()}
        onOpenContract={jest.fn()}
        onBack={jest.fn()}
      />
    </I18nProvider>,
  );
}

describe('AdminScreen users (ADR-074 part 3-A)', () => {
  it('lists users; admins have no stop button', async () => {
    const api = fakePeopleApi({
      listUsers: jest.fn(async () => ({
        items: [user(), user({ id: U3, displayName: 'Boss', isAdmin: true })],
      })),
    });
    await setup(api);
    expect(await screen.findByTestId(`user-${U1}`)).toBeTruthy();
    expect(screen.getByTestId(`user-deactivate-${U1}`)).toBeTruthy();
    expect(screen.queryByTestId(`user-deactivate-${U3}`)).toBeNull();
  });

  it('creates a user after the web checks, and shows the server reason', async () => {
    const createUser = jest
      .fn()
      .mockRejectedValueOnce(new ApiError('CONFLICT', 409, 'x', { reason: 'EMAIL_TAKEN' }))
      .mockResolvedValueOnce(user({ id: U2, displayName: 'Mona', email: 'mona@example.com' }));
    const api = fakePeopleApi({ listUsers: jest.fn(async () => ({ items: [] })), createUser });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('user-new'));
    await fireEvent.press(screen.getByTestId('user-create'));
    expect(createUser).not.toHaveBeenCalled();
    expect(screen.getByText('كلمة المرور من 12 إلى 128 حرفًا')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('user-email'), 'mona@example.com');
    await fireEvent.changeText(screen.getByTestId('user-name'), 'Mona');
    await fireEvent.changeText(screen.getByTestId('user-password'), 'twelve-chars-ok');
    await fireEvent.press(screen.getByTestId('user-create'));
    expect(await screen.findByText('يوجد مستخدم بهذا البريد بالفعل')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('user-create'));
    expect(await screen.findByTestId(`user-${U2}`)).toBeTruthy();
    expect(createUser).toHaveBeenLastCalledWith({
      email: 'mona@example.com',
      displayName: 'Mona',
      password: 'twelve-chars-ok',
      locale: 'ar',
    });
    expect(screen.getByTestId('users-notice')).toBeTruthy();
  });

  it('stops a user only after the confirm, and restarts', async () => {
    const setUserActive = jest
      .fn()
      .mockResolvedValueOnce(user({ isActive: false }))
      .mockResolvedValueOnce(user({ isActive: true }));
    const api = fakePeopleApi({
      listUsers: jest.fn(async () => ({ items: [user()] })),
      setUserActive,
    });
    await setup(api);
    await fireEvent.press(await screen.findByTestId(`user-deactivate-${U1}`));
    expect(setUserActive).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId(`user-deactivate-yes-${U1}`));
    await fireEvent.press(await screen.findByTestId(`user-reactivate-${U1}`));
    await waitFor(() => expect(setUserActive).toHaveBeenCalledTimes(2));
    expect(setUserActive.mock.calls).toEqual([
      [U1, false],
      [U1, true],
    ]);
  });
});
