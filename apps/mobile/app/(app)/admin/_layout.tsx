import { Stack } from 'expo-router';

/** «الإدارة» (ADR-074 part 3): platform-admin screens, online only. */
export default function AdminLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
