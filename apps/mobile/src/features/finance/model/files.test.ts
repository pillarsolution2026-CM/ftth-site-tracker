import { ApiError } from '../../auth/api/api-client';
import { ShareUnavailableError } from '../../../shared/device/share-file';
import {
  certificateFileInfo,
  contractorErrorKey,
  contractorFileInfo,
  fileErrorKey,
  isContractorVersionChanged,
} from './files';

const conflict = (reason: string) => new ApiError('CONFLICT', 409, undefined, { reason });

describe('file names (as the web names them)', () => {
  it('names each file of a client certificate version', () => {
    expect(certificateFileInfo(4, 2, { kind: 'invoice' }).name).toBe('invoice-4-v2.xlsx');
    expect(certificateFileInfo(4, 2, { kind: 'sheet', sheet: 'installation' }).name).toBe(
      'certificate-4-v2-installations.xlsx',
    );
    expect(certificateFileInfo(4, 2, { kind: 'materials' }).name).toBe(
      'certificate-4-v2-materials.xlsx',
    );
    expect(certificateFileInfo(4, 2, { kind: 'word', type: 'warranty' })).toEqual({
      name: 'warranty-4-v2.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    expect(certificateFileInfo(4, 2, { kind: 'pdf', type: 'handover' }).mimeType).toBe(
      'application/pdf',
    );
    expect(contractorFileInfo(3, 1, 'pdf').name).toBe('contractor-certificate-3-v1.pdf');
  });
});

describe('fileErrorKey', () => {
  it('explains each family with its own reasons', () => {
    expect(fileErrorKey(conflict('TEMPLATE_MISSING'), 'invoice')).toBe(
      'certificates.invoice.reasons.TEMPLATE_MISSING',
    );
    expect(fileErrorKey(conflict('NOTHING_OF_KIND'), 'sheet')).toBe(
      'certificates.sheets.reasons.NOTHING_OF_KIND',
    );
    expect(fileErrorKey(conflict('NOTHING_OF_KIND'), 'materials')).toBe(
      'certificates.materials.reasons.NOTHING_OF_KIND',
    );
    expect(fileErrorKey(conflict('PDF_MISSING'), 'pdf')).toBe(
      'certificates.documents.reasons.PDF_MISSING',
    );
    expect(fileErrorKey(conflict('VERSION_NOT_FOUND'), 'contractor')).toBe(
      'contractorCertificates.reasons.VERSION_NOT_FOUND',
    );
  });

  it('tells the converter, an old app, offline and the rest apart', () => {
    const converter = new ApiError('INTERNAL', 503, undefined, { reason: 'CONVERTER_UNAVAILABLE' });
    expect(fileErrorKey(converter, 'pdf')).toBe('certificates.documents.converterUnavailable');
    expect(fileErrorKey(converter, 'contractor')).toBe(
      'contractorCertificates.reasons.CONVERTER_UNAVAILABLE',
    );
    expect(fileErrorKey(new ShareUnavailableError(), 'invoice')).toBe('mobileFinance.updateApp');
    expect(fileErrorKey(new ApiError('NETWORK', 0), 'invoice')).toBe('mobileFinance.offline');
    expect(fileErrorKey(conflict('PDF_MISSING'), 'invoice')).toBe('mobileFinance.fileFailed');
  });
});

describe('contractor errors', () => {
  it('reads the contractor 409 reasons', () => {
    expect(contractorErrorKey(conflict('CONTRACTOR_NOT_REGISTERED'))).toBe(
      'contractorCertificates.reasons.CONTRACTOR_NOT_REGISTERED',
    );
    expect(contractorErrorKey(new Error('x'))).toBe('mobileFinance.failed');
    expect(isContractorVersionChanged(conflict('VERSION_CHANGED'))).toBe(true);
    expect(isContractorVersionChanged(conflict('NOT_DRAFT'))).toBe(false);
  });
});
