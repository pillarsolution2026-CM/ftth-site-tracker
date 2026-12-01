import type { CertificateScope } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import { scopeText } from './certificate-materials.js';

const SITE = '00000000-0000-4000-8000-0000000000a1';
const MAIN = '00000000-0000-4000-8000-0000000000f1';

const scope = (over: Partial<CertificateScope> = {}): CertificateScope => ({
  siteIds: [SITE],
  cabinets: [],
  mainElements: [],
  addClientCuts: [],
  ...over,
});
const cabinet = (part: 'civil' | 'installation' | 'both', cabinetName = ' 1 - 4') => ({
  siteId: SITE,
  cabinetName,
  part,
});
describe('scopeText', () => {
  const cabinets = [cabinet('both', '1-4 '), cabinet('civil', '1-5')];
  const mainElements = [{ featureId: MAIN, part: 'both' as const }];
  it('names what is billed, then the cabinets', () => {
    expect(scopeText(scope({ cabinets }))).toBe('أعمال ثانوي : 1-4، 1-5');
    expect(scopeText(scope({ mainElements }))).toBe('أعمال رئيسي');
    expect(scopeText(scope({ cabinets, mainElements }))).toBe('أعمال ثانوي ورئيسي : 1-4، 1-5');
    expect(scopeText(scope())).toBe('—');
  });
});
