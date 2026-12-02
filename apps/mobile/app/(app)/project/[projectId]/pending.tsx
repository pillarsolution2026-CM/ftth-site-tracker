import { useMemo } from 'react';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { backToProject } from '../../../../src/shared/navigation/back-to-project';
import { PendingScreen } from '../../../../src/features/sync/components/PendingScreen';

export default function Pending() {
  const router = useRouter();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  // ADR-071: a returned line is corrected from «في الانتظار», offline.
  const correctionDeps = useMemo(
    () => ({ newId: () => Crypto.randomUUID(), now: () => new Date() }),
    [],
  );
  return (
    <PendingScreen
      onBack={() => backToProject(router, projectId)}
      correctionDeps={correctionDeps}
    />
  );
}
