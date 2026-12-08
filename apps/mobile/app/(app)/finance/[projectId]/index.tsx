import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../../src/features/auth/api/default-api';
import { createFinanceApi } from '../../../../src/features/finance/api/finance-api';
import { FinanceScreen } from '../../../../src/features/finance/components/FinanceScreen';
import { useReturnCount } from '../../../../src/shared/navigation/use-return-count';

/**
 * «المستخلصات والحصر» (ADR-074 part 2). Outside the project's layout on purpose, like the review:
 * it is online and needs no offline drawing, so opening it never starts a bundle download.
 */
export default function Finance() {
  const router = useRouter();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const api = useMemo(() => createFinanceApi(authApi), []);
  const returns = useReturnCount();
  return (
    <FinanceScreen
      projectId={projectId}
      api={api}
      refreshKey={returns}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      onOpenCertificate={(certificateId) =>
        router.push({
          pathname: '/finance/[projectId]/certificate/[certificateId]',
          params: { projectId, certificateId },
        })
      }
      onNewCertificate={() =>
        router.push({ pathname: '/finance/[projectId]/new', params: { projectId } })
      }
      onOpenContractorCertificate={(certificateId) =>
        router.push({
          pathname: '/finance/[projectId]/contractor/[certificateId]',
          params: { projectId, certificateId },
        })
      }
      onNewContractorCertificate={() =>
        router.push({ pathname: '/finance/[projectId]/contractor-new', params: { projectId } })
      }
    />
  );
}
