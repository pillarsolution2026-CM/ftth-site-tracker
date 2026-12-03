import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../../src/features/auth/api/default-api';
import { createFinanceApi } from '../../../../src/features/finance/api/finance-api';
import { NewCertificateScreen } from '../../../../src/features/finance/components/NewCertificateScreen';

/** «مستخلص جديد» (ADR-074 part 2): the saved draft opens in place of this screen. */
export default function NewCertificate() {
  const router = useRouter();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const api = useMemo(() => createFinanceApi(authApi), []);
  return (
    <NewCertificateScreen
      projectId={projectId}
      api={api}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      onCreated={(certificateId) =>
        router.replace({
          pathname: '/finance/[projectId]/certificate/[certificateId]',
          params: { projectId, certificateId },
        })
      }
    />
  );
}
