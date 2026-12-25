import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../../src/features/auth/api/default-api';
import { createCrossConnectionApi } from '../../../../src/features/cross-connection/api/cross-connection-api';
import { CrossConnectionScreen } from '../../../../src/features/cross-connection/components/CrossConnectionScreen';
import { goBack } from '../../../../src/features/projects/navigation';
import { useReturnCount } from '../../../../src/shared/navigation/use-return-count';

/** «الكروس كونكشن»: the project's cabinets (user test item 8). */
export default function CrossConnectionRoute() {
  const router = useRouter();
  const returns = useReturnCount();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const api = useMemo(() => createCrossConnectionApi(authApi), []);
  return (
    <CrossConnectionScreen
      projectId={projectId}
      api={api}
      refreshKey={returns}
      onBack={() => goBack(router)}
      onOpenCabinet={(cabinet) =>
        router.push({
          pathname: '/cross-connection/[projectId]/cabinet',
          params: { projectId, siteId: cabinet.siteId, cabinet: cabinet.cabinetKey },
        })
      }
    />
  );
}
