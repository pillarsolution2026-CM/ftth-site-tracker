import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  CERTIFICATE_DOCUMENT_CONFLICT_REASONS,
  CERTIFICATE_DOCUMENT_MAX_BYTES,
  type CertificateDocumentStatus,
} from '@ftth/shared';
import { translate, type Locale } from '@ftth/i18n';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@/shared/api/bff-client';
import { PM_ACCESS, PROJECT_ID, renderScreen } from '@/test-utils/render';
import { CERT_ID } from '@/test-utils/certificates';
import { DOCUMENT_REASON_MESSAGES, documentErrorOf } from '../model/certificate-documents';
import { CertificateDocuments, CertificateDocumentsView } from './certificate-documents';

const api = vi.hoisted(() => ({
  getCertificateDocuments: vi.fn(),
  downloadDocument: vi.fn(),
  uploadEditedDocument: vi.fn(),
  freezeDocumentPdf: vi.fn(),
}));
vi.mock('../api/certificate-documents-api', () => api);

const status = (
  type: CertificateDocumentStatus['type'],
  overrides: Partial<CertificateDocumentStatus> = {},
): CertificateDocumentStatus => ({
  type,
  templateReady: true,
  templateMissing: [],
  edited: null,
  pdf: null,
  ...overrides,
});

const PDF = {
  createdAt: '2026-11-29T12:00:00.000Z',
  createdByName: 'PM One',
  fromEdited: true,
  sha256: 'a'.repeat(64),
};

function setDocuments(documents: CertificateDocumentStatus[]) {
  api.getCertificateDocuments.mockResolvedValue({ version: 2, documents });
}

function renderDocs(access = PM_ACCESS) {
  return renderScreen(
    <CertificateDocuments projectId={PROJECT_ID} certificateId={CERT_ID} version={2} number="3" />,
    { access },
  );
}

const docx = (name = 'a.docx', size = 10) => {
  const file = new File(['x'], name, {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

const region = async (name: string) => within(await screen.findByRole('region', { name }));

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  setDocuments([status('warranty'), status('sectorLetter'), status('handover')]);
  api.downloadDocument.mockResolvedValue(undefined);
  api.uploadEditedDocument.mockResolvedValue(status('warranty'));
  api.freezeDocumentPdf.mockResolvedValue(status('warranty', { pdf: PDF }));
});

describe('CertificateDocuments', () => {
  it('shows one row per document type', async () => {
    renderDocs();
    expect(await screen.findByRole('region', { name: 'Warranty certificate' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Letter to the sector head' })).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Initial handover certificate' }),
    ).toBeInTheDocument();
    expect(api.getCertificateDocuments).toHaveBeenCalledWith(PROJECT_ID, CERT_ID, 2);
  });

  it('names each missing word and says the admin fixes it', async () => {
    setDocuments([
      status('warranty', { templateReady: false, templateMissing: ['workOrder', 'governorate'] }),
      status('sectorLetter'),
      status('handover'),
    ]);
    renderDocs();
    const row = await region('Warranty certificate');
    expect(row.getByText('أمر تكليف رقم (…)')).toBeInTheDocument();
    expect(row.getByText('محافظة ……')).toBeInTheDocument();
    expect(row.getByText(/admin adds or fixes the template/)).toBeInTheDocument();
    expect(row.getByRole('button', { name: 'Download Word' })).toBeDisabled();
    expect(row.getByRole('button', { name: 'Make PDF' })).toBeDisabled();
  });

  it('says there is no template when none was uploaded', async () => {
    setDocuments([
      status('warranty', { templateReady: false }),
      status('sectorLetter'),
      status('handover'),
    ]);
    renderDocs();
    const row = await region('Warranty certificate');
    expect(row.getByText('The contract has no template for this document.')).toBeInTheDocument();
  });

  it('downloads the Word of the shown version', async () => {
    renderDocs();
    const row = await region('Warranty certificate');
    await userEvent.click(row.getByRole('button', { name: 'Download Word' }));
    await waitFor(() => expect(api.downloadDocument).toHaveBeenCalled());
    expect(api.downloadDocument).toHaveBeenCalledWith(
      PROJECT_ID,
      CERT_ID,
      'warranty',
      'docx',
      2,
      'warranty-3-v2.docx',
    );
  });

  it('uploads an edited Word and shows the latest edited file', async () => {
    renderDocs();
    const row = await region('Warranty certificate');
    expect(row.getByText(/No edited Word/)).toBeInTheDocument();
    const file = docx();
    fireEvent.change(row.getByLabelText('Upload edited Word'), { target: { files: [file] } });
    await waitFor(() => expect(api.uploadEditedDocument).toHaveBeenCalled());
    expect(api.uploadEditedDocument.mock.calls[0]?.slice(0, 5)).toEqual([
      PROJECT_ID,
      CERT_ID,
      'warranty',
      2,
      file,
    ]);
  });

  it('shows the latest edited file name, who and when', async () => {
    setDocuments([
      status('warranty', {
        edited: {
          fileName: 'fixed.docx',
          uploadedAt: '2026-11-29T11:00:00.000Z',
          uploadedByName: 'Eng Two',
        },
      }),
      status('sectorLetter'),
      status('handover'),
    ]);
    renderDocs();
    const row = await region('Warranty certificate');
    expect(row.getByText('fixed.docx')).toBeInTheDocument();
    expect(row.getByText(/Eng Two/)).toBeInTheDocument();
  });

  it('refuses a file that is not .docx or too big before uploading', async () => {
    renderDocs();
    const row = await region('Warranty certificate');
    const input = row.getByLabelText('Upload edited Word');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] },
    });
    expect(await screen.findByText('The file must be a Word file (.docx).')).toBeInTheDocument();
    fireEvent.change(input, {
      target: { files: [docx('big.docx', CERTIFICATE_DOCUMENT_MAX_BYTES + 1)] },
    });
    expect(await screen.findByText(/The file is larger than/)).toBeInTheDocument();
    expect(api.uploadEditedDocument).not.toHaveBeenCalled();
  });

  it('asks for confirmation (naming the system Word) before freezing the PDF', async () => {
    renderDocs();
    const row = await region('Warranty certificate');
    await userEvent.click(row.getByRole('button', { name: 'Make PDF' }));
    expect(row.getByText(/current Word made by the system/)).toBeInTheDocument();
    expect(api.freezeDocumentPdf).not.toHaveBeenCalled();
    await userEvent.click(row.getByRole('button', { name: 'Yes, make the PDF' }));
    await waitFor(() => expect(api.freezeDocumentPdf).toHaveBeenCalled());
    expect(api.freezeDocumentPdf.mock.calls[0]).toEqual([PROJECT_ID, CERT_ID, 'warranty', 2]);
  });

  it('names the edited Word in the confirmation when one was uploaded, and can be cancelled', async () => {
    setDocuments([
      status('warranty', {
        edited: {
          fileName: 'fixed.docx',
          uploadedAt: '2026-11-29T11:00:00.000Z',
          uploadedByName: 'Eng Two',
        },
      }),
      status('sectorLetter'),
      status('handover'),
    ]);
    renderDocs();
    const row = await region('Warranty certificate');
    await userEvent.click(row.getByRole('button', { name: 'Make PDF' }));
    expect(row.getByText(/frozen from the edited Word/)).toBeInTheDocument();
    await userEvent.click(row.getByRole('button', { name: 'Cancel' }));
    expect(row.queryByText(/frozen from the edited Word/)).not.toBeInTheDocument();
    expect(api.freezeDocumentPdf).not.toHaveBeenCalled();
  });

  it('shows the PDF info and downloads it', async () => {
    setDocuments([status('warranty', { pdf: PDF }), status('sectorLetter'), status('handover')]);
    renderDocs();
    const row = await region('Warranty certificate');
    expect(row.getByText(/PDF made by PM One/)).toBeInTheDocument();
    expect(row.getByText(/from the edited Word/)).toBeInTheDocument();
    await userEvent.click(row.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(api.downloadDocument).toHaveBeenCalled());
    expect(api.downloadDocument.mock.calls[0]).toEqual([
      PROJECT_ID,
      CERT_ID,
      'warranty',
      'pdf',
      2,
      'warranty-3-v2.pdf',
    ]);
  });

  it('has no PDF download before a PDF exists', async () => {
    renderDocs();
    const row = await region('Warranty certificate');
    expect(row.queryByRole('button', { name: 'Download PDF' })).not.toBeInTheDocument();
    expect(row.getByText('No PDF made yet.')).toBeInTheDocument();
  });

  it('hides the write actions without certificates:write', async () => {
    // No role reads certificates without writing them, so the view is rendered read-only directly.
    renderScreen(
      <CertificateDocumentsView
        documents={[status('warranty')]}
        loading={false}
        loadErrorCode={null}
        canWrite={false}
        error={null}
        problem={null}
        busy={null}
        confirming={null}
        askFreeze={vi.fn()}
        cancelFreeze={vi.fn()}
        confirmFreeze={vi.fn()}
        downloadFile={vi.fn()}
        onFileChange={() => vi.fn()}
      />,
    );
    const row = await region('Warranty certificate');
    expect(row.getByRole('button', { name: 'Download Word' })).toBeInTheDocument();
    expect(row.queryByRole('button', { name: 'Make PDF' })).not.toBeInTheDocument();
    expect(row.queryByLabelText('Upload edited Word')).not.toBeInTheDocument();
  });

  it('shows the converter message on a 503', async () => {
    api.freezeDocumentPdf.mockRejectedValue(new ApiClientError('INTERNAL', 503));
    renderDocs();
    const row = await region('Warranty certificate');
    await userEvent.click(row.getByRole('button', { name: 'Make PDF' }));
    await userEvent.click(row.getByRole('button', { name: 'Yes, make the PDF' }));
    expect(
      await screen.findByText('The PDF conversion service is not available now. Try again later.'),
    ).toBeInTheDocument();
  });

  it('names the missing words of a 409 DOCUMENT_TEMPLATE_LABELS_MISSING', async () => {
    api.downloadDocument.mockRejectedValue(
      new ApiClientError('CONFLICT', 409, {
        reason: 'DOCUMENT_TEMPLATE_LABELS_MISSING',
        missing: ['sites', 'total'],
      }),
    );
    renderDocs();
    const row = await region('Warranty certificate');
    await userEvent.click(row.getByRole('button', { name: 'Download Word' }));
    expect(await screen.findByText(/lacks required words/)).toBeInTheDocument();
    expect(screen.getByText('مواقع (…)')).toBeInTheDocument();
    expect(screen.getByText('إجمالي قيمة (…)')).toBeInTheDocument();
  });
});

describe('document conflict reasons', () => {
  const locales: Locale[] = ['ar', 'en', 'fr'];
  it.each(CERTIFICATE_DOCUMENT_CONFLICT_REASONS)('%s has a message in all languages', (reason) => {
    const { key } = documentErrorOf(new ApiClientError('CONFLICT', 409, { reason }));
    expect(key).toBe(DOCUMENT_REASON_MESSAGES[reason]);
    for (const locale of locales) expect(translate(locale, key)).not.toBe(key);
  });

  it('maps a 503 and NOT_DOCX to their messages', () => {
    expect(documentErrorOf(new ApiClientError('INTERNAL', 503)).key).toBe(
      'certificates.documents.converterUnavailable',
    );
    expect(
      documentErrorOf(new ApiClientError('VALIDATION_FAILED', 400, { reason: 'NOT_DOCX' })).key,
    ).toBe('certificates.documents.onlyDocx');
  });
});
