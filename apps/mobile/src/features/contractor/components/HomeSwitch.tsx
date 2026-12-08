import { useEffect } from 'react';
import { useAuth } from '../../auth/hooks/AuthProvider';
import { ProjectsScreen } from '../../projects/components/ProjectsScreen';
import type { PortalCache } from '../model/portal-cache';
import { ContractorScreen, type PortalSource } from './ContractorScreen';

/**
 * Home after sign-in. A contractor account (`/me.contractor`, ADR-053) gets only the read-only
 * contractor screen: no projects, drawings, update flow or sync. Everyone else is unchanged.
 */
export function HomeSwitch({
  onOpenProject,
  onReviewProject,
  onFinanceProject,
  onTeamProject,
  onDrawingsProject,
  onWorkOrderProject,
  onAdmin,
  portalApi,
  portalCache,
  refreshKey = 0,
}: {
  onOpenProject: (projectId: string) => void;
  /** «مراجعة الشغل» (ADR-073 step 2), offered to reviewers only. */
  onReviewProject?: (projectId: string) => void;
  /** «المستخلصات والحصر» (ADR-074 part 2), offered to admins and PMs only. */
  onFinanceProject?: (projectId: string) => void;
  /** «فريق المشروع» (ADR-074 part 3-A), offered to admins and PMs only. */
  onTeamProject?: (projectId: string) => void;
  onDrawingsProject?: (projectId: string) => void;
  /** «أمر التكليف» (ADR-075), offered to admins and PMs only. */
  onWorkOrderProject?: (projectId: string) => void;
  /** «الإدارة» (ADR-074 part 3), platform admin only. */
  onAdmin?: () => void;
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
      onReview={onReviewProject}
      onFinance={onFinanceProject}
      onTeam={onTeamProject}
      onDrawings={onDrawingsProject}
      onWorkOrder={onWorkOrderProject}
      onAdmin={onAdmin}
    />
  );
}
