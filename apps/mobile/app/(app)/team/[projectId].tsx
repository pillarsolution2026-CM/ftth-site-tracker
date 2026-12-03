import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../src/features/auth/api/default-api';
import { useAuth } from '../../../src/features/auth/hooks/AuthProvider';
import { createContractorsApi } from '../../../src/features/people/api/contractors-api';
import { createPeopleApi } from '../../../src/features/people/api/people-api';
import { ProjectTeamScreen } from '../../../src/features/people/components/ProjectTeamScreen';

/**
 * «فريق المشروع» (ADR-074 part 3-A). Outside the project's layout, like the finance screens: it
 * is online and needs no offline drawing.
 */
export default function Team() {
  const router = useRouter();
  const { me } = useAuth();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const api = useMemo(() => createPeopleApi(authApi), []);
  const contractorsApi = useMemo(() => createContractorsApi(authApi), []);
  return (
    <ProjectTeamScreen
      projectId={projectId}
      isAdmin={me?.isAdmin === true}
      api={api}
      contractorsApi={contractorsApi}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  );
}
