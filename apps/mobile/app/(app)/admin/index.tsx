import { useMemo } from 'react';
import { useRouter } from 'expo-router';
import { authApi } from '../../../src/features/auth/api/default-api';
import { createContractorsApi } from '../../../src/features/people/api/contractors-api';
import { createPeopleApi } from '../../../src/features/people/api/people-api';
import { AdminScreen } from '../../../src/features/people/components/AdminScreen';

/** «الإدارة» (ADR-074 part 3): users and contractors. */
export default function Admin() {
  const router = useRouter();
  const api = useMemo(() => createPeopleApi(authApi), []);
  const contractorsApi = useMemo(() => createContractorsApi(authApi), []);
  return (
    <AdminScreen
      api={api}
      contractorsApi={contractorsApi}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  );
}
