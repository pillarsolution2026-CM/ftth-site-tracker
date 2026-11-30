import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContractMaterialsResponse, MaterialRow } from '@ftth/shared';
import { ApiClientError } from '@/shared/api/bff-client';
import { CONTRACT_ID } from '@/test-utils/contract';
import { renderScreen } from '@/test-utils/render';
import { ContractMaterialsCard } from './contract-materials-card';

const api = vi.hoisted(() => ({
  getContractMaterials: vi.fn(),
  uploadMaterialsSheet: vi.fn(),
  deleteMaterialsSheet: vi.fn(),
  setMaterialChoice: vi.fn(),
}));
vi.mock('../api/materials-api', () => api);

const row = (overrides: Partial<MaterialRow>): MaterialRow => ({
  key: 'k',
  name: 'Item',
  unit: 'عدد',
  state: { kind: 'odf', specs: { cores: '144' }, main: 'ODF', place: null, source: 'rule' },
  warning: null,
  choiceVersion: 0,
  ...overrides,
});

const unread = row({
  key: 'mystery item',
  name: 'Mystery item',
  state: { kind: null, specs: {}, main: null, place: null, source: 'none' },
  warning: 'unread',
});
const noWorks = row({
  key: 'odf 144',
  name: 'ODF 144',
  warning: 'no_works_group',
  choiceVersion: 4,
});
const fine = row({
  key: 'rack 42u',
  name: 'RACK 42U',
  state: { kind: 'rack', specs: { heightU: '42' }, main: 'RACK', place: null, source: 'rule' },
});

const withSheet = (rows: MaterialRow[]): ContractMaterialsResponse => ({
  contractId: CONTRACT_ID,
  sheet: {
    fileName: 'contract-materials.xlsx',
    uploadedAt: '2026-11-29T10:00:00.000Z',
    uploadedByName: 'Admin One',
  },
  rows,
  knownMains: ['ODF', 'RACK'],
});
const baseOnly = (rows: MaterialRow[]): ContractMaterialsResponse => ({
  contractId: CONTRACT_ID,
  sheet: null,
  rows,
  knownMains: ['ODF'],
});

const xlsx = (name = 'm.xlsx', size = 10) => {
  const file = new File(['x'], name, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

beforeEach(() => {
  vi.resetAllMocks();
  api.getContractMaterials.mockResolvedValue(withSheet([unread, noWorks, fine]));
  api.uploadMaterialsSheet.mockResolvedValue(withSheet([fine]));
  api.deleteMaterialsSheet.mockResolvedValue(baseOnly([fine]));
  api.setMaterialChoice.mockResolvedValue({ base: [], unread: [], knownMains: [] });
});

describe('ContractMaterialsCard', () => {
  it('shows the sheet in force with its file, date and uploader', async () => {
    renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(await screen.findByText('In force: the contract own sheet')).toBeInTheDocument();
    expect(screen.getByText('contract-materials.xlsx').closest('bdi')).toHaveAttribute(
      'dir',
      'ltr',
    );
    expect(screen.getByText('Admin One')).toBeInTheDocument();
  });

  it('says the base list is in force when there is no sheet', async () => {
    api.getContractMaterials.mockResolvedValue(baseOnly([fine]));
    renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    expect(await screen.findByText('In force: the base list')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove the sheet' })).not.toBeInTheDocument();
    expect(screen.getByText('No warnings in this list.')).toBeInTheDocument();
  });

  it('puts the warnings on top with their count and says they do not block approval', async () => {
    renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    const title = await screen.findByRole('heading', { name: /Warnings:/ });
    expect(title).toHaveTextContent('Warnings: 2');
    expect(screen.getByText('Warnings do not stop the contract approval.')).toBeInTheDocument();
    const list = title.closest('div') as HTMLElement;
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(
      within(items.at(0) as HTMLElement).getByText('The system could not read this name'),
    ).toBeInTheDocument();
    expect(
      within(items.at(0) as HTMLElement).getByRole('button', { name: 'Set Mystery item' }),
    ).toBeInTheDocument();
    expect(
      within(items.at(1) as HTMLElement).getByText(
        'No line of the works group "ODF" in this contract BOQ',
      ),
    ).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Materials of this contract' });
    expect(title.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens the same editor for a no_works_group row and saves with its version', async () => {
    const user = userEvent.setup();
    renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    const list = (await screen.findByRole('heading', { name: /Warnings:/ })).closest(
      'div',
    ) as HTMLElement;
    await user.click(within(list).getByRole('button', { name: 'Set ODF 144' }));
    expect(screen.getByLabelText('Kind')).toHaveValue('odf');
    await user.type(screen.getByLabelText(/Works main group/), 'RACK');
    await user.click(screen.getByRole('button', { name: 'Save the choice' }));
    await waitFor(() =>
      expect(api.setMaterialChoice).toHaveBeenCalledWith({
        name: 'ODF 144',
        choice: { kind: 'odf', specs: { cores: '144' }, main: 'RACK' },
        expectedVersion: 4,
      }),
    );
  });

  it('refetches and shows the message on a version conflict (409)', async () => {
    api.setMaterialChoice.mockRejectedValue(new ApiClientError('CONFLICT', 409));
    const user = userEvent.setup();
    renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    const list = (await screen.findByRole('heading', { name: /Warnings:/ })).closest(
      'div',
    ) as HTMLElement;
    await user.click(within(list).getByRole('button', { name: 'Set ODF 144' }));
    await user.click(screen.getByRole('button', { name: 'Save the choice' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed by someone else/);
    await waitFor(() => expect(api.getContractMaterials).toHaveBeenCalledTimes(2));
  });

  it('uploads a sheet and refreshes the list', async () => {
    renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    const input = await screen.findByLabelText('Replace the sheet (.xlsx)');
    fireEvent.change(input, { target: { files: [xlsx()] } });
    await waitFor(() =>
      expect(api.uploadMaterialsSheet).toHaveBeenCalledWith(
        CONTRACT_ID,
        expect.any(File),
        expect.objectContaining({ onProgress: expect.any(Function) }),
      ),
    );
    await waitFor(() => expect(api.getContractMaterials).toHaveBeenCalledTimes(2));
  });

  it('refuses a file that is not .xlsx or is too big before sending it', async () => {
    renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    const input = await screen.findByLabelText('Replace the sheet (.xlsx)');
    fireEvent.change(input, { target: { files: [xlsx('m.csv')] } });
    expect(await screen.findByText('Only an .xlsx file is accepted.')).toBeInTheDocument();
    fireEvent.change(input, { target: { files: [xlsx('m.xlsx', 6 * 1024 * 1024)] } });
    expect(await screen.findByText('The file is larger than 5.0 MB.')).toBeInTheDocument();
    expect(api.uploadMaterialsSheet).not.toHaveBeenCalled();
  });

  it('shows the 422 sheet problems row by row and says nothing was stored', async () => {
    api.uploadMaterialsSheet.mockRejectedValue(
      new ApiClientError('IMPORT_INVALID', 422, {
        reason: 'MATERIALS_SHEET',
        problems: [
          { problem: 'unit_missing', row: 5, name: 'Item A' },
          { problem: 'duplicate', row: 9, name: 'Item B' },
          { problem: 'empty', row: 0, name: null },
        ],
      }),
    );
    renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    fireEvent.change(await screen.findByLabelText('Replace the sheet (.xlsx)'), {
      target: { files: [xlsx()] },
    });
    const list = await screen.findByRole('list', { name: 'The sheet was rejected' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Row 5: The unit is missing (Item A)');
    expect(
      within(items.at(0) as HTMLElement)
        .getByText('Row 5')
        .closest('bdi'),
    ).toHaveAttribute('dir', 'ltr');
    expect(items[1]).toHaveTextContent('Row 9: The same name appears again with another unit');
    expect(items[2]).toHaveTextContent('The file: No material under the headers');
    expect(screen.getByText(/Nothing was stored/)).toBeInTheDocument();
  });

  it('shows a plain error for any other failure', async () => {
    api.uploadMaterialsSheet.mockRejectedValue(new ApiClientError('FORBIDDEN', 403));
    renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    fireEvent.change(await screen.findByLabelText('Replace the sheet (.xlsx)'), {
      target: { files: [xlsx()] },
    });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('removes the sheet only after a confirmation that says it goes back to the base list', async () => {
    const user = userEvent.setup();
    renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    await user.click(await screen.findByRole('button', { name: 'Remove the sheet' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('The contract goes back to the base list.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.deleteMaterialsSheet).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove the sheet' }));
    await user.click(screen.getByRole('button', { name: 'Yes, remove the sheet' }));
    await waitFor(() => expect(api.deleteMaterialsSheet).toHaveBeenCalledWith(CONTRACT_ID));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('shows an empty list and a load error', async () => {
    api.getContractMaterials.mockResolvedValueOnce(baseOnly([]));
    const { unmount } = renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    expect(await screen.findByText('No materials in this list.')).toBeInTheDocument();
    unmount();
    api.getContractMaterials.mockRejectedValueOnce(new ApiClientError('FORBIDDEN', 403));
    renderScreen(<ContractMaterialsCard contractId={CONTRACT_ID} />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
