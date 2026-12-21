import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../../src/features/auth/api/default-api';
import { createFinanceApi } from '../../../../src/features/finance/api/finance-api';
import { useReturnCount } from '../../../../src/shared/navigation/use-return-count';
import { ContractorScopeScreen } from '../../../../src/features/finance/components/ContractorScopeScreen';

/** «مستخلص مقاول جديد» (ADR-074 part 2-B). */
export default function NewContractorCertificate() {
  const router = useRouter();
  const returns = useReturnCount();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const api = useMemo(() => createFinanceApi(authApi), []);
  return (
    <ContractorScopeScreen
      projectId={projectId}
      api={api}
      refreshKey={returns}
      onRegisterContractor={() =>
        router.push({ pathname: '/team/[projectId]', params: { projectId, tab: 'contractors' } })
      }
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      onSaved={(id) =>
        router.replace({
          pathname: '/finance/[projectId]/contractor/[certificateId]',
          params: { projectId, certificateId: id },
        })
      }
    />
  );
}
