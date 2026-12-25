import { Stack, useRouter } from 'expo-router';
import { LeaveGuardProvider } from '../../src/shared/ui/DiscardConfirm';
import { useAuth } from '../../src/features/auth/hooks/AuthProvider';

export default function AppLayout() {
  const { me } = useAuth();
  const router = useRouter();
  return (
    // Leaving a screen with something typed asks first (owner trial 2026-12-21).
    <LeaveGuardProvider back={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="settings" />
        {/* A contractor account (ADR-053) never reaches projects, drawings, updates or sync. */}
        <Stack.Protected guard={!me?.contractor}>
          <Stack.Screen name="overview/[projectId]" />
          <Stack.Screen name="project/[projectId]" />
          <Stack.Screen name="finance/[projectId]" />
          <Stack.Screen name="team/[projectId]" />
          <Stack.Screen name="drawings/[projectId]" />
          <Stack.Screen name="cross-connection/[projectId]" />
        </Stack.Protected>
        {/* «الإدارة» (ADR-074 part 3) is for platform admins; the server refuses anyone else too. */}
        <Stack.Protected guard={me?.isAdmin === true && !me.contractor}>
          <Stack.Screen name="admin" />
        </Stack.Protected>
      </Stack>
    </LeaveGuardProvider>
  );
}
