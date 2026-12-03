import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../../../src/features/auth/api/default-api';
import { createFinanceApi } from '../../../../../src/features/finance/api/finance-api';
import { NewCertificateScreen } from '../../../../../src/features/finance/components/NewCertificateScreen';

/** A draft's «تعديل المحتوى» or an issued certificate's «تعديل» (ADR-074 part 2-B). */
export default function CertificateScope() {
  const router = useRouter();
  const { projectId, certificateId } = useLocalSearchParams<{
    projectId: string;
    certificateId: string;
  }>();
  const api = useMemo(() => createFinanceApi(authApi), []);
  return (
    <NewCertificateScreen
      projectId={projectId}
      certificateId={certificateId}
      api={api}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      onCreated={(id) =>
        router.replace({
          pathname: '/finance/[projectId]/certificate/[certificateId]',
          params: { projectId, certificateId: id },
        })
      }
    />
  );
}
