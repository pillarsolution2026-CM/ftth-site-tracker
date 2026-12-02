/**
 * WatermelonDB 0.28's Android module reads `BuildConfig.DEBUG`, but Android Gradle Plugin 9 no
 * longer generates `BuildConfig` for libraries unless the module asks for it (the global
 * `android.defaults.buildfeatures.buildconfig` switch is gone). Turn it on for that module only,
 * in the root build.gradle that prebuild / EAS generate.
 */
const { withProjectBuildGradle } = require('expo/config-plugins');

const MARKER = '// with-watermelondb-buildconfig';
const SNIPPET = `
${MARKER}
subprojects { sub ->
  if (sub.name == 'nozbe_watermelondb') {
    sub.plugins.withId('com.android.library') {
      sub.extensions.getByName('android').buildFeatures.buildConfig = true
    }
  }
}
`;

module.exports = function withWatermelonDbBuildConfig(config) {
  return withProjectBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes(MARKER)) {
      mod.modResults.contents += SNIPPET;
    }
    return mod;
  });
};
