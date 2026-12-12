import { useRouter } from 'expo-router';
import { useAuth } from '../../src/features/auth/hooks/AuthProvider';
import { HomeSwitch } from '../../src/features/contractor/components/HomeSwitch';
import { portalApi, portalCache } from '../../src/features/contractor/default-deps';
import { projectSections } from '../../src/features/projects/model/project-sections';
import { openSection } from '../../src/features/projects/navigation';
import { useReturnCount } from '../../src/shared/navigation/use-return-count';

export default function Home() {
  const router = useRouter();
  const { me } = useAuth();
  const returns = useReturnCount();
  return (
    <HomeSwitch
      portalApi={portalApi}
      portalCache={portalCache}
      refreshKey={returns}
      onOpenProject={(projectId) => {
        // Only the map to open (a site supervisor): go straight to it, no page in between.
        const sections = me ? projectSections(me, projectId) : ['map'];
        if (sections.length === 1) openSection(router, projectId, 'map');
        else router.push({ pathname: '/overview/[projectId]', params: { projectId } });
      }}
      onContinue={(place) => openSection(router, place.projectId, place.section)}
      onAdmin={() => router.push('/admin')}
      onSettings={() => router.push('/settings')}
    />
  );
}
