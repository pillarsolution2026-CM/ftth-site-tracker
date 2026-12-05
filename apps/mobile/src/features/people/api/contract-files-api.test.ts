import type { AuthApi } from '../../auth/api/api-client';
import { createContractFilesApi } from './contract-files-api';
import { K1 } from '../model/contract-fixtures';

const A1 = '16161616-1616-4616-8616-161616161616';
const FILE = { name: 'a.pdf', size: 10, mimeType: 'application/pdf', uri: 'file:///a.pdf' };

describe('createContractFilesApi (ADR-074 part 5-D1)', () => {
  it('uses the web routes and methods', async () => {
    const call = jest.fn<Promise<unknown>, unknown[]>(async () => null);
    const upload = jest.fn<Promise<unknown>, unknown[]>(async () => null);
    const download = jest.fn(async () => ({ bytes: new Uint8Array(), contentType: 'x' }));
    const api = createContractFilesApi({
      call: call as unknown as AuthApi['call'],
      upload: upload as unknown as AuthApi['upload'],
      download,
    });
    const base = `/admin/contracts/${K1}`;
    await api.invoiceTemplate(K1);
    await api.documentTemplates(K1);
    await api.deleteAttachment(K1, A1);
    await api.uploadInvoiceTemplate(K1, FILE);
    await api.uploadDocumentTemplate(K1, 'handover', FILE);
    await api.uploadAttachment(K1, FILE);
    await api.attachmentFile(K1, A1);
    expect(call.mock.calls.map((args) => [args[0], args[2]])).toEqual([
      [`${base}/invoice-template`, undefined],
      [`${base}/document-templates`, undefined],
      [`${base}/attachments/${A1}`, { method: 'DELETE' }],
    ]);
    expect(upload.mock.calls.map((args) => [args[0], args[3]])).toEqual([
      [`${base}/invoice-template`, 'PUT'],
      [`${base}/document-templates/handover`, 'PUT'],
      [`${base}/attachments`, undefined],
    ]);
    const form = (upload.mock.calls[2]?.[2] as () => FormData)();
    expect(form.get('file')).toBeTruthy();
    expect(download).toHaveBeenCalledWith(`${base}/attachments/${A1}`);
  });
});
