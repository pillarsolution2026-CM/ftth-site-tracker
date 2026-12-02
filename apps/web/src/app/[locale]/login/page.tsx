import { LoginForm } from '@/features/auth/components/login-form';
import { MobileAppDownloadCard } from '@/features/auth/components/mobile-app-download';
import { ANDROID_APP, WEB_APP_PATH } from '@/shared/config/mobile-app';

export default function LoginPage() {
  return (
    <div className="flex flex-col items-center gap-6">
      <LoginForm />
      <MobileAppDownloadCard app={ANDROID_APP} webAppPath={WEB_APP_PATH} />
    </div>
  );
}
