import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { BLOWING_MAIN_GROUP, BOX_MAIN_GROUP } from '@ftth/shared';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import {
  draftOfMaterial,
  failureOfProblem,
  type MaterialDraft,
  type MaterialFailure,
} from '../model/installed-materials-model';
import { MATERIAL_A, materialLine, offeredMaterial } from '../testing/fixtures';
import { MaterialsEditor, type MaterialsEditorProps } from './materials-editor';

const OFFERED = [
  offeredMaterial('Blown cable 48', 'abf'),
  offeredMaterial('Bundle 12', 'bundle'),
  offeredMaterial('Pipe 20', 'pipe', 'Civil group'),
];

type Overrides = Partial<Omit<MaterialsEditorProps, 'drafts' | 'onChange'>> & {
  initial?: MaterialDraft[];
  onChange?: (drafts: MaterialDraft[]) => void;
};

/** The editor is controlled: this host holds the drafts, as the screens using it do. */
function Host({ initial = [], onChange, ...props }: Overrides) {
  const [drafts, setDrafts] = useState<MaterialDraft[]>(initial);
  return (
    <MaterialsEditor
      idBase="test"
      offered={OFFERED}
      hasCabinet={false}
      line={{ main: BLOWING_MAIN_GROUP, quantity: '100' }}
      attempted={false}
      failure={null}
      {...props}
      drafts={drafts}
      onChange={(next) => {
        setDrafts(next);
        onChange?.(next);
      }}
    />
  );
}

function view(overrides: Overrides = {}, locale: 'en' | 'ar' = 'en') {
  return render(
    <LocaleProvider locale={locale}>
      <Host {...overrides} />
    </LocaleProvider>,
  );
}

const recorded = (patch = {}) => draftOfMaterial(materialLine(patch));

describe('MaterialsEditor, the reusable materials of a works line (ADR-066)', () => {
  it('says there is none yet and offers the list to add from', () => {
    view();
    expect(screen.getByText(/No materials on this line yet/)).toBeInTheDocument();
    const add = screen.getByLabelText('Add a material');
    expect(
      within(add)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Choose the material', 'Blown cable 48', 'Bundle 12', 'Pipe 20']);
  });

  it('adds the first blown cable of a blowing line with the line quantity', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    view({ onChange });
    await user.selectOptions(screen.getByLabelText('Add a material'), 'Blown cable 48');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByLabelText('Quantity (m) (required)')).toHaveValue('100');
    expect(onChange.mock.lastCall?.[0]).toHaveLength(1);
    expect(onChange.mock.lastCall?.[0][0]).toMatchObject({ id: null, name: 'Blown cable 48' });
    expect(screen.getByText('Blowing work quantity: 100')).toBeInTheDocument();
  });

  it('does not guess the quantity of another material or a second cable', async () => {
    const user = userEvent.setup();
    view({ initial: [recorded({ quantity: '60' })] });
    await user.selectOptions(screen.getByLabelText('Add a material'), 'Blown cable 48');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const quantities = screen.getAllByLabelText('Quantity (m) (required)');
    expect(quantities.map((input) => (input as HTMLInputElement).value)).toEqual(['60', '']);
  });

  it('removes a material', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    view({ initial: [recorded()], onChange });
    await user.click(screen.getByRole('button', { name: 'Remove the material Blown cable 48' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(screen.queryByLabelText('Quantity (m) (required)')).toBeNull();
  });

  it('turns Arabic digits into Latin ones as they are typed', async () => {
    const user = userEvent.setup();
    view({ initial: [recorded({ quantity: '' })] });
    const quantity = screen.getByLabelText('Quantity (m) (required)');
    await user.type(quantity, '٥٠');
    expect(quantity).toHaveValue('50');
  });

  it('shows the fields the kind takes, the bundle number being required only on a cabinet', () => {
    const bundle = recorded({ kind: 'bundle', name: 'Bundle 12', quantity: '10' });
    const { unmount } = view({ initial: [bundle], hasCabinet: false });
    expect(screen.getByLabelText('Bundle number')).toBeInTheDocument();
    expect(screen.getByLabelText('Drum start (m)')).toBeInTheDocument();
    expect(screen.queryByLabelText('Address')).toBeNull();
    unmount();
    view({ initial: [bundle], hasCabinet: true, attempted: true });
    expect(screen.getByLabelText('Bundle number (required)')).toBeInTheDocument();
    expect(
      screen.getByText('This field is required for this kind of material'),
    ).toBeInTheDocument();
  });

  it('checks the drum difference live, with the shared rule', async () => {
    const user = userEvent.setup();
    view({ initial: [recorded({ quantity: '100' })] });
    await user.type(screen.getByLabelText('Drum start (m)'), '0');
    await user.type(screen.getByLabelText('Drum end (m)'), '90');
    expect(screen.getByText('Drum difference: 90 m')).toBeInTheDocument();
    expect(
      screen.getByText(/The drum difference \(90\) is not the quantity \(100\)/),
    ).toBeVisible();
    await user.clear(screen.getByLabelText('Drum end (m)'));
    await user.type(screen.getByLabelText('Drum end (m)'), '100');
    expect(screen.queryByText(/is not the quantity/)).toBeNull();
  });

  it('warns live when the blown cable is not the blowing quantity of the line', async () => {
    const user = userEvent.setup();
    view({ initial: [recorded({ quantity: '99' })] });
    expect(
      screen.getByText(
        /Blown cable in the materials \(99\) is not the blowing quantity of the line \(100\)/,
      ),
    ).toBeInTheDocument();
    const quantity = screen.getByLabelText('Quantity (m) (required)');
    await user.clear(quantity);
    await user.type(quantity, '100');
    expect(screen.queryByText(/is not the blowing quantity/)).toBeNull();
  });

  it('shows every problem of the line at once, the cable one beside a drum difference (item 39)', () => {
    view({
      initial: [
        draftOfMaterial(
          materialLine({
            quantity: '99',
            details: {
              drumStart: '0',
              drumEnd: '90',
              bundleNo: null,
              tubeColour: null,
              address: null,
            },
          }),
        ),
      ],
    });
    expect(screen.getByText(/The drum difference \(90\) is not the quantity \(99\)/)).toBeVisible();
    expect(
      screen.getByText(
        /Blown cable in the materials \(99\) is not the blowing quantity of the line \(100\)/,
      ),
    ).toBeInTheDocument();
  });

  it('picks the tube colour of a box from the twelve, keeping one typed before (ADR-095)', async () => {
    const user = userEvent.setup();
    const changes = vi.fn();
    const box = draftOfMaterial(
      materialLine({
        kind: 'box',
        name: 'Box 8 cores',
        unit: 'pc',
        main: BOX_MAIN_GROUP,
        quantity: '1',
      }),
    );
    const { unmount } = view({
      initial: [box],
      offered: [offeredMaterial('Box 8 cores', 'box', BOX_MAIN_GROUP, 'pc')],
      line: { main: BOX_MAIN_GROUP, quantity: '1' },
      onChange: changes,
    });
    const colour = screen.getByRole('combobox', { name: 'Tube colour (required)' });
    // the placeholder and the owner's twelve
    expect(within(colour).getAllByRole('option')).toHaveLength(13);
    expect(within(colour).getByRole('option', { name: 'Slate (gray)' })).toBeInTheDocument();
    await user.selectOptions(colour, 'Orange');
    expect(changes).toHaveBeenLastCalledWith([expect.objectContaining({ tubeColour: 'orange' })]);
    unmount();
    view({ initial: [{ ...box, tubeColour: 'Dark red' }] }, 'en');
    expect(
      screen.getByRole('option', { name: 'Dark red (typed before the colour list)' }),
    ).toBeInTheDocument();
  });

  it('follows the quantity of the line it is given (a correction of the line quantity)', () => {
    const { rerender } = render(
      <LocaleProvider locale="en">
        <Host
          initial={[recorded({ quantity: '100' })]}
          line={{ main: BLOWING_MAIN_GROUP, quantity: '100' }}
        />
      </LocaleProvider>,
    );
    expect(screen.queryByText(/is not the blowing quantity/)).toBeNull();
    rerender(
      <LocaleProvider locale="en">
        <Host
          initial={[recorded({ quantity: '100' })]}
          line={{ main: BLOWING_MAIN_GROUP, quantity: '120' }}
        />
      </LocaleProvider>,
    );
    expect(screen.getByText(/is not the blowing quantity of the line \(120\)/)).toBeInTheDocument();
  });

  it('shows a refusal that names a material beside it (0-based index), and the others on the list', () => {
    const drum: MaterialFailure = failureOfProblem('DRUM_MISMATCH', {
      index: '1',
      drumLength: '90',
      quantity: '100',
    });
    view({
      initial: [recorded(), recorded({ id: MATERIAL_A.replace('a', 'b'), quantity: '100' })],
      failure: drum,
    });
    const second = document.querySelectorAll('[data-material-draft]')[1] as HTMLElement;
    expect(within(second).getByText(/The drum difference \(90\)/)).toBeInTheDocument();
    const first = document.querySelectorAll('[data-material-draft]')[0] as HTMLElement;
    expect(within(first).queryByText(/The drum difference \(90\)/)).toBeNull();
  });

  it('shows a refusal with no index on the list', () => {
    view({
      initial: [recorded({ quantity: '100' })],
      failure: failureOfProblem('PATCH_CORDS_BELOW_MIN', { minimum: '12', recorded: '10' }),
    });
    expect(
      screen.getByText(/Below the minimum of patch cords: recorded 10, needed 12/),
    ).toBeInTheDocument();
  });

  it('says at the line that a box installation needs its box, until one is added (ADR-084)', async () => {
    const user = userEvent.setup();
    const boxList = [
      offeredMaterial('Box riser', 'box_riser', BOX_MAIN_GROUP, 'pc'),
      offeredMaterial('Box 8 cores', 'box', BOX_MAIN_GROUP, 'pc'),
    ];
    view({ offered: boxList, line: { main: BOX_MAIN_GROUP, quantity: '1', needsBox: true } });
    const needed = /A box installation is not saved without the box itself/;
    expect(screen.getByText(needed)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Add a material'), 'Box riser');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    // Another material of the box group is not the box (once its quantity is a number).
    await user.type(screen.getByRole('textbox', { name: /Quantity/ }), '1');
    expect(screen.getByText(needed)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Add a material'), 'Box 8 cores');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.queryByText(needed)).toBeNull();
  });

  it('says nothing of the box on a line that does not install one', () => {
    view({
      offered: [offeredMaterial('Box 8 cores', 'box', BOX_MAIN_GROUP, 'pc')],
      line: { main: BOX_MAIN_GROUP, quantity: '1', needsBox: false },
    });
    expect(screen.queryByText(/A box installation is not saved/)).toBeNull();
  });

  it('says it in Arabic', () => {
    view(
      {
        offered: [offeredMaterial('Box 8 cores', 'box', BOX_MAIN_GROUP, 'pc')],
        line: { main: BOX_MAIN_GROUP, quantity: '1', needsBox: true },
      },
      'ar',
    );
    expect(screen.getByText(/لا يُحفظ تركيب البوكس بدون مهمة البوكس نفسه/)).toBeInTheDocument();
  });

  it('is accessible and in Arabic (RTL) with the numbers kept left to right', () => {
    view({ initial: [recorded()] }, 'ar');
    expect(screen.getByRole('list', { name: 'المهمات' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /حذف المهمة/ })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /الكمية/ })).toHaveAttribute('dir', 'ltr');
  });
});
