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
 * EAS build a6e20673 (preview profile, channel staging, project @pillarsolution2026), 2026-12-12:
 * version 0.3.0 rebuilt from main a067c6a, so a fresh install already has the clearer navigation,
 * step-by-step drawings and dark mode. Same key and version code as 727ea7ed: it installs over it.
 */
export const ANDROID_APP: MobileAppDownload | null = {
  version: '0.3.0',
  url: 'https://expo.dev/artifacts/eas/kcAgBj7-PN7hHDlFfBQFDQJkRmx7-4Ql4fpMYzrWJD4.apk',
};

/**
 * The same supervisor app built for the browser (ADR-072), served by this web app under /field/.
 * Offered next to the Android app, never instead of it: the supervisor chooses. Null hides it.
 */
export const WEB_APP_PATH: string | null = '/field/';
