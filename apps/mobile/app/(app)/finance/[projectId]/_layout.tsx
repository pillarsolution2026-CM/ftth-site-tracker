import { Stack } from 'expo-router';

/** The certificate and takeoff screens of one project (ADR-074 part 2): online, no offline bundle. */
export default function FinanceLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
