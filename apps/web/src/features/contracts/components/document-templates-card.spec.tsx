import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  CERTIFICATE_DOCUMENT_MAX_BYTES,
  type CertificateDocumentTemplate,
  type CertificateDocumentTemplatesResponse,
} from '@ftth/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/test-utils/render';
import { CONTRACT_ID } from '@/test-utils/contract';
import { DocumentTemplatesCard } from './document-templates-card';

const api = vi.hoisted(() => ({ getDocumentTemplates: vi.fn(), uploadDocumentTemplate: vi.fn() }));
vi.mock('../api/document-templates-api', () => api);

function template(
  type: CertificateDocumentTemplate['type'],
  overrides: Partial<CertificateDocumentTemplate> = {},
): CertificateDocumentTemplate {
  return {
    id: 'a1000000-0000-4000-8000-000000000001',
    contractId: CONTRACT_ID,
    type,
    fileName: `${type}.docx`,
    sizeBytes: 20480,
    uploadedAt: '2026-11-29T10:00:00.000Z',
    uploadedByName: 'Admin One',
    found: ['certificateNumber', 'governorate'],
    missing: [],
    ...overrides,
  };
}

function setTemplates(templates: CertificateDocumentTemplatesResponse['templates']) {
  api.getDocumentTemplates.mockResolvedValue({ templates });
}

const docx = (name = 't.docx', size = 10) => {
  const file = new File(['x'], name, {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

const region = async (name: string) => within(await screen.findByRole('region', { name }));

beforeEach(() => {
  api.getDocumentTemplates.mockReset();
  api.uploadDocumentTemplate.mockReset().mockResolvedValue(template('warranty'));
  setTemplates({ warranty: template('warranty'), sectorLetter: null, handover: null });
});

describe('DocumentTemplatesCard', () => {
  it('shows the three document types, the file and who uploaded it', async () => {
    renderScreen(<DocumentTemplatesCard contractId={CONTRACT_ID} />);
    const warranty = await region('Warranty certificate');
    expect(warranty.getByText('warranty.docx')).toBeInTheDocument();
    expect(warranty.getByText('Admin One')).toBeInTheDocument();
    expect(warranty.getByText(/every required word was found/)).toBeInTheDocument();
    const found = warranty.getByRole('list', { name: /Words found/ });
    expect(within(found).getByText('محافظة ……')).toBeInTheDocument();
    const sector = await region('Letter to the sector head');
    expect(sector.getByText('No template uploaded for this document yet.')).toBeInTheDocument();
    expect(sector.getByLabelText('Upload the Word template')).toBeInTheDocument();
    expect(await region('Initial handover certificate')).toBeTruthy();
  });

  it('names each missing word in Arabic with a text marker and the bracket hint', async () => {
    setTemplates({
      warranty: template('warranty', { missing: ['workOrder', 'central'] }),
      sectorLetter: null,
      handover: null,
    });
    renderScreen(<DocumentTemplatesCard contractId={CONTRACT_ID} />);
    const warranty = await region('Warranty certificate');
    const missing = warranty.getByRole('list', { name: /Words missing/ });
    expect(within(missing).getByText('أمر تكليف رقم (…)')).toBeInTheDocument();
    expect(within(missing).getByText('سنترال ……')).toBeInTheDocument();
    expect(warranty.getByRole('alert')).toBeInTheDocument();
    expect(warranty.getByText(/inside the brackets or in place of the dots/)).toBeInTheDocument();
  });

  it('uploads the chosen .docx for its own type', async () => {
    renderScreen(<DocumentTemplatesCard contractId={CONTRACT_ID} />);
    const sector = await region('Letter to the sector head');
    const file = docx();
    fireEvent.change(sector.getByLabelText('Upload the Word template'), {
      target: { files: [file] },
    });
    await waitFor(() => expect(api.uploadDocumentTemplate).toHaveBeenCalled());
    expect(api.uploadDocumentTemplate.mock.calls[0]?.slice(0, 3)).toEqual([
      CONTRACT_ID,
      'sectorLetter',
      file,
    ]);
  });

  it('refuses a wrong type or a too big file before uploading', async () => {
    renderScreen(<DocumentTemplatesCard contractId={CONTRACT_ID} />);
    const warranty = await region('Warranty certificate');
    const input = warranty.getByLabelText('Replace the Word template');
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.xlsx')] } });
    expect(await screen.findByText('The file must be a Word file (.docx).')).toBeInTheDocument();
    fireEvent.change(input, {
      target: { files: [docx('big.docx', CERTIFICATE_DOCUMENT_MAX_BYTES + 1)] },
    });
    expect(await screen.findByText(/The file is larger than/)).toBeInTheDocument();
    expect(api.uploadDocumentTemplate).not.toHaveBeenCalled();
  });

  it('is read-only for a non-admin', async () => {
    renderScreen(<DocumentTemplatesCard contractId={CONTRACT_ID} canWrite={false} />);
    const warranty = await region('Warranty certificate');
    expect(warranty.queryByLabelText('Replace the Word template')).not.toBeInTheDocument();
    expect(screen.getByText('Only the admin can upload.')).toBeInTheDocument();
  });
});
