// Extends app.json. The web build of the supervisor app (ADR-072) is served under a sub-path of the
// web domain (`/field`); `FTTH_WEB_BASE_URL` is set only by `pnpm export:web`, so the Android app and
// its EAS builds and updates read exactly app.json.
module.exports = ({ config }) => {
  const baseUrl = process.env.FTTH_WEB_BASE_URL;
  if (!baseUrl) return config;
  return { ...config, experiments: { ...config.experiments, baseUrl } };
};
