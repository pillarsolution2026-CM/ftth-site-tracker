import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../src/features/auth/api/default-api';
import { useAuth } from '../../../src/features/auth/hooks/AuthProvider';
import { createDrawingsApi } from '../../../src/features/drawings/api/drawings-api';
import { createMappingApi } from '../../../src/features/drawings/api/mapping-api';
import { createPublishApi } from '../../../src/features/drawings/api/publish-api';
import { DrawingsScreen } from '../../../src/features/drawings/components/DrawingsScreen';
import { projectNameOf } from '../../../src/features/projects/model/project-sections';
import { mayWriteDrawings } from '../../../src/features/drawings/model/drawings';

/**
 * «الرسومات» (ADR-074 part 5-A / 5-B): upload and read the project's CAD files, publish sites. Outside the project's
 * layout like the finance and team screens: it is online only.
 */
export default function Drawings() {
  const router = useRouter();
  const { me } = useAuth();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const api = useMemo(() => createDrawingsApi(authApi), []);
  const publishApi = useMemo(() => createPublishApi(authApi), []);
  const mappingApi = useMemo(() => createMappingApi(authApi), []);
  return (
    <DrawingsScreen
      projectId={projectId}
      canWrite={me ? mayWriteDrawings(me, projectId) : false}
      api={api}
      publishApi={publishApi}
      mappingApi={mappingApi}
      projectName={projectNameOf(me, projectId)}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  );
}
