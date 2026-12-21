import { LoginForm } from '@/features/auth/components/login-form';
import { LoginHero } from '@/features/auth/components/login-hero';
import { MobileAppDownloadCard } from '@/features/auth/components/mobile-app-download';
import { ANDROID_APP, WEB_APP_PATH } from '@/shared/config/mobile-app';

export default function LoginPage() {
  return (
    <div className="mx-auto grid w-full max-w-5xl items-start gap-6 lg:grid-cols-[1.1fr_1fr]">
      <LoginHero />
      <div className="flex flex-col items-center gap-6">
        <LoginForm />
        <MobileAppDownloadCard app={ANDROID_APP} webAppPath={WEB_APP_PATH} />
      </div>
    </div>
  );
}
