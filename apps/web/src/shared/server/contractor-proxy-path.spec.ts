import { describe, expect, it } from 'vitest';
import { contractorUpstreamPath } from './contractor-proxy-path';

const ID = '7a000000-0000-4000-8000-000000000002';

describe('contractorUpstreamPath', () => {
  it('exposes /contractor/me', () => {
    expect(contractorUpstreamPath(['me'])).toBe('/contractor/me');
    expect(contractorUpstreamPath([])).toBeNull();
    expect(contractorUpstreamPath(['me', 'x'])).toBeNull();
    expect(contractorUpstreamPath(['..'])).toBeNull();
    expect(contractorUpstreamPath(['other'])).toBeNull();
  });

  it('exposes only the contractor’s own certificate routes (ADR-063 part 6)', () => {
    expect(contractorUpstreamPath(['me', 'certificates'])).toBe('/contractor/me/certificates');
    expect(contractorUpstreamPath(['me', 'certificates', ID])).toBe(
      `/contractor/me/certificates/${ID}`,
    );
    expect(contractorUpstreamPath(['me', 'certificates', ID, 'certificate.xlsx'])).toBe(
      `/contractor/me/certificates/${ID}/certificate.xlsx`,
    );
    expect(contractorUpstreamPath(['me', 'certificates', ID, 'certificate.pdf'])).toBe(
      `/contractor/me/certificates/${ID}/certificate.pdf`,
    );
    expect(contractorUpstreamPath(['me', 'certificates', 'x'])).toBeNull();
    expect(contractorUpstreamPath(['me', 'certificates', ID, 'other'])).toBeNull();
    expect(contractorUpstreamPath(['me', 'certificates', ID, 'certificate.pdf', 'x'])).toBeNull();
    expect(contractorUpstreamPath(['me', 'other'])).toBeNull();
  });
});
