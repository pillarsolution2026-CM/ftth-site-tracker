import { useMemo } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { backToProject } from '../../../../../src/shared/navigation/back-to-project';
import { useAuth } from '../../../../../src/features/auth/hooks/AuthProvider';
import { usePhotoCapture } from '../../../../../src/features/camera/hooks/usePhotoCapture';
import { useField } from '../../../../../src/features/sync/hooks/FieldProvider';
import { useBuiltState } from '../../../../../src/features/sync/hooks/useBuiltState';
import { withAddedFeatures } from '../../../../../src/features/sync/model/built-state';
import { UpdateWizardScreen } from '../../../../../src/features/update/components/UpdateWizardScreen';
import { currentGpsFix } from '../../../../../src/shared/device/location';

export default function UpdateFeature() {
  const router = useRouter();
  const { featureId, projectId } = useLocalSearchParams<{ featureId: string; projectId: string }>();
  const { bundle } = useField();
  const { me } = useAuth();
  const { composer, capture } = usePhotoCapture();
  // An element the supervisor added is recorded on at once, before the next refresh (ADR-097).
  const built = useBuiltState(bundle?.revision?.drawingId ?? null);
  const feature = withAddedFeatures(bundle?.features ?? [], built?.own ?? null).find(
    (candidate) => candidate.id === featureId,
  );
  const deps = useMemo(
    () => ({
      capturePhoto: capture,
      locate: () => currentGpsFix(),
      newId: () => Crypto.randomUUID(),
      now: () => new Date(),
      author: me?.displayName ?? '',
    }),
    [capture, me],
  );
  if (!feature) return null;
  return (
    <View style={{ flex: 1 }}>
      <UpdateWizardScreen
        target={{ kind: 'feature', feature }}
        deps={deps}
        onDone={() => backToProject(router, projectId)}
        onCancel={() => backToProject(router, projectId)}
      />
      {composer}
    </View>
  );
}
