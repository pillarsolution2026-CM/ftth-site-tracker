import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InvoiceTemplate } from '@ftth/shared';
import { INVOICE_TEMPLATE_MAX_BYTES } from '@ftth/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/test-utils/render';
import { CONTRACT_ID } from '@/test-utils/contract';
import { InvoiceTemplateCard } from './invoice-template-card';

const api = vi.hoisted(() => ({ getInvoiceTemplate: vi.fn(), uploadInvoiceTemplate: vi.fn() }));
vi.mock('../api/invoice-template-api', () => api);

function template(overrides: Partial<InvoiceTemplate> = {}): InvoiceTemplate {
  return {
    id: 'a1000000-0000-4000-8000-000000000001',
    contractId: CONTRACT_ID,
    fileName: 'client-invoice.xlsx',
    sizeBytes: 20480,
    uploadedAt: '2026-11-29T10:00:00.000Z',
    uploadedByName: 'Admin One',
    found: [
      { label: 'invoiceNumber', sheet: 'Sheet1', cell: 'B2' },
      { label: 'total', sheet: 'Sheet1', cell: 'F40' },
    ],
    missing: [],
    ...overrides,
  };
}

const xlsx = (name = 't.xlsx', size = 10) => {
  const file = new File(['x'], name, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

beforeEach(() => {
  api.getInvoiceTemplate.mockReset().mockResolvedValue({ template: template() });
  api.uploadInvoiceTemplate.mockReset().mockResolvedValue(template());
});

describe('InvoiceTemplateCard', () => {
  it('shows the file, the found labels with their cells and the empty-file note', async () => {
    renderScreen(<InvoiceTemplateCard contractId={CONTRACT_ID} />);
    expect(await screen.findByText('client-invoice.xlsx')).toBeInTheDocument();
    expect(screen.getByText('Admin One')).toBeInTheDocument();
    expect(screen.getByText(/Upload the client's Excel file empty/)).toBeInTheDocument();
    const found = screen.getByRole('list', { name: 'Labels found' });
    expect(within(found).getByText('فاتورة رقم')).toBeInTheDocument();
    expect(within(found).getByText('Sheet1!B2')).toBeInTheDocument();
    expect(screen.getByText(/every label was found/)).toBeInTheDocument();
  });

  it('lists the missing labels by their Arabic text, with a text marker', async () => {
    api.getInvoiceTemplate.mockResolvedValue({
      template: template({ missing: ['date', 'central'] }),
    });
    renderScreen(<InvoiceTemplateCard contractId={CONTRACT_ID} />);
    const missing = await screen.findByRole('list', { name: 'Missing labels' });
    expect(within(missing).getByText('بتاريخ')).toBeInTheDocument();
    expect(within(missing).getByText('سنترال')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('says so when there is no template yet', async () => {
    api.getInvoiceTemplate.mockResolvedValue({ template: null });
    renderScreen(<InvoiceTemplateCard contractId={CONTRACT_ID} />);
    expect(await screen.findByText(/No template uploaded yet/)).toBeInTheDocument();
    expect(screen.getByLabelText('Upload the template')).toBeInTheDocument();
  });

  it('sends the chosen .xlsx file for upload', async () => {
    renderScreen(<InvoiceTemplateCard contractId={CONTRACT_ID} />);
    const input = await screen.findByLabelText('Replace the template');
    const file = xlsx();
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(api.uploadInvoiceTemplate).toHaveBeenCalled());
    expect(api.uploadInvoiceTemplate.mock.calls[0]?.[0]).toBe(CONTRACT_ID);
    expect(api.uploadInvoiceTemplate.mock.calls[0]?.[1]).toBe(file);
  });

  it('refuses a file that is not .xlsx before uploading', async () => {
    renderScreen(<InvoiceTemplateCard contractId={CONTRACT_ID} />);
    const input = await screen.findByLabelText('Replace the template');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] },
    });
    expect(await screen.findByText('The file must be an Excel file (.xlsx).')).toBeInTheDocument();
    expect(api.uploadInvoiceTemplate).not.toHaveBeenCalled();
  });

  it('refuses a file that is too big before uploading', async () => {
    renderScreen(<InvoiceTemplateCard contractId={CONTRACT_ID} />);
    const input = await screen.findByLabelText('Replace the template');
    fireEvent.change(input, {
      target: { files: [xlsx('big.xlsx', INVOICE_TEMPLATE_MAX_BYTES + 1)] },
    });
    expect(await screen.findByText(/The file is larger than/)).toBeInTheDocument();
    expect(api.uploadInvoiceTemplate).not.toHaveBeenCalled();
  });

  it('is read-only for a non-admin', async () => {
    renderScreen(<InvoiceTemplateCard contractId={CONTRACT_ID} canWrite={false} />);
    expect(await screen.findByText('client-invoice.xlsx')).toBeInTheDocument();
    expect(screen.queryByLabelText('Replace the template')).not.toBeInTheDocument();
    expect(screen.getByText('Only the admin can upload.')).toBeInTheDocument();
  });
});
