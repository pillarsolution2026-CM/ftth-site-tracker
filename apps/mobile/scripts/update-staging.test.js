const { apiUrlFor, STAGING_API_URL } = require('./update-staging');

describe('staging EAS Update API URL', () => {
  it('uses the staging API when none is set, so the update never ships without one', () => {
    expect(apiUrlFor({})).toBe(STAGING_API_URL);
    expect(STAGING_API_URL.startsWith('https://')).toBe(true);
  });

  it('keeps an https URL that is given', () => {
    expect(apiUrlFor({ EXPO_PUBLIC_API_URL: 'https://api.example.test' })).toBe(
      'https://api.example.test',
    );
  });

  it('refuses a plain http URL, which would crash release apps on launch', () => {
    expect(() => apiUrlFor({ EXPO_PUBLIC_API_URL: 'http://10.0.2.2:3001' })).toThrow(/https/);
  });
});
