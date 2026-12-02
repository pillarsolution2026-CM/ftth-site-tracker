import { useMemo } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { backToProject } from '../../../../../src/shared/navigation/back-to-project';
import { useAuth } from '../../../../../src/features/auth/hooks/AuthProvider';
import { usePhotoCapture } from '../../../../../src/features/camera/hooks/usePhotoCapture';
import { ProposePointScreen } from '../../../../../src/features/placement/components/ProposePointScreen';
import { canProposePoint } from '../../../../../src/features/placement/model/gps-proposal';
import { useField } from '../../../../../src/features/sync/hooks/FieldProvider';
import { watchGpsFix } from '../../../../../src/shared/device/location';

export default function ProposePoint() {
  const router = useRouter();
  const { featureId, projectId } = useLocalSearchParams<{ featureId: string; projectId: string }>();
  const { bundle } = useField();
  const { me } = useAuth();
  const { composer, capture } = usePhotoCapture();
  const feature = bundle?.features.find((candidate) => candidate.id === featureId);
  const deps = useMemo(
    () => ({
      capturePhoto: capture,
      watch: watchGpsFix,
      newId: () => Crypto.randomUUID(),
      now: () => new Date(),
      author: me?.displayName ?? '',
    }),
    [capture, me],
  );
  if (!feature || !canProposePoint(feature.type)) return null;
  return (
    <View style={{ flex: 1 }}>
      <ProposePointScreen
        feature={feature}
        deps={deps}
        onDone={() => backToProject(router, projectId)}
        onCancel={() => backToProject(router, projectId)}
      />
      {composer}
    </View>
  );
}
