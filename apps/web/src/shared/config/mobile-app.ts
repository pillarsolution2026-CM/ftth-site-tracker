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
 * EAS build 6bed350c (preview profile, channel staging, project @pillarsolution2026), 2026-12-03:
 * version 0.2.0 with the share module of ADR-074 part 2-B. Signed with a new key: uninstall 0.1.0
 * first.
 */
export const ANDROID_APP: MobileAppDownload | null = {
  version: '0.2.0',
  url: 'https://expo.dev/artifacts/eas/bZ1L3DPutMIXmYqlds74EIBLh4xQw9vEu2onsyb_sJQ.apk',
};

/**
 * The same supervisor app built for the browser (ADR-072), served by this web app under /field/.
 * Offered next to the Android app, never instead of it: the supervisor chooses. Null hides it.
 */
export const WEB_APP_PATH: string | null = '/field/';
