const { fixMainApplication } = require('./with-watermelondb-android');

/** The head of MainApplication.kt as Expo SDK 58 prebuild writes it (trimmed). */
const TEMPLATE = `package com.ftth.sitetracker

import android.app.Application
import com.facebook.react.PackageList

class MainApplication : Application(), ReactApplication {
  override val reactHost: ReactHost by lazy {
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // add(MyReactNativePackage())
        }
    )
  }
}
`;

/** What @morrowdigital/watermelondb-expo-plugin 2.3.3 leaves when it ran first. */
const AFTER_MORROW = TEMPLATE.replace(
  'import android.app.Application',
  `
import android.app.Application
import com.nozbe.watermelondb.jsi.WatermelonDBJSIPackage;
import com.facebook.react.bridge.JSIModulePackage;        
`,
);

describe('with-watermelondb-android: MainApplication', () => {
  it('registers the JSI package and drops the removed JSIModulePackage import', () => {
    const out = fixMainApplication(AFTER_MORROW);
    expect(out).not.toContain('JSIModulePackage');
    expect(out).toContain('import com.nozbe.watermelondb.jsi.WatermelonDBJSIPackage');
    expect(out).toContain(
      'PackageList(this).packages.apply {\n          add(WatermelonDBJSIPackage())',
    );
  });

  it('works when it runs first too, and twice gives the same file', () => {
    const once = fixMainApplication(TEMPLATE);
    expect(once).toContain('import com.nozbe.watermelondb.jsi.WatermelonDBJSIPackage');
    expect(once.match(/add\(WatermelonDBJSIPackage\(\)\)/g)).toHaveLength(1);
    expect(fixMainApplication(once)).toBe(once);
  });

  it('fails loudly when the template has no package list to add to', () => {
    expect(() => fixMainApplication('class MainApplication')).toThrow('package list not found');
  });
});
