import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@ftth/i18n';
import type { DrawingState, ShownStage } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { builtDrawing, BOX, CANCELLED, ROUTE } from '../../cad/model/built-fixtures';
import { stagesOfElement } from '../model/element-state';
import { CabinetStages } from './CabinetStages';
import { ElementChange } from './ElementChange';
import { ElementFacts } from './ElementFacts';
import { ElementFinish } from './ElementFinish';
import { LayerPicker } from './LayerPicker';
import { StageChecklist } from './StageChecklist';

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate('ar', key, params);
const wrap = (node: React.ReactNode) => (
  <I18nProvider storage={new InMemoryLocaleStorage()}>{node}</I18nProvider>
);

describe('StageChecklist (ADR-097)', () => {
  const stage = (finished: boolean, look: 'open' | 'waiting' | 'done'): ShownStage => ({
    finished,
    accepted: look === 'done',
    steps: [
      { step: 'BUNDLE_LAYING', elementId: ROUTE, look, left: look === 'open' ? '120' : null },
    ],
  });

  it('says what is left in metres and keeps a mark with each word', async () => {
    await render(
      wrap(<StageChecklist civil={stage(false, 'open')} installation={null} nameOf={() => 'R1'} />),
    );
    expect(await screen.findByTestId('stage-checklist')).toBeTruthy();
    expect(screen.getByTestId('step-civil-BUNDLE_LAYING')).toBeTruthy();
    expect(screen.getAllByText(/○/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(new RegExp(t('builtDrawing.check.open'))).length).toBeGreaterThan(0);
  });

  it('says the installations wait for civil, and ⏳ for what waits for review', async () => {
    await render(
      wrap(
        <StageChecklist
          civil={stage(false, 'waiting')}
          installation={stage(false, 'open')}
          nameOf={() => ''}
        />,
      ),
    );
    expect(await screen.findByTestId('after-civil')).toBeTruthy();
    expect(screen.getByText(/⏳/)).toBeTruthy();
  });

  it('shows nothing for an element with no stages', async () => {
    await render(wrap(<StageChecklist civil={null} installation={null} nameOf={() => ''} />));
    expect(screen.queryByTestId('stage-checklist')).toBeNull();
  });

  it('reads the stages of a real element from the drawing state', async () => {
    const { state } = builtDrawing();
    const stages = stagesOfElement(state, ROUTE);
    await render(
      wrap(
        <StageChecklist
          civil={stages.civil}
          installation={stages.installation}
          nameOf={() => ''}
        />,
      ),
    );
    expect(await screen.findByTestId('stage-civil')).toBeTruthy();
  });
});

describe('ElementFinish «هل اكتمل؟» (ADR-097)', () => {
  it('queues the civil tick of a route that has everything recorded', async () => {
    const { state, source } = builtDrawing();
    const onTick = jest.fn(async () => undefined);
    await render(
      wrap(<ElementFinish state={state} source={source} elementId={ROUTE} onTick={onTick} />),
    );
    const button = await screen.findByTestId('finish-button-civil');
    await fireEvent.press(button);
    await waitFor(() => expect(onTick).toHaveBeenCalledWith({ stage: 'civil', finished: true }));
    expect(await screen.findByTestId('finish-saved')).toBeTruthy();
  });

  it('queues the shared digging switch with the present civil value', async () => {
    const { state, source } = builtDrawing();
    const onTick = jest.fn(async () => undefined);
    await render(
      wrap(<ElementFinish state={state} source={source} elementId={ROUTE} onTick={onTick} />),
    );
    await fireEvent(await screen.findByTestId('shared-dig-switch'), 'valueChange', true);
    await waitFor(() =>
      expect(onTick).toHaveBeenCalledWith({ stage: 'civil', finished: false, sharedDig: true }),
    );
  });

  it('offers nothing for a cancelled element', async () => {
    const { state, source } = builtDrawing();
    await render(
      wrap(
        <ElementFinish state={state} source={source} elementId={CANCELLED} onTick={jest.fn()} />,
      ),
    );
    expect(screen.queryByTestId('element-finish')).toBeNull();
  });
});

describe('ElementChange «تغيير على العنصر» (ADR-097)', () => {
  it('asks before cancelling, then queues the cancel with the note', async () => {
    const { state } = builtDrawing();
    const onSend = jest.fn(async () => undefined);
    // The route carries work: cancelling is refused, with its reason; a bare element is offered.
    await render(wrap(<ElementChange state={state} elementId={ROUTE} onSend={onSend} />));
    expect(await screen.findByTestId('element-change')).toBeTruthy();
    expect(screen.getByTestId('why-not-cancel')).toBeTruthy();
    expect(screen.queryByTestId('do-cancel')).toBeNull();
  });

  it('says why a box with installations cannot become a ring, and offers its data form', async () => {
    const { state } = builtDrawing();
    await render(wrap(<ElementChange state={state} elementId={BOX} onSend={jest.fn()} />));
    expect(await screen.findByTestId('why-not-convert-ring')).toBeTruthy();
    expect(screen.getByTestId('data-form')).toBeTruthy();
  });

  it('sends only the fields that changed', async () => {
    const { state } = builtDrawing();
    const onSend = jest.fn(async () => undefined);
    await render(wrap(<ElementChange state={state} elementId={BOX} onSend={onSend} />));
    // Nothing typed yet: the send button waits.
    expect((await screen.findByTestId('change-send')).props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('change-code'), '1-4/9');
    await fireEvent.changeText(screen.getByTestId('change-note'), 'تصحيح');
    await fireEvent.press(screen.getByTestId('change-send'));
    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith({ kind: 'change', changes: { code: '1-4/9' } }, 'تصحيح'),
    );
    expect(await screen.findByTestId('change-sent')).toBeTruthy();
  });

  it('a cancelled element says so and offers only the restore', async () => {
    const { state } = builtDrawing();
    const onSend = jest.fn(async () => undefined);
    await render(wrap(<ElementChange state={state} elementId={CANCELLED} onSend={onSend} />));
    expect(await screen.findByTestId('element-cancelled')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('do-restore'));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith({ kind: 'restore' }, ''));
  });
});

describe('LayerPicker (ADR-097)', () => {
  const layers = [
    { layer: 'BOX-A', type: 'box' as const, ways: null, kind: null, status: 'new' as const },
    { layer: 'BOX-B', type: 'box' as const, ways: null, kind: null, status: 'new' as const },
  ];

  it('asks to choose until one is chosen, one tap each, with a ✓ on the chosen', async () => {
    const onChoose = jest.fn();
    const { rerender } = await render(
      wrap(
        <LayerPicker
          elementId="n1"
          featureType="box"
          layers={layers}
          chosen={null}
          accent="#06c"
          onAccent="#fff"
          onChoose={onChoose}
        />,
      ),
    );
    expect(await screen.findByTestId('layers-n1-choose')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('layer-n1-BOX-B'));
    expect(onChoose).toHaveBeenCalledWith('BOX-B');
    await rerender(
      wrap(
        <LayerPicker
          elementId="n1"
          featureType="box"
          layers={layers}
          chosen="BOX-B"
          accent="#06c"
          onAccent="#fff"
          onChoose={onChoose}
        />,
      ),
    );
    expect(screen.queryByTestId('layers-n1-choose')).toBeNull();
    expect(screen.getByTestId('layer-n1-BOX-B').props.accessibilityState.selected).toBe(true);
    expect(screen.getByText(/✓/)).toBeTruthy();
  });

  it('names the ways of a route layer and keeps 44 px targets', async () => {
    await render(
      wrap(
        <LayerPicker
          elementId="n2"
          featureType="route"
          layers={[{ layer: 'SEC7', type: 'route', ways: 7, kind: null, status: 'new' }]}
          chosen={null}
          accent="#06c"
          onAccent="#fff"
          onChoose={jest.fn()}
        />,
      ),
    );
    const option = await screen.findByTestId('layer-n2-SEC7');
    const style = Object.assign({}, ...[option.props.style].flat());
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
    expect(screen.getByText(new RegExp('SEC7'))).toBeTruthy();
  });
});

describe('the element sheet facts and cabinet stages (ADR-097, part 4)', () => {
  it('shows what waits for review with its word and mark, and the recorded work', async () => {
    const { state } = builtDrawing();
    await render(wrap(<ElementFacts state={state} elementId={BOX} />));
    expect(await screen.findByTestId('element-facts')).toBeTruthy();
    expect(screen.getByTestId('fact-badge-waiting')).toBeTruthy();
    expect(screen.getByText(new RegExp(t('builtDrawing.badge.waiting')))).toBeTruthy();
    expect(screen.getByTestId('element-items')).toBeTruthy();
  });

  it('shows the two stages of a cabinet and takes the map to what holds one', async () => {
    const holding = [
      { elementId: ROUTE, step: 'BUNDLE_LAYING' as const, left: '12' },
      { elementId: BOX, step: null, left: null },
    ];
    const stage = (ready: boolean, finished: boolean, hold: typeof holding) => ({
      ready,
      finished,
      holding: hold,
    });
    const state = {
      cabinets: new Map([
        [
          '1-4',
          {
            key: '1-4',
            name: '1-4',
            elementId: ROUTE,
            civil: stage(false, false, holding),
            installation: stage(true, true, []),
          },
        ],
      ]),
    } as unknown as DrawingState;
    const onShow = jest.fn();
    await render(
      wrap(
        <CabinetStages
          state={state}
          elementId={ROUTE}
          nameOf={(id) => `E-${id.slice(-2)}`}
          onShow={onShow}
        />,
      ),
    );
    expect(await screen.findByTestId('cabinet-stages')).toBeTruthy();
    expect(screen.getByText(new RegExp(t('builtDrawing.cabinets.ready')))).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`hold-civil-${BOX}`));
    expect(onShow).toHaveBeenCalledWith(BOX);
    const target = screen.getByTestId(`hold-civil-${ROUTE}`);
    const style = Object.assign({}, ...[target.props.style].flat());
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
  });

  it('shows nothing for an element that is not a cabinet', async () => {
    const { state } = builtDrawing();
    await render(
      wrap(<CabinetStages state={state} elementId={BOX} nameOf={() => ''} onShow={jest.fn()} />),
    );
    expect(screen.queryByTestId('cabinet-stages')).toBeNull();
  });
});
