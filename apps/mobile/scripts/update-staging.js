// Publishes an EAS Update to the `staging` channel (docs/MOBILE-UPDATES.md).
//
// `eas.json` gives EXPO_PUBLIC_API_URL to builds only, not to updates. Update 01a25ea3 (2026-12-10)
// went out without it, so every 0.3.0 phone threw "EXPO_PUBLIC_API_URL must use https" on launch and
// fell back to its old bundle. This script always sets the staging API before calling `eas update`.
const { spawnSync } = require('node:child_process');

const STAGING_API_URL = 'https://api.staging.ftthtracker.projectflow.site';

/** The API URL baked into the update: the given one if any, else staging; https only. */
function apiUrlFor(env) {
  const url = env.EXPO_PUBLIC_API_URL || STAGING_API_URL;
  if (!url.startsWith('https://')) {
    throw new Error(`EXPO_PUBLIC_API_URL must use https for an update, got ${url}`);
  }
  return url;
}

/**
 * The `eas update` arguments. On Windows `eas` is a .cmd file, so it runs through the shell, which
 * splits on spaces: each argument is quoted there, or `--message "two words"` reaches eas as two.
 */
function easArgs(args, platform) {
  const all = ['update', '--channel', 'staging', '--environment', 'preview', '--non-interactive'];
  all.push(...args);
  if (platform !== 'win32') return all;
  return all.map((arg) => `"${arg.replace(/"/g, '\\"')}"`);
}

function main(args) {
  const env = { ...process.env, EXPO_PUBLIC_API_URL: apiUrlFor(process.env) };
  const result = spawnSync('eas', easArgs(args, process.platform), {
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32',
  });
  process.exit(result.status ?? 1);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { apiUrlFor, easArgs, STAGING_API_URL };
