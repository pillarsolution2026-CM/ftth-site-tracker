import { View } from 'react-native';
import { useAuth } from '../../../../src/features/auth/hooks/AuthProvider';
import { projectNameOf } from '../../../../src/features/projects/model/project-sections';
import { goBack } from '../../../../src/features/projects/navigation';
import { useMemo } from 'react';
import * as Crypto from 'expo-crypto';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import type { AsBuiltDeps } from '../../../../src/features/asbuilt/hooks/useAsBuiltEditor';
import { CadScreen } from '../../../../src/features/cad/components/CadScreen';
import { useField } from '../../../../src/features/sync/hooks/FieldProvider';
import { currentGpsFix } from '../../../../src/shared/device/location';

export default function ProjectCad() {
  const router = useRouter();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const asBuilt = useMemo<AsBuiltDeps>(
    () => ({
      newId: () => Crypto.randomUUID(),
      now: () => new Date(),
      locate: () => currentGpsFix(),
    }),
    [],
  );
  const { me } = useAuth();
  const projectName = projectNameOf(me, projectId);
  // In front: the open drawing is refreshed quietly (contractors, recorded quantities…), and again
  // after a sync, network back or app back in front, until an update or another screen opens over
  // it (owner's iPhone trial, 2026-12-21). `siteMapFocused` returns the cleanup for leaving.
  const { siteMapFocused } = useField();
  useFocusEffect(siteMapFocused);
  return (
    <View style={{ flex: 1 }}>
      {/* The drawing fills the screen; its own top bar carries back and the project's name. */}
      <CadScreen
        asBuilt={asBuilt}
        onBack={() => goBack(router)}
        projectName={projectName}
        onUpdate={(featureId) =>
          router.push({
            pathname: '/project/[projectId]/update/[featureId]',
            params: { projectId, featureId },
          })
        }
        onPlanning={(drawingId) =>
          router.push({
            pathname: '/project/[projectId]/update/planning',
            params: { projectId, drawingId },
          })
        }
        onProposePoint={(featureId) =>
          router.push({
            pathname: '/project/[projectId]/propose/[featureId]',
            params: { projectId, featureId },
          })
        }
        onOpenPending={() =>
          router.push({ pathname: '/project/[projectId]/pending', params: { projectId } })
        }
      />
    </View>
  );
}
