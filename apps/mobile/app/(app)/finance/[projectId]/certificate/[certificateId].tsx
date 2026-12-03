import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../../../src/features/auth/api/default-api';
import { createFinanceApi } from '../../../../../src/features/finance/api/finance-api';
import { CertificateScreen } from '../../../../../src/features/finance/components/CertificateScreen';

/** One client certificate (ADR-074 part 2). */
export default function CertificateRoute() {
  const router = useRouter();
  const { projectId, certificateId } = useLocalSearchParams<{
    projectId: string;
    certificateId: string;
  }>();
  const api = useMemo(() => createFinanceApi(authApi), []);
  const toList = () => router.replace({ pathname: '/finance/[projectId]', params: { projectId } });
  return (
    <CertificateScreen
      projectId={projectId}
      certificateId={certificateId}
      api={api}
      onBack={toList}
      onDeleted={toList}
      onEditScope={() =>
        router.push({
          pathname: '/finance/[projectId]/scope/[certificateId]',
          params: { projectId, certificateId },
        })
      }
    />
  );
}
