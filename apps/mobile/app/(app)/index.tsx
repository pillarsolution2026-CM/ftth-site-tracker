import { useRouter } from 'expo-router';
import { HomeSwitch } from '../../src/features/contractor/components/HomeSwitch';
import { portalApi, portalCache } from '../../src/features/contractor/default-deps';
import { useReturnCount } from '../../src/shared/navigation/use-return-count';

export default function Home() {
  const router = useRouter();
  const returns = useReturnCount();
  return (
    <HomeSwitch
      portalApi={portalApi}
      portalCache={portalCache}
      refreshKey={returns}
      onOpenProject={(projectId) =>
        router.push({ pathname: '/project/[projectId]', params: { projectId } })
      }
      onReviewProject={(projectId) =>
        router.push({ pathname: '/review/[projectId]', params: { projectId } })
      }
      onFinanceProject={(projectId) =>
        router.push({ pathname: '/finance/[projectId]', params: { projectId } })
      }
      onTeamProject={(projectId) =>
        router.push({ pathname: '/team/[projectId]', params: { projectId } })
      }
      onDrawingsProject={(projectId) =>
        router.push({ pathname: '/drawings/[projectId]', params: { projectId } })
      }
      onWorkOrderProject={(projectId) =>
        router.push({ pathname: '/work-order/[projectId]', params: { projectId } })
      }
      onAdmin={() => router.push('/admin')}
    />
  );
}
