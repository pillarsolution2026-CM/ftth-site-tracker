const { apiUrlFor, easArgs, STAGING_API_URL } = require('./update-staging');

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

describe('eas update arguments', () => {
  it('passes the arguments as they are outside Windows', () => {
    expect(easArgs(['--message', 'two words'], 'linux').slice(-2)).toEqual([
      '--message',
      'two words',
    ]);
  });

  it('quotes each argument on Windows, so a message with spaces stays one argument', () => {
    const args = easArgs(['--message', 'المالية: رسالة "مفيش عقد"'], 'win32');
    expect(args[0]).toBe('"update"');
    expect(args.slice(-2)).toEqual(['"--message"', '"المالية: رسالة \\"مفيش عقد\\""']);
  });
});
