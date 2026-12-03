import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../../../src/features/auth/api/default-api';
import { createFinanceApi } from '../../../../../src/features/finance/api/finance-api';
import { ContractorScopeScreen } from '../../../../../src/features/finance/components/ContractorScopeScreen';

/** A contractor draft's «تعديل المحتوى» or an issued one's «مراجعة» (ADR-074 part 2-B). */
export default function ContractorScope() {
  const router = useRouter();
  const { projectId, certificateId } = useLocalSearchParams<{
    projectId: string;
    certificateId: string;
  }>();
  const api = useMemo(() => createFinanceApi(authApi), []);
  return (
    <ContractorScopeScreen
      projectId={projectId}
      certificateId={certificateId}
      api={api}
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
