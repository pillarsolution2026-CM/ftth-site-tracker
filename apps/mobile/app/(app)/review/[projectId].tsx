import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../src/features/auth/api/default-api';
import { useAuth } from '../../../src/features/auth/hooks/AuthProvider';
import { createAsBuiltReviewApi } from '../../../src/features/review/api/asbuilt-review-api';
import { createReviewApi } from '../../../src/features/review/api/review-api';
import { ReviewScreen } from '../../../src/features/review/components/ReviewScreen';

/**
 * «مراجعة الشغل» (ADR-073 step 2). Outside the project's layout on purpose: reviewing is online
 * and needs no offline drawing, so opening it never starts a bundle download.
 */
export default function Review() {
  const router = useRouter();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const { me } = useAuth();
  const api = useMemo(() => createReviewApi(authApi), []);
  const asBuiltApi = useMemo(() => createAsBuiltReviewApi(authApi), []);
  return (
    <ReviewScreen
      projectId={projectId}
      api={api}
      asBuilt={me ? { api: asBuiltApi, reviewerId: me.id } : undefined}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  );
}
