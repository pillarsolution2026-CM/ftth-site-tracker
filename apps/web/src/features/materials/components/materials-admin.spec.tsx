import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MaterialRow, MaterialsAdminResponse } from '@ftth/shared';
import { ApiClientError } from '@/shared/api/bff-client';
import { renderScreen } from '@/test-utils/render';
import { MaterialsAdmin } from './materials-admin';
import { MaterialsNavBadge } from './materials-nav-badge';

const api = vi.hoisted(() => ({
  getMaterialsAdmin: vi.fn(),
  setMaterialChoice: vi.fn(),
  setBaseMaterial: vi.fn(),
}));
vi.mock('../api/materials-api', () => api);

const NONE = { kind: null, specs: {}, main: null, place: null, source: 'none' } as const;

const odf: MaterialRow = {
  key: 'odf 144',
  name: 'ODF 144',
  unit: 'عدد',
  state: { kind: 'odf', specs: { cores: '144' }, main: 'ODF', place: null, source: 'rule' },
  warning: null,
  choiceVersion: 0,
};
const bundle: MaterialRow = {
  key: 'bundle',
  name: 'Bundle 1x24 7/3.5',
  unit: 'متر',
  state: {
    kind: 'bundle',
    specs: { ways: '24', size: '7/3.5' },
    main: 'بنادل',
    place: null,
    source: 'manual',
  },
  warning: null,
  choiceVersion: 2,
};
const mystery: MaterialRow = {
  key: 'mystery item',
  name: 'Mystery item',
  unit: 'عدد',
  state: NONE,
  warning: 'unread',
  choiceVersion: 0,
};

const response = (overrides: Partial<MaterialsAdminResponse> = {}): MaterialsAdminResponse => ({
  base: [odf, bundle, mystery],
  unread: [
    { key: 'mystery item', name: 'Mystery item', unit: 'عدد', contractCount: 3, choiceVersion: 0 },
  ],
  knownMains: ['ODF', 'بنادل'],
  ...overrides,
});

beforeEach(() => {
  vi.resetAllMocks();
  api.getMaterialsAdmin.mockResolvedValue(response());
  api.setMaterialChoice.mockResolvedValue(response());
  api.setBaseMaterial.mockResolvedValue(response());
});

describe('MaterialsAdmin', () => {
  it('shows a loading state, then the warnings before the base list', async () => {
    renderScreen(<MaterialsAdmin />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    const warnings = await screen.findByRole('heading', {
      name: 'Materials the system could not read',
    });
    const baseTitle = screen.getByRole('heading', { name: 'Base list' });
    expect(
      warnings.compareDocumentPosition(baseTitle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const item = warnings.closest('div')?.querySelector('li') as HTMLElement;
    expect(within(item).getByText('Mystery item')).toBeInTheDocument();
    expect(within(item).getByText('3 contracts').closest('bdi')).toHaveAttribute('dir', 'ltr');
  });

  it('lists the base list with kind, specs in words, works group and source', async () => {
    renderScreen(<MaterialsAdmin />);
    const table = await screen.findByRole('table', { name: 'Base list' });
    const row = within(table).getByText('ODF 144').closest('tr') as HTMLElement;
    expect(within(row).getByText('Cores:')).toBeInTheDocument();
    expect(within(row).getByText('144').closest('bdi')).toHaveAttribute('dir', 'ltr');
    expect(within(row).getByText('Read by the rule')).toBeInTheDocument();
    const manual = within(table).getByText('Bundle 1x24 7/3.5').closest('tr') as HTMLElement;
    expect(within(manual).getByText('Set by the admin')).toBeInTheDocument();
    expect(within(manual).getByText('Tubes:')).toBeInTheDocument();
  });

  it('shows an error with a reload button when loading fails', async () => {
    api.getMaterialsAdmin.mockRejectedValueOnce(new ApiClientError('FORBIDDEN', 403));
    const user = userEvent.setup();
    renderScreen(<MaterialsAdmin />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    expect(await screen.findByRole('table', { name: 'Base list' })).toBeInTheDocument();
  });

  it('shows empty lists without warnings', async () => {
    api.getMaterialsAdmin.mockResolvedValue(response({ base: [], unread: [] }));
    renderScreen(<MaterialsAdmin />);
    expect(await screen.findByText('The base list is empty.')).toBeInTheDocument();
    expect(screen.queryByText('Materials the system could not read')).not.toBeInTheDocument();
  });

  it('sets a choice for an unread name: only the specs of the kind, sent after validation', async () => {
    const user = userEvent.setup();
    renderScreen(<MaterialsAdmin />);
    await user.click(
      (await screen.findAllByRole('button', { name: 'Set Mystery item' })).at(0) as HTMLElement,
    );
    expect(screen.getByText(/applies to all contracts and every list/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save the choice' }));
    expect(screen.getAllByText('Choose the kind').length).toBeGreaterThan(0);
    expect(api.setMaterialChoice).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText('Kind'), 'odf');
    expect(screen.queryByLabelText(/Tubes/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save the choice' }));
    expect(await screen.findByText('This spec is required for this kind')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Cores/), '144');
    await user.click(screen.getByRole('button', { name: 'Save the choice' }));
    await waitFor(() =>
      expect(api.setMaterialChoice).toHaveBeenCalledWith({
        name: 'Mystery item',
        choice: { kind: 'odf', specs: { cores: '144' }, main: null },
        expectedVersion: 0,
      }),
    );
    expect(
      await screen.findByText(/Saved\. The choice applies to all contracts/),
    ).toBeInTheDocument();
    expect(api.getMaterialsAdmin).toHaveBeenCalledTimes(2);
  });

  it('types the size as 3.5\\7 and sends 7/3.5; shows the kind default and needs a group for other', async () => {
    const user = userEvent.setup();
    renderScreen(<MaterialsAdmin />);
    await user.click(
      (await screen.findAllByRole('button', { name: 'Set Mystery item' })).at(0) as HTMLElement,
    );
    await user.selectOptions(screen.getByLabelText('Kind'), 'bundle');
    expect(screen.getByText(/the default of this kind is used: بنادل/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Tubes/), '24');
    await user.type(screen.getByLabelText(/Size/), '3.5\\7');
    await user.click(screen.getByRole('button', { name: 'Save the choice' }));
    await waitFor(() =>
      expect(api.setMaterialChoice).toHaveBeenCalledWith(
        expect.objectContaining({
          choice: { kind: 'bundle', specs: { ways: '24', size: '7/3.5' }, main: null },
        }),
      ),
    );
    await user.click(
      (await screen.findAllByRole('button', { name: 'Set Mystery item' })).at(0) as HTMLElement,
    );
    await user.selectOptions(screen.getByLabelText('Kind'), 'other');
    await user.click(screen.getByRole('button', { name: 'Save the choice' }));
    expect(await screen.findByText('This kind needs a works main group')).toBeInTheDocument();
  });

  it('lets a box be without splitter (0) and keeps the works group override', async () => {
    const user = userEvent.setup();
    renderScreen(<MaterialsAdmin />);
    await user.click(
      (await screen.findAllByRole('button', { name: 'Set Mystery item' })).at(0) as HTMLElement,
    );
    await user.selectOptions(screen.getByLabelText('Kind'), 'box');
    await user.type(screen.getByLabelText(/Maximum capacity/), '8');
    await user.click(screen.getByRole('checkbox', { name: 'Without splitter' }));
    expect(screen.getByLabelText(/Splitter outputs/)).toBeDisabled();
    await user.type(screen.getByLabelText(/Works main group/), 'ODF');
    await user.click(screen.getByRole('button', { name: 'Save the choice' }));
    await waitFor(() =>
      expect(api.setMaterialChoice).toHaveBeenCalledWith(
        expect.objectContaining({
          choice: { kind: 'box', specs: { capacity: '8', splitter: '0' }, main: 'ODF' },
        }),
      ),
    );
  });

  it('on a conflict (409) says so, closes the editor and reloads the list', async () => {
    api.setMaterialChoice.mockRejectedValue(new ApiClientError('CONFLICT', 409));
    const user = userEvent.setup();
    renderScreen(<MaterialsAdmin />);
    await user.click(
      (await screen.findAllByRole('button', { name: 'Set Mystery item' })).at(0) as HTMLElement,
    );
    await user.selectOptions(screen.getByLabelText('Kind'), 'odf');
    await user.type(screen.getByLabelText(/Cores/), '36');
    await user.click(screen.getByRole('button', { name: 'Save the choice' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed by someone else/);
    expect(screen.queryByRole('form', { name: /Set the material/ })).not.toBeInTheDocument();
    await waitFor(() => expect(api.getMaterialsAdmin).toHaveBeenCalledTimes(2));
  });

  it('goes back to the rule for a manual choice', async () => {
    const user = userEvent.setup();
    renderScreen(<MaterialsAdmin />);
    await user.click(
      await screen.findByRole('button', { name: 'Back to the rule for Bundle 1x24 7/3.5' }),
    );
    await waitFor(() =>
      expect(api.setMaterialChoice).toHaveBeenCalledWith({
        name: 'Bundle 1x24 7/3.5',
        choice: null,
        expectedVersion: 2,
      }),
    );
    expect(
      screen.queryByRole('button', { name: 'Back to the rule for ODF 144' }),
    ).not.toBeInTheDocument();
  });

  it('shows what the rule reads while the name is typed and adds to the base list', async () => {
    const user = userEvent.setup();
    renderScreen(<MaterialsAdmin />);
    await screen.findByRole('table', { name: 'Base list' });
    await user.type(screen.getByLabelText('Material name'), 'ODF 36');
    expect(await screen.findByText(/The system reads:/)).toHaveTextContent(/ODF · Cores 36/);
    await user.clear(screen.getByLabelText('Material name'));
    await user.type(screen.getByLabelText('Material name'), 'zzz');
    expect(screen.getByText(/cannot read this name/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Unit'), 'عدد');
    await user.click(screen.getByRole('button', { name: 'Add to the base list' }));
    await waitFor(() =>
      expect(api.setBaseMaterial).toHaveBeenCalledWith({ name: 'zzz', unit: 'عدد', active: true }),
    );
  });

  it('asks for the unit before adding and says when the material is already there (409)', async () => {
    api.setBaseMaterial.mockRejectedValue(new ApiClientError('CONFLICT', 409));
    const user = userEvent.setup();
    renderScreen(<MaterialsAdmin />);
    await screen.findByRole('table', { name: 'Base list' });
    await user.type(screen.getByLabelText('Material name'), 'ODF 144');
    await user.click(screen.getByRole('button', { name: 'Add to the base list' }));
    expect(await screen.findByText(/Enter the name and the unit/)).toBeInTheDocument();
    expect(api.setBaseMaterial).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Unit'), 'عدد');
    await user.click(screen.getByRole('button', { name: 'Add to the base list' }));
    expect(
      await screen.findByText('This material is already in the base list.'),
    ).toBeInTheDocument();
  });

  it('takes a material out only after a confirmation', async () => {
    const user = userEvent.setup();
    renderScreen(<MaterialsAdmin />);
    await user.click(await screen.findByRole('button', { name: 'Remove ODF 144' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Remove ODF 144 from the base list?');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.setBaseMaterial).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove ODF 144' }));
    await user.click(screen.getByRole('button', { name: 'Yes, remove it' }));
    await waitFor(() =>
      expect(api.setBaseMaterial).toHaveBeenCalledWith({
        name: 'ODF 144',
        unit: 'عدد',
        active: false,
      }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('shows the Arabic texts in the Arabic locale', async () => {
    renderScreen(<MaterialsAdmin />, { locale: 'ar' });
    expect(
      await screen.findByRole('heading', { name: 'أصناف السيستم ماقراهاش' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'المهمات' })).toBeInTheDocument();
  });
});

describe('MaterialsNavBadge', () => {
  it('shows the unread count with a text alternative, nothing when all are read', async () => {
    const { unmount } = renderScreen(<MaterialsNavBadge />);
    expect(await screen.findByText('1 not read')).toHaveClass('sr-only');
    unmount();
    api.getMaterialsAdmin.mockResolvedValue(response({ unread: [] }));
    const { container } = renderScreen(<MaterialsNavBadge />);
    await waitFor(() => expect(api.getMaterialsAdmin).toHaveBeenCalledTimes(2));
    expect(container).toBeEmptyDOMElement();
  });
});
