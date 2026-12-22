/**
 * The supervisor's Android app offered for download on the login page (owner 2026-12-02).
 *
 * A direct link to the APK EAS built (`eas build --profile preview`). The app updates itself over
 * the air (EAS Update, docs/MOBILE-UPDATES.md), so this changes only with a new native build:
 * set the build's artifact URL and its `version` from apps/mobile/app.json. Null hides the card.
 */
export interface MobileAppDownload {
  /** Version name of the build (apps/mobile/app.json `version`). */
  version: string;
  /** Direct https link to the .apk. */
  url: string;
}

/**
 * EAS build 0109fdfb (preview profile, channel staging, project @pillarsolution2026), 2026-12-22:
 * version 0.4.0 / versionCode 4 rebuilt from main 9512993 (#157), so a fresh install already has
 * «ملء الشاشة» for the drawings. Same key and version code as bf0e4998: it installs over it.
 */
export const ANDROID_APP: MobileAppDownload | null = {
  version: '0.4.0',
  url: 'https://expo.dev/artifacts/eas/dGF6PCuWo2L1Du_jHNnYa68IuU9XV_Jgrb_7Ie0V8HM.apk',
};

/**
 * The same supervisor app built for the browser (ADR-072), served by this web app under /field/.
 * Offered next to the Android app, never instead of it: the supervisor chooses. Null hides it.
 */
export const WEB_APP_PATH: string | null = '/field/';
