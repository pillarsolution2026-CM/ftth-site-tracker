import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../../../src/features/auth/api/default-api';
import { createFinanceApi } from '../../../../../src/features/finance/api/finance-api';
import { ContractorCertificateScreen } from '../../../../../src/features/finance/components/ContractorCertificateScreen';

/** One contractor certificate (ADR-074 part 2-B). */
export default function ContractorCertificateRoute() {
  const router = useRouter();
  const { projectId, certificateId } = useLocalSearchParams<{
    projectId: string;
    certificateId: string;
  }>();
  const api = useMemo(() => createFinanceApi(authApi), []);
  const toList = () => router.replace({ pathname: '/finance/[projectId]', params: { projectId } });
  return (
    <ContractorCertificateScreen
      projectId={projectId}
      certificateId={certificateId}
      api={api}
      onBack={toList}
      onDeleted={toList}
      onEditScope={() =>
        router.push({
          pathname: '/finance/[projectId]/contractor-scope/[certificateId]',
          params: { projectId, certificateId },
        })
      }
    />
  );
}
