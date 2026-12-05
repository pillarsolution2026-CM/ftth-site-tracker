import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ContractAttachment } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { PickerUnavailableError, type pickFile } from '../../../shared/device/pick-file';
import { ApiError } from '../../auth/api/api-client';
import type { ContractFilesApi } from '../api/contract-files-api';
import { K1, fakeContractFilesApi } from '../model/contract-fixtures';
import { ContractFiles } from './ContractFiles';

const A1 = '16161616-1616-4616-8616-161616161616';
const A2 = '17171717-1717-4717-8717-171717171717';
const NOW = '2026-12-05T10:00:00+02:00';

const attachment = (over: Partial<ContractAttachment> = {}): ContractAttachment => ({
  id: A1,
  contractId: K1,
  kind: 'document',
  fileName: 'signed.pdf',
  contentType: 'application/pdf',
  sizeBytes: 2 * 1048576,
  sha256: 'a'.repeat(64),
  uploadedById: null,
  createdAt: NOW,
  ...over,
});

const picked = (name: string, size = 1024) => ({
  file: { name, size, mimeType: 'x', uri: `file:///${name}` },
});

async function setup(
  api: ContractFilesApi,
  pick: jest.Mock,
  attachments: ContractAttachment[] = [],
  onChanged = jest.fn(async () => undefined),
  share = jest.fn(async () => undefined),
) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <ContractFiles
        contractId={K1}
        attachments={attachments}
        api={api}
        pick={pick as unknown as typeof pickFile}
        share={share}
        onChanged={onChanged}
      />
    </I18nProvider>,
  );
  return { onChanged, share };
}

jest.setTimeout(30_000);

describe('ContractFiles (ADR-074 part 5-D1)', () => {
  it('uploads the invoice template and lists the labels it lacks', async () => {
    const uploadInvoiceTemplate = jest.fn(async () => ({
      id: A2,
      contractId: K1,
      fileName: 'invoice.xlsx',
      sizeBytes: 4096,
      uploadedAt: NOW,
      uploadedByName: 'Mo',
      found: [{ label: 'invoiceNumber' as const, sheet: 'S', cell: 'B2' }],
      missing: ['total' as const],
    }));
    const pick = jest
      .fn()
      .mockResolvedValueOnce({ wrongType: 'a.xls' })
      .mockResolvedValueOnce(picked('big.xlsx', 6 * 1048576))
      .mockResolvedValueOnce(picked('invoice.xlsx'));
    await setup(fakeContractFilesApi({ uploadInvoiceTemplate }), pick);
    await fireEvent.press(await screen.findByTestId('invoice-template-upload'));
    expect(await screen.findByTestId('invoice-template-error')).toBeTruthy();
    expect(pick).toHaveBeenCalledWith(['xlsx']);
    await fireEvent.press(screen.getByTestId('invoice-template-upload'));
    await waitFor(() => expect(pick).toHaveBeenCalledTimes(2));
    expect(uploadInvoiceTemplate).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('invoice-template-upload'));
    expect(await screen.findByTestId('invoice-template-missing')).toBeTruthy();
    expect(screen.getByText(/الاجمالي/)).toBeTruthy();
    expect(screen.queryByTestId('invoice-template-error')).toBeNull();
  });

  it('uploads a Word template for one document type, and shows a refused file', async () => {
    const uploadDocumentTemplate = jest
      .fn()
      .mockRejectedValueOnce(new ApiError('VALIDATION_FAILED', 400, 'x', { reason: 'NOT_DOCX' }))
      .mockResolvedValueOnce({
        id: A2,
        contractId: K1,
        type: 'handover',
        fileName: 'handover.docx',
        sizeBytes: 4096,
        uploadedAt: NOW,
        uploadedByName: 'Mo',
        found: ['certificateNumber'],
        missing: [],
      });
    const pick = jest.fn(async () => picked('handover.docx'));
    await setup(fakeContractFilesApi({ uploadDocumentTemplate }), pick);
    await fireEvent.press(await screen.findByTestId('document-template-upload-handover'));
    expect(await screen.findByTestId('document-templates-error')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('document-template-upload-handover'));
    await waitFor(() => expect(uploadDocumentTemplate).toHaveBeenCalledTimes(2));
    expect(uploadDocumentTemplate).toHaveBeenLastCalledWith(
      K1,
      'handover',
      picked('handover.docx').file,
    );
    expect(await screen.findByText(/handover\.docx/)).toBeTruthy();
  });

  it('uploads, shares and deletes PDF attachments; the import source is kept', async () => {
    const uploadAttachment = jest.fn(async () => attachment({ id: A2 }));
    const deleteAttachment = jest.fn(async () => null);
    const attachmentFile = jest.fn(async () => ({
      bytes: new Uint8Array([1]),
      contentType: 'application/pdf',
    }));
    const pick = jest.fn(async () => picked('new.pdf'));
    const { onChanged, share } = await setup(
      fakeContractFilesApi({ uploadAttachment, deleteAttachment, attachmentFile }),
      pick,
      [attachment(), attachment({ id: A2, kind: 'import_source', fileName: 'boq.xlsx' })],
    );
    expect(screen.queryByTestId(`attachment-delete-${A2}`)).toBeNull();
    await fireEvent.press(screen.getByTestId('attachment-upload'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(pick).toHaveBeenCalledWith(['pdf']);
    await fireEvent.press(screen.getByTestId(`attachment-open-${A1}`));
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith('signed.pdf', new Uint8Array([1]), 'application/pdf'),
    );
    await fireEvent.press(screen.getByTestId(`attachment-delete-${A1}`));
    expect(deleteAttachment).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId(`attachment-delete-yes-${A1}`));
    await waitFor(() => expect(deleteAttachment).toHaveBeenCalledWith(K1, A1));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
  });

  it('tells a file that is not a PDF, and an app without the picker', async () => {
    const pick = jest
      .fn()
      .mockResolvedValueOnce({ wrongType: 'a.docx' })
      .mockRejectedValueOnce(new PickerUnavailableError());
    await setup(fakeContractFilesApi(), pick);
    await fireEvent.press(await screen.findByTestId('attachment-upload'));
    expect(await screen.findByTestId('attachments-error')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('attachment-upload'));
    await waitFor(() => expect(pick).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('attachments-error')).toBeTruthy();
  });
});
