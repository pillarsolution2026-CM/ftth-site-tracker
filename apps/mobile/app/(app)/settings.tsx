import { useRouter } from 'expo-router';
import { goBack } from '../../src/features/projects/navigation';
import { SettingsScreen } from '../../src/features/settings/SettingsScreen';

export default function Settings() {
  const router = useRouter();
  return <SettingsScreen onBack={() => goBack(router)} />;
}
