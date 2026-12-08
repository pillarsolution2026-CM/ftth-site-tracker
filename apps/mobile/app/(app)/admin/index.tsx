import { useMemo } from 'react';
import { useRouter } from 'expo-router';
import { authApi } from '../../../src/features/auth/api/default-api';
import { createContractorsApi } from '../../../src/features/people/api/contractors-api';
import { createContractsApi } from '../../../src/features/people/api/contracts-api';
import { createPeopleApi } from '../../../src/features/people/api/people-api';
import { AdminScreen } from '../../../src/features/people/components/AdminScreen';
import { useReturnCount } from '../../../src/shared/navigation/use-return-count';

/** «الإدارة» (ADR-074 parts 3–4): users, contractors and contracts. */
export default function Admin() {
  const router = useRouter();
  const api = useMemo(() => createPeopleApi(authApi), []);
  const contractorsApi = useMemo(() => createContractorsApi(authApi), []);
  const contractsApi = useMemo(() => createContractsApi(authApi), []);
  const returns = useReturnCount();
  return (
    <AdminScreen
      api={api}
      contractorsApi={contractorsApi}
      contractsApi={contractsApi}
      refreshKey={returns}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      onOpenContract={(contractId) =>
        router.push({ pathname: '/admin/contract/[contractId]', params: { contractId } })
      }
    />
  );
}
