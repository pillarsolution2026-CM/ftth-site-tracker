import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../src/features/auth/api/default-api';
import { useAuth } from '../../../src/features/auth/hooks/AuthProvider';
import { createImportApi } from '../../../src/features/excel-import/api/import-api';
import { createContractorsApi } from '../../../src/features/people/api/contractors-api';
import { createPeopleApi } from '../../../src/features/people/api/people-api';
import { useReturnCount } from '../../../src/shared/navigation/use-return-count';
import { ProjectTeamScreen } from '../../../src/features/people/components/ProjectTeamScreen';

/**
 * «فريق المشروع» (ADR-074 part 3-A). Outside the project's layout, like the finance screens: it
 * is online and needs no offline drawing.
 */
export default function Team() {
  const router = useRouter();
  const returns = useReturnCount();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const { me } = useAuth();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const api = useMemo(() => createPeopleApi(authApi), []);
  const contractorsApi = useMemo(() => createContractorsApi(authApi), []);
  const importApi = useMemo(() => createImportApi(authApi), []);
  return (
    <ProjectTeamScreen
      projectId={projectId}
      isAdmin={me?.isAdmin === true}
      api={api}
      contractorsApi={contractorsApi}
      importApi={importApi}
      refreshKey={returns}
      initialTab={tab === 'contractors' ? 'contractors' : undefined}
      onAddContractor={() => router.push({ pathname: '/admin', params: { tab: 'contractors' } })}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  );
}
