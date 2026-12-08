import { describe, expect, it } from 'vitest';
import {
  CERTIFICATE_DOCUMENT_LABELS,
  CERTIFICATE_DOCUMENT_REQUIRED_LABELS,
  CertificateDocumentStatusSchema,
  documentSiteWord,
  formatDocumentTotal,
  normaliseDocumentLabel,
} from './certificate-documents.schemas.js';

describe('formatDocumentTotal', () => {
  it('writes the sample total of certificate 71 as in the letter', () => {
    expect(formatDocumentTotal('91798.577')).toBe('91,798.577');
  });

  it('pads to 3 decimals and rounds half-up beyond', () => {
    expect(formatDocumentTotal('1000')).toBe('1,000.000');
    expect(formatDocumentTotal('0.5')).toBe('0.500');
    expect(formatDocumentTotal('1234567.12345')).toBe('1,234,567.123');
    expect(formatDocumentTotal('2.0005')).toBe('2.001');
    expect(formatDocumentTotal('999.9995')).toBe('1,000.000');
  });

  it('keeps the sign', () => {
    expect(formatDocumentTotal('-1234.5')).toBe('-1,234.500');
  });
});

describe('labels', () => {
  it('matches the wording of the samples after normalisation', () => {
    const has = (text: string, label: keyof typeof CERTIFICATE_DOCUMENT_LABELS) =>
      normaliseDocumentLabel(text).includes(
        normaliseDocumentLabel(CERTIFICATE_DOCUMENT_LABELS[label]),
      );
    expect(has('بأجمالي قيمة (91,798.577) جنيه', 'total')).toBe(true);
    expect(has('أمر تكلیف رقم (15)', 'workOrder')).toBe(true); // Persian yeh, as Word often stores it
    expect(has('شھادة', 'workOrder')).toBe(false);
    expect(has('أمر تكليف رقم (15)', 'workOrder')).toBe(true);
    expect(has('الخاصة بسنترال: العوجة', 'central')).toBe(true);
    expect(has('محافظة شمال سيناء', 'governorate')).toBe(true);
    expect(has('لمواقع (ام شيحان)', 'sites')).toBe(true);
  });

  it('requires the certificate number in every type', () => {
    for (const labels of Object.values(CERTIFICATE_DOCUMENT_REQUIRED_LABELS)) {
      expect(labels).toContain('certificateNumber');
    }
  });
});

describe('CertificateDocumentStatusSchema', () => {
  it('accepts a type with no template yet', () => {
    expect(
      CertificateDocumentStatusSchema.parse({
        type: 'handover',
        templateReady: false,
        templateMissing: [],
        edited: null,
        pdf: null,
      }).type,
    ).toBe('handover');
  });
});

describe('documentSiteWord (ADR-076)', () => {
  it('is «موقع» for one site, «مواقع» for more, and nothing with no site', () => {
    expect(documentSiteWord(1)).toBe('موقع');
    expect(documentSiteWord(2)).toBe('مواقع');
    expect(documentSiteWord(11)).toBe('مواقع');
    expect(documentSiteWord(0)).toBeNull();
  });
});
