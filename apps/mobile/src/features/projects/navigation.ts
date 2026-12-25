import type { useRouter } from 'expo-router';

type Router = ReturnType<typeof useRouter>;
import type { ProjectSection } from './model/project-sections';
import { rememberPlace } from './model/last-place';

/** Opens one section of a project and remembers it for «كمّل من مكان ما وقفت». */
export function openSection(router: Router, projectId: string, section: ProjectSection): void {
  rememberPlace({ projectId, section });
  const params = { projectId };
  switch (section) {
    case 'map':
      router.push({ pathname: '/project/[projectId]', params });
      return;
    case 'drawings':
      router.push({ pathname: '/drawings/[projectId]', params });
      return;
    case 'review':
      router.push({ pathname: '/review/[projectId]', params });
      return;
    case 'crossConnection':
      router.push({ pathname: '/cross-connection/[projectId]', params });
      return;
    case 'workOrder':
      router.push({ pathname: '/work-order/[projectId]', params });
      return;
    case 'finance':
      router.push({ pathname: '/finance/[projectId]', params });
      return;
    case 'team':
      router.push({ pathname: '/team/[projectId]', params });
      return;
  }
}

/** Back to the screen before, or home when the screen was opened directly. */
export function goBack(router: Router): void {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
