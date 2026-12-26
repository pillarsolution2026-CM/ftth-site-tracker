import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { MATERIAL_A, MATERIAL_B, NO_DETAILS, VERSION_ONE, materialLine } from '../testing/fixtures';
import { LineMaterials } from './line-materials';

function view(props: Parameters<typeof LineMaterials>[0], locale: 'en' | 'ar' | 'fr' = 'en') {
  return render(
    <LocaleProvider locale={locale}>
      <LineMaterials {...props} />
    </LocaleProvider>,
  );
}

describe('LineMaterials, the read-only materials of a works line (ADR-066)', () => {
  it('shows nothing when the line has none and none is expected', () => {
    const { container } = view({ materials: [], missing: false });
    expect(container).toBeEmptyDOMElement();
  });

  it('warns that the line has no materials when some are offered and none is recorded', () => {
    view({ materials: [], missing: true });
    expect(screen.getByText('This line has no materials recorded')).toBeInTheDocument();
  });

  it('says it in Egyptian Arabic', () => {
    view({ materials: [], missing: true }, 'ar');
    expect(screen.getByText('هذا البند ليس له مهمات مسجّلة')).toBeInTheDocument();
  });

  it('shows name, quantity with unit and no status or review button of its own', () => {
    view({ materials: [materialLine()], missing: false });
    const item = document.querySelector(`[data-material="${MATERIAL_A}"]`) as HTMLElement;
    expect(within(item).getByText('Blown cable 48')).toBeInTheDocument();
    expect(item).toHaveTextContent('100 m');
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.querySelector('[data-material-status]')).toBeNull();
  });

  it('shows the drum with its difference, the bundle number, the tube colour and the address', () => {
    view({
      materials: [
        materialLine({
          kind: 'box',
          details: {
            drumStart: '500',
            drumEnd: '400',
            bundleNo: 3,
            tubeColour: 'Blue',
            address: 'Street 4',
          },
        }),
      ],
      missing: false,
    });
    expect(screen.getByText('Drum: from 500 to 400 (difference 100)')).toBeInTheDocument();
    expect(screen.getByText('Bundle number: 3')).toBeInTheDocument();
    expect(screen.getByText('Tube colour: Blue')).toBeInTheDocument();
    expect(screen.getByText('Address: Street 4')).toBeInTheDocument();
  });

  it('names a picked tube colour in the page language (ADR-095)', () => {
    const box = materialLine({
      kind: 'box',
      details: { ...NO_DETAILS, bundleNo: 3, tubeColour: 'aqua' },
    });
    const { unmount } = view({ materials: [box], missing: false });
    expect(screen.getByText('Tube colour: Aqua')).toBeInTheDocument();
    unmount();
    view({ materials: [box], missing: false }, 'ar');
    expect(document.querySelector('[data-detail="tubeColour"]')).toHaveTextContent('تركواز');
  });

  it('shows no detail rows when the material has none', () => {
    view({ materials: [materialLine({ details: NO_DETAILS })], missing: false });
    expect(document.querySelector('[data-detail]')).toBeNull();
  });

  it('shows the versions history only when there is more than one', () => {
    const first = VERSION_ONE;
    view({
      materials: [
        materialLine({ id: MATERIAL_A }),
        materialLine({
          id: MATERIAL_B,
          name: 'Pipe 20',
          versions: [
            first,
            { ...first, versionNo: 2, quantity: '90', savedByName: 'Supervisor two' },
          ],
        }),
      ],
      missing: false,
    });
    const histories = document.querySelectorAll('[data-material-history]');
    expect(histories).toHaveLength(1);
    expect(within(histories[0] as HTMLElement).getByText('Version 2')).toBeInTheDocument();
    expect(histories[0]).toHaveTextContent('Saved by Supervisor two');
    expect(screen.getByText('Versions (2)')).toBeInTheDocument();
  });

  it('shows the warning and the materials together when some are recorded for a missing line', () => {
    view({ materials: [materialLine()], missing: true });
    expect(screen.getByText('This line has no materials recorded')).toBeInTheDocument();
    expect(screen.getByText('Blown cable 48')).toBeInTheDocument();
  });
});
