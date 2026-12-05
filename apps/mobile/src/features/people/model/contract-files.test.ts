import { ApiError } from '../../auth/api/api-client';
import { PickerUnavailableError } from '../../../shared/device/pick-file';
import { fileActionErrorKey, megabytes, tooBig } from './contract-files';

const file = (size: number | null) => ({ name: 'a', size, mimeType: 'x', uri: 'file:///a' });

describe('contract files model (ADR-074 part 5-D1)', () => {
  it('checks the size only when the phone knows it', () => {
    expect(tooBig(file(6 * 1048576), 5 * 1048576)).toBe(true);
    expect(tooBig(file(1024), 5 * 1048576)).toBe(false);
    expect(tooBig(file(null), 5 * 1048576)).toBe(false);
    expect(tooBig(file(6 * 1048576), null)).toBe(false);
    expect(megabytes(5 * 1048576)).toBe('5 MB');
  });

  it("answers the web's words for each refusal", () => {
    const refused = (code: string, status: number, reason?: string) =>
      new ApiError(code as never, status, 'x', reason ? { reason } : undefined);
    expect(fileActionErrorKey(refused('VALIDATION_FAILED', 400, 'NOT_XLSX'), 'xlsx')).toBe(
      'admin.contracts.invoiceTemplate.onlyXlsx',
    );
    expect(fileActionErrorKey(refused('VALIDATION_FAILED', 400, 'NOT_DOCX'), 'docx')).toBe(
      'certificates.documents.onlyDocx',
    );
    expect(fileActionErrorKey(refused('UNSUPPORTED_FILE', 415), 'pdf')).toBe('attachments.onlyPdf');
    expect(fileActionErrorKey(refused('CONFLICT', 409, 'IMPORT_SOURCE_PROTECTED'), 'pdf')).toBe(
      'attachments.notDeletable',
    );
    expect(fileActionErrorKey(refused('NETWORK', 0), 'pdf')).toBe('mobileFinance.offline');
    expect(fileActionErrorKey(refused('FILE_TOO_LARGE', 413), 'pdf')).toBe('errors.FILE_TOO_LARGE');
    expect(fileActionErrorKey(new PickerUnavailableError(), 'pdf')).toBe('mobileFinance.updateApp');
    expect(fileActionErrorKey(new Error('x'), 'pdf')).toBe('errors.INTERNAL');
  });
});
