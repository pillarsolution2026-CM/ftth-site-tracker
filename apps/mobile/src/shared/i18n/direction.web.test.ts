import { applyDirection } from './direction.web';

const page = () => ({ dir: '', lang: '' }) as unknown as HTMLElement;

describe('applyDirection on the web (ADR-072)', () => {
  it('turns the page right-to-left for Arabic, at once and with no restart', () => {
    const root = page();
    expect(applyDirection('ar', root)).toBe(false);
    expect(root.dir).toBe('rtl');
    expect(root.lang).toBe('ar');
  });

  it('turns it back left-to-right for English and French', () => {
    const root = page();
    applyDirection('ar', root);
    expect(applyDirection('fr', root)).toBe(false);
    expect(root.dir).toBe('ltr');
    expect(root.lang).toBe('fr');
  });
});
