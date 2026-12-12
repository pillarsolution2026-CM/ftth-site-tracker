import { useEffect } from 'react';
import { useAuth } from '../../auth/hooks/AuthProvider';
import type { LastPlace } from '../../projects/model/last-place';
import { ProjectsScreen } from '../../projects/components/ProjectsScreen';
import type { PortalCache } from '../model/portal-cache';
import { ContractorScreen, type PortalSource } from './ContractorScreen';

/**
 * Home after sign-in. A contractor account (`/me.contractor`, ADR-053) gets only the read-only
 * contractor screen: no projects, drawings, update flow or sync. Everyone else is unchanged.
 */
export function HomeSwitch({
  onOpenProject,
  onContinue,
  onAdmin,
  onSettings,
  portalApi,
  portalCache,
  refreshKey = 0,
}: {
  /** Opens the project page (or the map straight away when it is the user's only section). */
  onOpenProject: (projectId: string) => void;
  onContinue?: (place: LastPlace) => void;
  /** «الإدارة» (ADR-074 part 3), platform admin only. */
  onAdmin?: () => void;
  onSettings?: () => void;
  portalApi: PortalSource;
  portalCache: PortalCache;
  /** Changes when home comes back into view (useReturnCount): the projects are read again. */
  refreshKey?: number;
}) {
  const { me, refreshMe } = useAuth();
  useEffect(() => {
    if (refreshKey > 0) void refreshMe();
  }, [refreshKey, refreshMe]);
  if (me?.contractor) return <ContractorScreen api={portalApi} cache={portalCache} />;
  return (
    <ProjectsScreen
      onOpen={onOpenProject}
      onContinue={onContinue}
      onAdmin={onAdmin}
      onSettings={onSettings}
    />
  );
}
