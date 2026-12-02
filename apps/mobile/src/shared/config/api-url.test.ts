import { webApiUrl } from './api-url';

const at = (host: string, protocol = 'https:') => ({
  protocol,
  host,
  hostname: host.split(':')[0] ?? host,
});

describe('webApiUrl (ADR-072)', () => {
  it('uses the API host next to the page', () => {
    expect(webApiUrl(undefined, at('staging.ftthtracker.projectflow.site'))).toBe(
      'https://api.staging.ftthtracker.projectflow.site',
    );
    expect(webApiUrl('', at('ftthtracker.projectflow.site'))).toBe(
      'https://api.ftthtracker.projectflow.site',
    );
  });

  it('uses the build setting when there is one, without a trailing slash', () => {
    expect(webApiUrl('https://api.example.test/', at('app.example.test'))).toBe(
      'https://api.example.test',
    );
  });

  it("uses port 3001 of a developer's own machine", () => {
    expect(webApiUrl(undefined, at('localhost:8081', 'http:'))).toBe('http://localhost:3001');
  });
});
