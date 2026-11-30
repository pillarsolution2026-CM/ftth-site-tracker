import { describe, expect, it } from 'vitest';
import { adminUpstreamPath } from './admin-proxy-path';

describe('adminUpstreamPath', () => {
  it('maps admin resources under /admin', () => {
    expect(adminUpstreamPath(['projects'])).toBe('/admin/projects');
    expect(adminUpstreamPath(['contracts'])).toBe('/admin/contracts');
    expect(adminUpstreamPath(['contractors'])).toBe('/admin/contractors');
    expect(adminUpstreamPath(['contracts', 'abc', 'attachments', 'def'])).toBe(
      '/admin/contracts/abc/attachments/def',
    );
    expect(adminUpstreamPath(['users', 'abc', 'deactivate'])).toBe('/admin/users/abc/deactivate');
  });

  it('maps the contract invoice template (ADR-063 part 5-A)', () => {
    expect(adminUpstreamPath(['contracts', 'abc', 'invoice-template'])).toBe(
      '/admin/contracts/abc/invoice-template',
    );
  });

  it('maps the contract document templates (ADR-064)', () => {
    for (const type of ['warranty', 'sectorLetter', 'handover']) {
      expect(adminUpstreamPath(['contracts', 'abc', 'document-templates', type])).toBe(
        `/admin/contracts/abc/document-templates/${type}`,
      );
    }
    expect(adminUpstreamPath(['contracts', 'abc', 'document-templates'])).toBe(
      '/admin/contracts/abc/document-templates',
    );
  });

  it('rejects other resources and path tricks', () => {
    expect(adminUpstreamPath([])).toBeNull();
    expect(adminUpstreamPath(['auth', 'login'])).toBeNull();
    expect(adminUpstreamPath(['projects', '..', '..', 'auth'])).toBeNull();
    expect(adminUpstreamPath(['users', 'a/b'])).toBeNull();
    expect(adminUpstreamPath(['users', '%2e%2e'])).toBeNull();
  });

  it('exposes only the two element-groups paths (ADR-056)', () => {
    expect(adminUpstreamPath(['element-groups'])).toBe('/admin/element-groups');
    expect(adminUpstreamPath(['element-groups', 'route_general'])).toBe(
      '/admin/element-groups/route_general',
    );
    expect(adminUpstreamPath(['element-groups', 'planning'])).toBe(
      '/admin/element-groups/planning',
    );
    expect(adminUpstreamPath(['element-groups', 'nope'])).toBeNull();
    expect(adminUpstreamPath(['element-groups', '..'])).toBeNull();
    expect(adminUpstreamPath(['element-groups', 'box', 'extra'])).toBeNull();
  });

  it('exposes only the three materials paths (ADR-065)', () => {
    expect(adminUpstreamPath(['materials'])).toBe('/admin/materials');
    expect(adminUpstreamPath(['materials', 'choice'])).toBe('/admin/materials/choice');
    expect(adminUpstreamPath(['materials', 'base'])).toBe('/admin/materials/base');
    expect(adminUpstreamPath(['materials', 'other'])).toBeNull();
    expect(adminUpstreamPath(['materials', '..'])).toBeNull();
    expect(adminUpstreamPath(['materials', 'choice', 'x'])).toBeNull();
  });

  it('maps the contract materials sheet (ADR-065)', () => {
    expect(adminUpstreamPath(['contracts', 'abc', 'materials'])).toBe(
      '/admin/contracts/abc/materials',
    );
    expect(adminUpstreamPath(['contracts', 'abc', 'materials', 'sheet'])).toBe(
      '/admin/contracts/abc/materials/sheet',
    );
  });
});
