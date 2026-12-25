import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../../src/features/auth/api/default-api';
import { createCrossConnectionApi } from '../../../../src/features/cross-connection/api/cross-connection-api';
import { CabinetSheetScreen } from '../../../../src/features/cross-connection/components/CabinetSheetScreen';

/** One cabinet: its missing list and sheet values (user test item 8, ADR-089). */
export default function CabinetSheetRoute() {
  const router = useRouter();
  const { projectId, siteId, cabinet } = useLocalSearchParams<{
    projectId: string;
    siteId: string;
    cabinet: string;
  }>();
  const api = useMemo(() => createCrossConnectionApi(authApi), []);
  const toList = () =>
    router.canGoBack()
      ? router.back()
      : router.replace({ pathname: '/cross-connection/[projectId]', params: { projectId } });
  return (
    <CabinetSheetScreen
      projectId={projectId}
      siteId={siteId}
      cabinetKey={cabinet}
      api={api}
      onBack={toList}
    />
  );
}
