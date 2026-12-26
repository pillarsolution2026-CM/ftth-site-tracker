import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@ftth/i18n';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { FinanceApi } from '../api/finance-api';
import {
  BOX_A,
  BOX_B,
  C1,
  P1,
  S1,
  fakeFinanceApi,
  has,
  numbersResponse,
} from '../model/test-fixtures';
import { CertificateNumbers } from './CertificateNumbers';

function setup(
  api: FinanceApi,
  mode: 'draft' | 'revise' | 'frozen' = 'draft',
  extra: { onSaved?: () => void; onDirty?: (dirty: boolean) => void } = {},
) {
  return render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <CertificateNumbers
        projectId={P1}
        certificateId={C1}
        version={3}
        api={api}
        mode={mode}
        siteNames={new Map([[S1, 'Site A']])}
        {...extra}
      />
    </I18nProvider>,
  );
}

const apiWithNumbers = (overrides: Partial<FinanceApi> = {}) =>
  fakeFinanceApi({ numbers: jest.fn(async () => numbersResponse()), ...overrides });

describe('CertificateNumbers (ADR-097)', () => {
  it('shows the cabinet, the design number, the type and the code as written', async () => {
    await setup(apiWithNumbers());
    const group = await screen.findByTestId(`numbers-${S1}::1-4`);
    expect(group).toHaveTextContent(has('Site A'));
    const first = screen.getByTestId('number-row-1-4/1');
    expect(first).toHaveTextContent(has('1-4/5'));
    expect(first).toHaveTextContent(has(translate('ar', 'certificates.numbers.kind.box')));
    expect(screen.getByTestId('number-row-R1')).toHaveTextContent(
      has(translate('ar', 'certificates.numbers.kind.ring')),
    );
    // A box added in the As-Built has no design number.
    expect(screen.getByTestId('number-row-R1')).toHaveTextContent(
      has(translate('ar', 'certificates.numbers.noPlan')),
    );
  });

  it('swaps two boxes when a number another holds is typed, and says so', async () => {
    await setup(apiWithNumbers());
    const input = await screen.findByTestId('number-input-1-4/1');
    await fireEvent.changeText(input, '2');
    await fireEvent(input, 'blur');
    expect(screen.getByTestId('numbers-swapped')).toHaveTextContent(
      has(translate('ar', 'certificates.numbers.swapped', { code: '\u20661-4/1\u2069' })),
    );
    expect(screen.getByTestId(`number-code-${BOX_A}`)).toHaveTextContent('1-4/2');
    expect(screen.getByTestId(`number-code-${BOX_B}`)).toHaveTextContent('1-4/1');
  });

  it('steps a number with the buttons, and goes back to the proposed order', async () => {
    await setup(apiWithNumbers());
    await fireEvent.press(await screen.findByTestId('number-up-1-4/1'));
    expect(screen.getByTestId(`number-code-${BOX_A}`)).toHaveTextContent('1-4/2');
    await fireEvent.press(screen.getByTestId('numbers-reset'));
    expect(screen.getByTestId(`number-code-${BOX_A}`)).toHaveTextContent('1-4/1');
    expect(screen.queryByTestId('numbers-swapped')).toBeNull();
    expect(screen.getByTestId('number-down-1-4/1')).toBeDisabled();
  });

  it('refuses a text that is no number and a number beyond the run, and does not save them', async () => {
    const api = apiWithNumbers();
    await setup(api);
    const input = await screen.findByTestId('number-input-1-4/1');
    await fireEvent.changeText(input, 'abc');
    expect(screen.getByTestId('number-error-1-4/1')).toHaveTextContent(
      translate('ar', 'certificates.numbers.invalidNumber'),
    );
    await fireEvent.changeText(input, '9');
    await fireEvent(input, 'blur');
    expect(screen.getByTestId('number-error-1-4/9')).toHaveTextContent(
      translate('ar', 'certificates.checks.numberProblem.OUT_OF_SEQUENCE'),
    );
    expect(screen.getByTestId('numbers-save')).toBeDisabled();
    expect(api.saveNumbers).not.toHaveBeenCalled();
  });

  it('saves what was typed with the certificate version and tells the screen', async () => {
    const saved = numbersResponse(4);
    const api = apiWithNumbers({ saveNumbers: jest.fn(async () => saved) });
    const onSaved = jest.fn();
    const onDirty = jest.fn();
    await setup(api, 'draft', { onSaved, onDirty });
    expect(screen.getByTestId('numbers-save')).toBeDisabled();
    await fireEvent.press(await screen.findByTestId('number-up-1-4/1'));
    expect(onDirty).toHaveBeenLastCalledWith(true);
    await fireEvent.press(screen.getByTestId('numbers-save'));
    await waitFor(() =>
      expect(api.saveNumbers).toHaveBeenCalledWith(
        P1,
        C1,
        [
          { featureId: BOX_A, number: 2 },
          { featureId: BOX_B, number: 1 },
        ],
        3,
      ),
    );
    expect(await screen.findByTestId('numbers-saved')).toBeTruthy();
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onDirty).toHaveBeenLastCalledWith(false);
  });

  it('reads the numbers again and says so when the certificate changed under the save', async () => {
    const api = apiWithNumbers({
      saveNumbers: jest.fn(async () =>
        Promise.reject(new ApiError('CONFLICT', 409, undefined, { reason: 'VERSION_CHANGED' })),
      ),
    });
    const onSaved = jest.fn();
    await setup(api, 'draft', { onSaved });
    await fireEvent.press(await screen.findByTestId('number-up-1-4/1'));
    await fireEvent.press(screen.getByTestId('numbers-save'));
    expect(
      await screen.findByText(translate('ar', 'certificates.reasons.VERSION_CHANGED')),
    ).toBeTruthy();
    expect(api.numbers).toHaveBeenCalledTimes(2);
    expect(onSaved).toHaveBeenCalledTimes(1);
    // The typed numbers are gone with the read: what the server holds is shown.
    expect(screen.getByTestId(`number-code-${BOX_A}`)).toHaveTextContent('1-4/1');
  });

  it('is read only once issued', async () => {
    await setup(apiWithNumbers(), 'frozen');
    expect(await screen.findByTestId('number-row-1-4/1')).toBeTruthy();
    expect(screen.queryByTestId('number-input-1-4/1')).toBeNull();
    expect(screen.queryByTestId('numbers-save')).toBeNull();
    expect(screen.queryByTestId('numbers-reset')).toBeNull();
    expect(screen.getByText(translate('ar', 'certificates.numbers.frozen'))).toBeTruthy();
  });

  it('in a revision, hands the changed numbers up and has no save of its own', async () => {
    const onEdits = jest.fn();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <CertificateNumbers
          projectId={P1}
          certificateId={C1}
          version={3}
          api={apiWithNumbers()}
          mode="revise"
          siteNames={new Map()}
          onEdits={onEdits}
        />
      </I18nProvider>,
    );
    await fireEvent.press(await screen.findByTestId('number-up-1-4/1'));
    expect(onEdits).toHaveBeenLastCalledWith([
      { featureId: BOX_A, number: 2 },
      { featureId: BOX_B, number: 1 },
    ]);
    expect(screen.queryByTestId('numbers-save')).toBeNull();
  });
});
