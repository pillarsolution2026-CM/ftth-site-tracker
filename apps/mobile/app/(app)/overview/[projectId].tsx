import { useCallback, useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../src/features/auth/api/default-api';
import { useAuth } from '../../../src/features/auth/hooks/AuthProvider';
import { createDrawingsApi } from '../../../src/features/drawings/api/drawings-api';
import { mayReadDrawings } from '../../../src/features/drawings/model/drawings';
import { ProjectScreen } from '../../../src/features/projects/components/ProjectScreen';
import {
  projectNameOf,
  projectSections,
} from '../../../src/features/projects/model/project-sections';
import { goBack, openSection } from '../../../src/features/projects/navigation';
import { useReturnCount } from '../../../src/shared/navigation/use-return-count';

/** The project page: its sections, and what waits in its drawings. */
export default function Overview() {
  const router = useRouter();
  const { me } = useAuth();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const api = useMemo(() => createDrawingsApi(authApi), []);
  const readsDrawings = me ? mayReadDrawings(me, projectId) : false;
  const returns = useReturnCount();
  const loadDrawings = useCallback(async () => {
    const [drawings, list] = await Promise.all([
      api.siteDrawings(projectId),
      api.listFiles(projectId),
    ]);
    return { drawings, files: list.items };
  }, [api, projectId]);
  return (
    <ProjectScreen
      projectName={projectNameOf(me, projectId)}
      sections={me ? projectSections(me, projectId) : ['map']}
      onBack={() => goBack(router)}
      onOpen={(section) => openSection(router, projectId, section)}
      loadDrawings={readsDrawings ? loadDrawings : undefined}
      refreshKey={returns}
    />
  );
}
