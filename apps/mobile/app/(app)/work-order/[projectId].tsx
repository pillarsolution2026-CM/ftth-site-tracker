import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../src/features/auth/api/default-api';
import { createWorkOrdersApi } from '../../../src/features/work-orders/api/work-orders-api';
import { WorkOrderScreen } from '../../../src/features/work-orders/components/WorkOrderScreen';
import { useReturnCount } from '../../../src/shared/navigation/use-return-count';

/** «أمر التكليف» of a project (ADR-075): make it, or edit it with its sites and attachments. */
export default function WorkOrder() {
  const router = useRouter();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const api = useMemo(() => createWorkOrdersApi(authApi), []);
  const returns = useReturnCount();
  return (
    <WorkOrderScreen
      projectId={projectId}
      api={api}
      refreshKey={returns}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  );
}
