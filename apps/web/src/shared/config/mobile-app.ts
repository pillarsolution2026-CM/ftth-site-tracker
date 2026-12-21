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
 * EAS build bf0e4998 (preview profile, channel staging, project @pillarsolution2026), 2026-12-21:
 * version 0.4.0 / versionCode 4 built from 4a327fd (#154): the app is «مستخلصي» with its new icon
 * and brand look. Same signing key as 7d02dc88 and a higher version code: it installs over it.
 */
export const ANDROID_APP: MobileAppDownload | null = {
  version: '0.4.0',
  url: 'https://expo.dev/artifacts/eas/23p1x1cOTpJx3oz67S1gsdHBfMQVBc44VzoI6-U2GDs.apk',
};

/**
 * The same supervisor app built for the browser (ADR-072), served by this web app under /field/.
 * Offered next to the Android app, never instead of it: the supervisor chooses. Null hides it.
 */
export const WEB_APP_PATH: string | null = '/field/';
