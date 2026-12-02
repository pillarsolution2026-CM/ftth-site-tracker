/**
 * WatermelonDB 0.28 on React Native 0.88 / Android Gradle Plugin 9 (the native build of the app).
 *
 * 1. Its Android module reads `BuildConfig.DEBUG`, but AGP 9 no longer generates `BuildConfig`
 *    for libraries unless the module asks for it (the global
 *    `android.defaults.buildfeatures.buildconfig` switch is gone): turn it on for that module.
 * 2. `@morrowdigital/watermelondb-expo-plugin` was written for the old app template: it imports
 *    `com.facebook.react.bridge.JSIModulePackage` (removed from React Native) and registers the
 *    JSI package through `getJSIModulePackage()`, which the new template no longer has. In 0.28
 *    `WatermelonDBJSIPackage` is a plain `ReactPackage`: drop the dead import and add the package
 *    to the app's package list, so `jsi: true` (src/features/sync/db/native-database.ts) finds it.
 *
 * Idempotent, and correct whichever runs first, this plugin or the morrowdigital one.
 */
const { withMainApplication, withProjectBuildGradle } = require('expo/config-plugins');

const GRADLE_MARKER = '// with-watermelondb-android: BuildConfig';
const GRADLE_SNIPPET = `
${GRADLE_MARKER}
subprojects { sub ->
  if (sub.name == 'nozbe_watermelondb') {
    sub.plugins.withId('com.android.library') {
      sub.extensions.getByName('android').buildFeatures.buildConfig = true
    }
  }
}
`;

const JSI_IMPORT = 'import com.nozbe.watermelondb.jsi.WatermelonDBJSIPackage';
const DEAD_IMPORT = /^\s*import com\.facebook\.react\.bridge\.JSIModulePackage;?\s*$/m;
const PACKAGE_ADD = 'add(WatermelonDBJSIPackage())';
const PACKAGE_ANCHOR = 'PackageList(this).packages.apply {';

function fixMainApplication(contents) {
  let out = contents.replace(DEAD_IMPORT, '');
  if (!out.includes(JSI_IMPORT)) {
    out = out.replace(
      'import android.app.Application',
      `import android.app.Application\n${JSI_IMPORT}`,
    );
  }
  if (!out.includes(PACKAGE_ADD)) {
    if (!out.includes(PACKAGE_ANCHOR)) {
      throw new Error('with-watermelondb-android: package list not found in MainApplication');
    }
    out = out.replace(PACKAGE_ANCHOR, `${PACKAGE_ANCHOR}\n          ${PACKAGE_ADD}`);
  }
  return out;
}

module.exports = function withWatermelonDbAndroid(config) {
  config = withProjectBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes(GRADLE_MARKER)) {
      mod.modResults.contents += GRADLE_SNIPPET;
    }
    return mod;
  });
  return withMainApplication(config, (mod) => {
    mod.modResults.contents = fixMainApplication(mod.modResults.contents);
    return mod;
  });
};

module.exports.fixMainApplication = fixMainApplication;
