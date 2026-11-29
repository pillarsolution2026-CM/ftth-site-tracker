import { describe, expect, it } from 'vitest';
import { cellHasInvoiceLabel, normaliseInvoiceLabel } from './invoice-template.schemas.js';

describe('invoice template labels (ADR-063 part 5-A)', () => {
  it('matches the labels with the value written in the same cell', () => {
    expect(cellHasInvoiceLabel('أمر تكليف : 13', 'workOrder')).toBe(true);
    expect(cellHasInvoiceLabel('فاتورة رقم ( 55 )', 'invoiceNumber')).toBe(true);
    expect(cellHasInvoiceLabel('سنترال : بغداد', 'central')).toBe(true);
  });

  it('accepts small spelling variations of the section titles', () => {
    expect(cellHasInvoiceLabel('أولآ : الأعمال المدنية', 'civilSection')).toBe(true);
    expect(cellHasInvoiceLabel('ثانيآ : التركيبات', 'installationSection')).toBe(true);
    expect(cellHasInvoiceLabel('الإجمالي', 'total')).toBe(true);
  });

  it('does not match other text', () => {
    expect(cellHasInvoiceLabel('ثانيآ : التركيبات', 'civilSection')).toBe(false);
    expect(normaliseInvoiceLabel('  أ إ آ  ')).toBe('ااا');
  });
});
