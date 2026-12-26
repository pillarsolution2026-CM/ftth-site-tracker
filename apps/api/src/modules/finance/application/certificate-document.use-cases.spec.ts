import {
  certificateTotals,
  type CertificateDocumentLabel,
  type CertificateDocumentType,
  type CertificateLine,
} from '@ftth/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '../../../common/app-error.js';
import { InMemoryObjectStorage } from '../../../common/testing/in-memory-object-storage.js';
import { JsZipWordDocuments } from '../infrastructure/jszip-word-documents.js';
import {
  buildDocx,
  FIXTURES,
  paragraph,
  paragraphTexts,
  readPart,
  WARRANTY_WITHOUT_GOVERNORATE,
} from '../testing/document-template-fixture.js';
import type {
  CertificateDocumentRepository,
  DocumentFileKind,
  DocumentFileRecord,
  DocumentPdfConverter,
  DocumentTemplateRecord,
  DocumentTemplateRepository,
} from './certificate-document.ports.js';
import {
  CertificateDocumentUseCases,
  GetDocumentTemplatesUseCase,
  UploadDocumentTemplateUseCase,
} from './certificate-document.use-cases.js';
import type {
  CertificateRecord,
  CertificateTx,
  CertificateUnitOfWork,
  FrozenVersion,
} from './certificate.ports.js';

const CONTRACT = '00000000-0000-4000-8000-0000000000c1';
const PROJECT = '00000000-0000-4000-8000-0000000000a1';
const CERT = '00000000-0000-4000-8000-0000000000e1';
const SITE = '00000000-0000-4000-8000-0000000000f1';
const ACTOR = '00000000-0000-4000-8000-0000000000d1';

class FakeTemplates implements DocumentTemplateRepository {
  rows: DocumentTemplateRecord[] = [];
  pinned = new Map<string, string>();
  failInsert = false;
  async contractExists(contractId: string) {
    return contractId === CONTRACT;
  }
  async insert(record: Omit<DocumentTemplateRecord, 'uploadedByName'>) {
    if (this.failInsert) throw new Error('db down');
    this.rows.push({ ...record, uploadedByName: 'Admin' });
  }
  async current(contractId: string, type: CertificateDocumentType) {
    return this.rows.filter((r) => r.contractId === contractId && r.type === type).at(-1) ?? null;
  }
  async ofVersion(_c: string, version: number, type: CertificateDocumentType) {
    return this.byId(this.pinned.get(`${version}:${type}`) ?? '');
  }
  async byId(id: string) {
    return this.rows.find((r) => r.id === id) ?? null;
  }
}

class FakeFiles implements CertificateDocumentRepository {
  rows: DocumentFileRecord[] = [];
  async latestFiles(certificateId: string, version: number) {
    const mine = this.rows.filter(
      (r) => r.certificateId === certificateId && r.version === version,
    );
    return mine.filter(
      (r) => !mine.some((o) => o.type === r.type && o.kind === r.kind && o.createdAt > r.createdAt),
    );
  }
  async latest(
    certificateId: string,
    version: number,
    type: CertificateDocumentType,
    kind: DocumentFileKind,
  ) {
    return (
      this.rows
        .filter(
          (r) =>
            r.certificateId === certificateId &&
            r.version === version &&
            r.type === type &&
            r.kind === kind,
        )
        .at(-1) ?? null
    );
  }
  async insert(record: Omit<DocumentFileRecord, 'createdByName'>) {
    this.rows.push({ ...record, createdByName: 'PM' });
  }
}

class FakeConverter implements DocumentPdfConverter {
  inputs: Buffer[] = [];
  unavailable = false;
  async toPdf(docx: Buffer) {
    if (this.unavailable) {
      throw new AppError('INTERNAL', 'x', { reason: 'CONVERTER_UNAVAILABLE' }, 503);
    }
    this.inputs.push(docx);
    return Buffer.from(`%PDF-fake-${this.inputs.length}`);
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
  unitPrice: '45899.28825',
  lineTotal: '91798.5765',
  clientQuantity: null,
  clientCut: null,
};

const HEADER: FrozenVersion['header'] = {
  contractNumber: 'C-1',
  contractName: 'Contract',
  workOrderNumber: 'WO-1',
  central: 'سنترال-س',
  governorate: 'محافظة-ص',
  sites: [
    { id: 's1', name: 'موقع أ' },
    { id: 's2', name: 'موقع ب' },
  ],
};

function frozen(version: number): FrozenVersion {
  return {
    version,
    header: HEADER,
    number: 72,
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

const issued: CertificateRecord = {
  id: CERT,
  projectId: PROJECT,
  workOrderId: '00000000-0000-4000-8000-000000000021',
  contractId: CONTRACT,
  status: 'issued',
  number: 72,
  version: 2,
  scope: frozen(2).scope,
  numbers: [],
  currency: 'EGP',
  createdAt: new Date('2026-11-20T00:00:00Z'),
  issuedAt: new Date('2026-11-21T00:00:00Z'),
  clientApprovedOn: null,
};

function certificates(record: CertificateRecord | null): CertificateUnitOfWork {
  const tx = {
    find: async () => record,
    latestVersion: async (_id: string, version: number) => frozen(version),
  } as unknown as CertificateTx;
  return { run: (work) => work(tx) };
}

let templates: FakeTemplates;
let files: FakeFiles;
let converter: FakeConverter;
let storage: InMemoryObjectStorage;
let ids = 0;
let tick = 0;
const clock = { now: () => new Date(Date.UTC(2026, 10, 29, 10, 0, (tick += 1))) };
const idGen = { next: () => `00000000-0000-4000-8000-${String((ids += 1)).padStart(12, '0')}` };
const words = new JsZipWordDocuments();

const upload = () => new UploadDocumentTemplateUseCase(templates, words, storage, clock, idGen);
const documents = (record: CertificateRecord | null = issued) =>
  new CertificateDocumentUseCases(
    certificates(record),
    templates,
    files,
    words,
    converter,
    storage,
    clock,
    idGen,
  );

async function uploadTemplate(type: CertificateDocumentType, parts = FIXTURES[type]) {
  return upload().execute({
    contractId: CONTRACT,
    type,
    actorId: ACTOR,
    file: { fileName: `${type}.docx`, buffer: await buildDocx(parts) },
  });
}

const base = { projectId: PROJECT, certificateId: CERT, version: undefined };

beforeEach(() => {
  templates = new FakeTemplates();
  files = new FakeFiles();
  converter = new FakeConverter();
  storage = new InMemoryObjectStorage();
});

describe('UploadDocumentTemplateUseCase', () => {
  it('stores the template and reports found and missing labels', async () => {
    const dto = await uploadTemplate('warranty');
    expect(dto).toMatchObject({
      contractId: CONTRACT,
      type: 'warranty',
      found: ['certificateNumber', 'workOrder', 'governorate'],
      missing: [],
      uploadedByName: 'Admin',
    });
    expect(storage.objects.size).toBe(1);
  });

  it('saves a template that lacks a required label and names it', async () => {
    const dto = await uploadTemplate('warranty', WARRANTY_WITHOUT_GOVERNORATE);
    expect(dto.missing).toEqual(['governorate']);
    expect(dto.found).toEqual(['certificateNumber', 'workOrder']);
  });

  it('reads labels from headers too', async () => {
    const dto = await uploadTemplate('handover');
    expect(dto.missing).toEqual([]);
    expect(dto.found).toEqual([
      'certificateNumber',
      'central',
      'governorate',
      'sites',
    ] satisfies CertificateDocumentLabel[]);
  });

  it('refuses a non-docx name or content with NOT_DOCX', async () => {
    const attempts = [
      { fileName: 'a.doc', buffer: await buildDocx(FIXTURES.warranty) },
      { fileName: 'a.docx', buffer: Buffer.from('not a zip') },
    ];
    for (const file of attempts) {
      await expect(
        upload().execute({ contractId: CONTRACT, type: 'warranty', actorId: ACTOR, file }),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'NOT_DOCX' } });
    }
    expect(templates.rows).toHaveLength(0);
    expect(storage.objects.size).toBe(0);
  });

  it('refuses an unknown contract and removes the object when the row fails', async () => {
    await expect(
      upload().execute({
        contractId: '00000000-0000-4000-8000-0000000000ff',
        type: 'warranty',
        actorId: ACTOR,
        file: { fileName: 'a.docx', buffer: await buildDocx(FIXTURES.warranty) },
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    templates.failInsert = true;
    await expect(uploadTemplate('warranty')).rejects.toThrow('db down');
    expect(storage.objects.size).toBe(0);
  });

  it('keeps each upload as a row; the latest is current; lists all three types', async () => {
    await uploadTemplate('warranty', WARRANTY_WITHOUT_GOVERNORATE);
    const second = await uploadTemplate('warranty');
    const response = await new GetDocumentTemplatesUseCase(templates).execute(CONTRACT);
    expect(templates.rows).toHaveLength(2);
    expect(response.templates.warranty?.id).toBe(second.id);
    expect(response.templates.sectorLetter).toBeNull();
    expect(response.templates.handover).toBeNull();
  });
});

describe('CertificateDocumentUseCases', () => {
  it('fills the Word from the latest frozen version', async () => {
    await uploadTemplate('sectorLetter');
    const { file, fileName } = await documents().word({ ...base, type: 'sectorLetter' });
    expect(fileName).toBe('الخطاب-لرئيس-القطاع-مستخلص-72.docx');
    expect(paragraphTexts(await readPart(file, 'word/document.xml'))).toEqual([
      'السيد المهندس / رئيس القطاع',
      'بالإشارة الى مستخلص الأعمال رقم (72) عن أعمال سنترال: (سنترال-س) لمواقع (موقع أ – موقع ب)',
      'بأجمالي قیمة 91,798.577 جنيه مصري',
      'بأجمالي قیمة 91,798.577 جنيه',
    ]);
  });

  it('refuses without a template, with a template lacking labels, for a draft and a bad version', async () => {
    await expect(documents().word({ ...base, type: 'warranty' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'DOCUMENT_TEMPLATE_MISSING' },
    });
    await uploadTemplate('warranty', WARRANTY_WITHOUT_GOVERNORATE);
    await expect(documents().word({ ...base, type: 'warranty' })).rejects.toMatchObject({
      details: { reason: 'DOCUMENT_TEMPLATE_LABELS_MISSING', missing: ['governorate'] },
    });
    await expect(
      documents({ ...issued, status: 'draft' }).word({ ...base, type: 'warranty' }),
    ).rejects.toMatchObject({ details: { reason: 'NOT_ISSUED' } });
    await expect(documents().word({ ...base, type: 'warranty', version: 3 })).rejects.toMatchObject(
      { details: { reason: 'VERSION_NOT_FOUND' } },
    );
    await expect(documents(null).word({ ...base, type: 'warranty' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('keeps the template pinned to the version; a version with none uses the current one', async () => {
    const pinned = await uploadTemplate('warranty');
    templates.pinned.set('2:warranty', pinned.id);
    await uploadTemplate('warranty', WARRANTY_WITHOUT_GOVERNORATE);
    const listed = await documents().list(base);
    expect(listed.documents[0]).toMatchObject({ templateReady: true, templateMissing: [] });
    await documents().freezePdf({ ...base, type: 'warranty', actorId: ACTOR });
    expect(files.rows[0]?.templateId).toBe(pinned.id);
    await expect(documents().word({ ...base, type: 'warranty', version: 1 })).rejects.toMatchObject(
      { details: { reason: 'DOCUMENT_TEMPLATE_LABELS_MISSING' } },
    );
  });

  it('reports the status of the three documents', async () => {
    await uploadTemplate('warranty');
    await uploadTemplate('handover', WARRANTY_WITHOUT_GOVERNORATE);
    const list = await documents().list(base);
    expect(list.version).toBe(2);
    expect(list.documents.map((d) => [d.type, d.templateReady, d.templateMissing])).toEqual([
      ['warranty', true, []],
      ['sectorLetter', false, []],
      ['handover', false, ['sites', 'central', 'governorate']],
    ]);
    expect(list.documents.every((d) => d.edited === null && d.pdf === null)).toBe(true);
  });

  it('freezes a PDF from the system Word, then from an edited upload, keeping every row', async () => {
    const template = await uploadTemplate('warranty');
    const use = documents();
    const first = await use.freezePdf({ ...base, type: 'warranty', actorId: ACTOR });
    expect(first.pdf).toMatchObject({ fromEdited: false, createdByName: 'PM' });
    expect(
      paragraphTexts(await readPart(converter.inputs[0] as Buffer, 'word/document.xml'))[1],
    ).toBe('نشهد بأن الاعمال الخاصة بأمر تكليف رقم (WO-1) محافظة (محافظة-ص)');
    expect(files.rows[0]?.templateId).toBe(template.id);

    const edited = await buildDocx({ document: [paragraph('نص معدل')] });
    const status = await use.uploadEdited({
      ...base,
      type: 'warranty',
      actorId: ACTOR,
      file: { fileName: 'edited.docx', buffer: edited },
    });
    expect(status.edited).toMatchObject({ fileName: 'edited.docx', uploadedByName: 'PM' });
    expect(status.pdf?.fromEdited).toBe(false); // the older PDF is still the latest

    // the download now serves the edited upload
    const word = await use.word({ ...base, type: 'warranty' });
    expect(word.file.equals(edited)).toBe(true);

    const second = await use.freezePdf({ ...base, type: 'warranty', actorId: ACTOR });
    expect(second.pdf?.fromEdited).toBe(true);
    expect(converter.inputs[1]?.equals(edited)).toBe(true);
    expect(files.rows.map((r) => r.kind)).toEqual(['pdf', 'edited', 'pdf']);
    expect(files.rows[2]?.templateId).toBeNull();
    expect(storage.objects.size).toBe(1 + 3);
    expect(first.pdf?.sha256).not.toBe(second.pdf?.sha256);
  });

  it('serves the latest PDF and answers PDF_MISSING before any', async () => {
    await uploadTemplate('warranty');
    const use = documents();
    await expect(use.pdf({ ...base, type: 'warranty' })).rejects.toMatchObject({
      details: { reason: 'PDF_MISSING' },
    });
    await use.freezePdf({ ...base, type: 'warranty', actorId: ACTOR });
    await use.freezePdf({ ...base, type: 'warranty', actorId: ACTOR });
    const pdf = await use.pdf({ ...base, type: 'warranty' });
    const chunks: Buffer[] = [];
    for await (const chunk of pdf.stream) chunks.push(Buffer.from(chunk as Uint8Array));
    expect(Buffer.concat(chunks).toString()).toBe('%PDF-fake-2');
    expect(pdf.fileName).toBe('شهادة-الضمان-مستخلص-72.pdf');
  });

  it('refuses a non-docx edited upload and passes the converter failure on (503)', async () => {
    await uploadTemplate('warranty');
    const use = documents();
    await expect(
      use.uploadEdited({
        ...base,
        type: 'warranty',
        actorId: ACTOR,
        file: { fileName: 'x.docx', buffer: Buffer.from('nope') },
      }),
    ).rejects.toMatchObject({ details: { reason: 'NOT_DOCX' } });
    converter.unavailable = true;
    const error = await use
      .freezePdf({ ...base, type: 'warranty', actorId: ACTOR })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ details: { reason: 'CONVERTER_UNAVAILABLE' } });
    expect((error as AppError).httpStatus).toBe(503);
    expect(files.rows).toHaveLength(0);
  });
});
