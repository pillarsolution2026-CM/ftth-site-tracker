import { certificateTotals, type CertificateLine } from '@ftth/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryObjectStorage } from '../../../common/testing/in-memory-object-storage.js';
import type {
  CertificateRecord,
  CertificateTx,
  CertificateUnitOfWork,
  FrozenVersion,
} from './certificate.ports.js';
import type {
  InvoiceFill,
  InvoiceTemplateRecord,
  InvoiceTemplateRepository,
  InvoiceWorkbook,
} from './invoice-template.ports.js';
import {
  GetInvoiceFileUseCase,
  GetInvoiceTemplateUseCase,
  UploadInvoiceTemplateUseCase,
} from './invoice-template.use-cases.js';

const CONTRACT = '00000000-0000-4000-8000-0000000000c1';
const PROJECT = '00000000-0000-4000-8000-0000000000p1'.replace('p', 'a');
const CERT = '00000000-0000-4000-8000-0000000000e1';
const SITE = '00000000-0000-4000-8000-0000000000f1';
const ACTOR = '00000000-0000-4000-8000-0000000000d1';

class FakeTemplates implements InvoiceTemplateRepository {
  rows: InvoiceTemplateRecord[] = [];
  versionTemplates = new Map<number, string | null>();
  failInsert = false;
  async contractExists(contractId: string) {
    return contractId === CONTRACT;
  }
  async insert(record: Omit<InvoiceTemplateRecord, 'uploadedByName'>) {
    if (this.failInsert) throw new Error('db down');
    this.rows.push({ ...record, uploadedByName: 'Admin' });
  }
  async current(contractId: string) {
    return this.rows.filter((row) => row.contractId === contractId).at(-1) ?? null;
  }
  async byId(id: string) {
    return this.rows.find((row) => row.id === id) ?? null;
  }
  async versionTemplateId(_certificateId: string, version: number) {
    return this.versionTemplates.has(version) ? this.versionTemplates.get(version) : undefined;
  }
}

class FakeWorkbook implements InvoiceWorkbook {
  missing: InvoiceTemplateRecord['missing'] = [];
  filled: { template: string; invoice: InvoiceFill }[] = [];
  async scan() {
    return { found: [{ label: 'site' as const, sheet: 'S', cell: 'A4' }], missing: this.missing };
  }
  async fill(template: Buffer, invoice: InvoiceFill) {
    this.filled.push({ template: template.toString(), invoice });
    return { file: Buffer.from('xlsx'), textCells: ['S!E9'] };
  }
}

const line: CertificateLine = {
  workOrderItemId: '00000000-0000-4000-8000-000000000011',
  code: 'C-1',
  description: 'd',
  unit: 'م',
  workType: 'civil',
  quantity: '2',
  addedBackCut: '0',
  unitPrice: '3',
  lineTotal: '6',
  clientQuantity: null,
  clientCut: null,
};

const HEADER: FrozenVersion['header'] = {
  contractNumber: 'C-1',
  contractName: 'Contract',
  workOrderNumber: 'WO-1',
  central: 'C',
  governorate: 'G',
  sites: [
    { id: 's1', name: 'S1' },
    { id: 's2', name: 'S2' },
  ],
};

function frozen(version: number): FrozenVersion {
  return {
    version,
    header: HEADER,
    number: 4,
    scope: { siteIds: [SITE], cabinets: [], mainElements: [], addClientCuts: [] },
    issueDate: '2026-11-29',
    reason: version === 1 ? null : 'r',
    vatPercent: '14',
    allowancePercent: null,
    currency: 'EGP',
    totals: certificateTotals({ lines: [line], allowancePercent: null, vatPercent: '14' }),
    lines: [line],
  };
}

function certificates(record: CertificateRecord | null): CertificateUnitOfWork {
  const tx = {
    find: async () => record,
    latestVersion: async (_id: string, version: number) => frozen(version),
  } as unknown as CertificateTx;
  return { run: (work) => work(tx) };
}

const issued: CertificateRecord = {
  id: CERT,
  projectId: PROJECT,
  workOrderId: '00000000-0000-4000-8000-000000000021',
  contractId: CONTRACT,
  status: 'issued',
  number: 4,
  version: 2,
  scope: frozen(2).scope,
  numbers: [],
  currency: 'EGP',
  createdAt: new Date('2026-11-20T00:00:00Z'),
  issuedAt: new Date('2026-11-21T00:00:00Z'),
  clientApprovedOn: null,
};

let templates: FakeTemplates;
let workbook: FakeWorkbook;
let storage: InMemoryObjectStorage;
let ids = 0;
const upload = () =>
  new UploadInvoiceTemplateUseCase(
    templates,
    workbook,
    storage,
    { now: () => new Date('2026-11-29T10:00:00Z') },
    { next: () => `00000000-0000-4000-8000-${String((ids += 1)).padStart(12, '0')}` },
  );

beforeEach(() => {
  templates = new FakeTemplates();
  workbook = new FakeWorkbook();
  storage = new InMemoryObjectStorage();
});

describe('UploadInvoiceTemplateUseCase', () => {
  const file = (fileName = 'template.xlsx', buffer = Buffer.from('content')) => ({
    fileName,
    buffer,
  });

  it('stores the file and the labels it found', async () => {
    workbook.missing = ['total'];
    const dto = await upload().execute({ contractId: CONTRACT, actorId: ACTOR, file: file() });
    expect(dto).toMatchObject({
      contractId: CONTRACT,
      fileName: 'template.xlsx',
      sizeBytes: 7,
      uploadedByName: 'Admin',
      uploadedAt: '2026-11-29T10:00:00.000Z',
      missing: ['total'],
    });
    expect(templates.rows[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect([...storage.objects.keys()]).toEqual([
      `contracts/${CONTRACT}/invoice-templates/${dto.id}.xlsx`,
    ]);
  });

  it('refuses an unknown contract, a big file and another extension', async () => {
    await expect(
      upload().execute({ contractId: ACTOR, actorId: ACTOR, file: file() }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      upload().execute({
        contractId: CONTRACT,
        actorId: ACTOR,
        file: file('a.xlsx', Buffer.alloc(5 * 1024 * 1024 + 1)),
      }),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    await expect(
      upload().execute({ contractId: CONTRACT, actorId: ACTOR, file: file('a.xls') }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_FILE', httpStatus: 422 });
  });

  it('removes the stored file when the row cannot be written', async () => {
    templates.failInsert = true;
    await expect(
      upload().execute({ contractId: CONTRACT, actorId: ACTOR, file: file() }),
    ).rejects.toThrow('db down');
    expect(storage.objects.size).toBe(0);
  });
});

describe('GetInvoiceTemplateUseCase', () => {
  it('gives the latest upload, or null', async () => {
    const get = new GetInvoiceTemplateUseCase(templates);
    expect(await get.execute(CONTRACT)).toEqual({ template: null });
    await upload().execute({
      contractId: CONTRACT,
      actorId: ACTOR,
      file: { fileName: 'a.xlsx', buffer: Buffer.from('1') },
    });
    const second = await upload().execute({
      contractId: CONTRACT,
      actorId: ACTOR,
      file: { fileName: 'b.xlsx', buffer: Buffer.from('2') },
    });
    expect((await get.execute(CONTRACT)).template?.id).toBe(second.id);
    await expect(get.execute(ACTOR)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('GetInvoiceFileUseCase', () => {
  const download = (record: CertificateRecord | null, version?: number) =>
    new GetInvoiceFileUseCase(certificates(record), templates, workbook, storage).execute({
      projectId: PROJECT,
      certificateId: CERT,
      version,
    });
  const add = async (content: string) =>
    upload().execute({
      contractId: CONTRACT,
      actorId: ACTOR,
      file: { fileName: `${content}.xlsx`, buffer: Buffer.from(content) },
    });
  const reasonOf = async (promise: Promise<unknown>) =>
    promise.then(
      () => null,
      (error: { details?: { reason?: string } }) => error.details?.reason,
    );

  it('writes the version on its own template, the header frozen with it', async () => {
    const first = await add('first');
    await add('second');
    templates.versionTemplates.set(1, first.id).set(2, null);
    const own = await download(issued, 1);
    expect(own).toEqual({
      file: Buffer.from('xlsx'),
      fileName: 'certificate-4-v1.xlsx',
      textCells: ['S!E9'],
    });
    expect(workbook.filled[0]?.template).toBe('first');
    expect(workbook.filled[0]?.invoice).toMatchObject({
      invoiceNumber: '4',
      workOrderNumber: 'WO-1',
      issueDate: '29/11/2026',
      site: 'S1، S2',
      central: 'C - محافظة G',
    });
    // No template recorded (issued before this part): the contract's current one; latest version.
    expect((await download(issued)).fileName).toBe('certificate-4-v2.xlsx');
    expect(workbook.filled[1]?.template).toBe('second');
  });

  it('refuses drafts, unknown versions and missing or incomplete templates', async () => {
    await expect(download(null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await reasonOf(download({ ...issued, status: 'draft', number: null }))).toBe(
      'NOT_ISSUED',
    );
    expect(await reasonOf(download(issued, 3))).toBe('VERSION_NOT_FOUND');
    expect(await reasonOf(download(issued, 2))).toBe('VERSION_NOT_FOUND');
    templates.versionTemplates.set(2, null);
    expect(await reasonOf(download(issued))).toBe('TEMPLATE_MISSING');
    workbook.missing = ['total'];
    await add('broken');
    const refused = download(issued);
    await expect(refused).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'TEMPLATE_LABELS_MISSING', missing: ['total'] },
    });
  });
});
