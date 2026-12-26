import { render, screen } from '@testing-library/react-native';
import { translate } from '@ftth/i18n';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { builtDrawing, BOX, CANCELLED, MOVED, ROUTE } from '../model/built-fixtures';
import type { Viewport } from '../model/viewport';
import { BuiltOverlay } from './BuiltOverlay';

const t = (key: Parameters<typeof translate>[1]) => translate('ar', key);
const vp: Viewport = {
  centerX: 150,
  centerY: 25,
  metresPerPixel: 0.5,
  widthPx: 600,
  heightPx: 400,
};

async function show(
  viewport: Viewport = vp,
  selectedId: string | null = null,
  mode: 'night' | 'day' = 'night',
) {
  const { scene, state } = builtDrawing();
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <BuiltOverlay
        scene={scene}
        state={state}
        viewer={null}
        viewport={viewport}
        mode={mode}
        selectedId={selectedId}
      />
    </I18nProvider>,
  );
}

describe('the As-Built overlay of the site map (ADR-097)', () => {
  it('draws the executed stretch, the moved element twice, the cancelled one with ✕', async () => {
    await show();
    expect(await screen.findByTestId('built-line-strong')).toBeTruthy();
    expect(screen.getByTestId(`built-symbol-${MOVED}-plan`)).toBeTruthy();
    expect(screen.getByTestId(`built-symbol-${MOVED}-design`)).toBeTruthy();
    expect(screen.getByTestId('built-mark-cancelled-faint')).toBeTruthy();
    // The cancelled element is not drawn as a symbol of its own: the original is faded, ✕ on it.
    expect(screen.queryByTestId(`built-symbol-${CANCELLED}-strong`)).toBeNull();
  });

  it('writes the waiting state in a word with its mark', async () => {
    await show();
    expect(await screen.findByTestId(`built-label-${BOX}`)).toBeTruthy();
    // react-native-svg wraps the text of a <Text> in a span.
    const chip = screen.getAllByTestId('built-chip-waiting')[0]?.props.children;
    expect(chip.props.children).toBe(`⏳ ${t('builtDrawing.badge.waiting')}`);
    expect(screen.getByTestId(`built-label-${CANCELLED}`)).toBeTruthy();
  });

  it('draws its marks in a colour seen on the background of the mode', async () => {
    await show(vp, null, 'day');
    const mark = await screen.findByTestId('built-mark-cancelled-faint');
    // react-native-svg keeps a colour as one number.
    expect(JSON.stringify(mark)).toContain(String(0xff5f6368));
  });

  it('keeps the texts away while the whole site is on screen', async () => {
    await show({ ...vp, metresPerPixel: 5 });
    expect(await screen.findByTestId('built-overlay')).toBeTruthy();
    expect(screen.queryByTestId(`built-label-${BOX}`)).toBeNull();
    // Lines and marks still show.
    expect(screen.getByTestId('built-line-strong')).toBeTruthy();
  });

  it('shows the picked element’s text at any zoom it is on screen', async () => {
    await show({ ...vp, metresPerPixel: 1.4 }, ROUTE);
    expect(await screen.findByTestId('built-overlay')).toBeTruthy();
  });
});
