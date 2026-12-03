import { useMemo } from 'react';
import { useRouter } from 'expo-router';
import { authApi } from '../../../src/features/auth/api/default-api';
import { createPeopleApi } from '../../../src/features/people/api/people-api';
import { UsersScreen } from '../../../src/features/people/components/UsersScreen';

/** «الإدارة» → users (ADR-074 part 3-A). */
export default function Admin() {
  const router = useRouter();
  const api = useMemo(() => createPeopleApi(authApi), []);
  return (
    <UsersScreen
      api={api}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  );
}
