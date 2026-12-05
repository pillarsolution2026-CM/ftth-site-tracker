import type { AuthApi } from '../../auth/api/api-client';
import { createImportApi } from './import-api';
import { XLSX } from '../model/import-fixtures';

const K1 = '12121212-1212-4212-8212-121212121212';
const P1 = '11111111-1111-4111-8111-111111111111';
const L1 = '18181818-1818-4818-8818-181818181818';
const mapping = {
  code: 0,
  description: 1,
  unit: 2,
  quantity: 3,
  unitPrice: 4,
  workType: null,
  amount: null,
  scope: null,
};

describe('createImportApi (ADR-074 part 5-D2)', () => {
  it('sends the payload before the file to the web routes', async () => {
    const upload = jest.fn<Promise<unknown>, unknown[]>(async () => null);
    const api = createImportApi({ upload: upload as unknown as AuthApi['upload'] });
    const target = { kind: 'new' as const, contractorId: L1, registeredOn: '2026-12-05' };
    await api.previewContract(K1, XLSX, {});
    await api.commitContract(K1, XLSX, {
      fileSha256: 'b'.repeat(64),
      sheetName: 'BOQ',
      headerRow: 1,
      mapping: { ...mapping, workType: 5 },
      excludedRowNumbers: [5],
      acceptedDuplicateCodes: ['C3'],
      expectedVersion: 2,
    });
    await api.previewContractor(P1, XLSX, { target });
    await api.commitContractor(P1, XLSX, {
      fileSha256: 'b'.repeat(64),
      sheetName: 'BOQ',
      headerRow: 1,
      mapping,
      excludedRowNumbers: [],
      target,
    });
    expect(upload.mock.calls.map((args) => [args[0], args[3]])).toEqual([
      [`/admin/contracts/${K1}/import/preview`, undefined],
      [`/admin/contracts/${K1}/import`, undefined],
      [`/admin/projects/${P1}/contractors/import/preview`, undefined],
      [`/admin/projects/${P1}/contractors/import`, undefined],
    ]);
    const form = (upload.mock.calls[1]?.[2] as () => FormData)();
    const parts = (form as unknown as { getParts(): { fieldName: string }[] }).getParts?.();
    const payload = JSON.parse(String(form.get('payload'))) as { expectedVersion: number };
    expect(payload.expectedVersion).toBe(2);
    if (parts) expect(parts.map((part) => part.fieldName)).toEqual(['payload', 'file']);
    const contractorPayload = JSON.parse(
      String((upload.mock.calls[2]?.[2] as () => FormData)().get('payload')),
    ) as { target: unknown };
    expect(contractorPayload.target).toEqual(target);
  });
});
