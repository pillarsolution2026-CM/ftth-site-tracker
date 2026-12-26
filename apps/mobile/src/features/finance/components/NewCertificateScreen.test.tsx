import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@ftth/i18n';
import type { CertificateOptionsResponse } from '@ftth/shared';
import { ApiError } from '../../auth/api/api-client';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import type { FinanceApi } from '../api/finance-api';
import {
  BOX_A,
  BOX_B,
  C1,
  F1,
  I2,
  OPTIONS,
  P1,
  S1,
  certificate,
  fakeFinanceApi,
  has,
  numbersResponse,
} from '../model/test-fixtures';
import { NewCertificateScreen } from './NewCertificateScreen';

async function setup(api: FinanceApi) {
  const onCreated = jest.fn();
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <NewCertificateScreen projectId={P1} api={api} onBack={jest.fn()} onCreated={onCreated} />
    </I18nProvider>,
  );
  return onCreated;
}

describe('NewCertificateScreen (ADR-074 part 2)', () => {
  it('saves the picked cabinet and element as a draft and opens it', async () => {
    const api = fakeFinanceApi({
      options: jest.fn(async () => OPTIONS),
      create: jest.fn(async () => certificate()),
    });
    const onCreated = await setup(api);
    await fireEvent.press(await screen.findByTestId(`picker-site-${S1}`));
    await fireEvent.press(screen.getByTestId('picker-cabinet-1-4-civil'));
    await fireEvent.press(screen.getByTestId(`picker-element-${F1}-both`));
    await fireEvent.press(screen.getByTestId('picker-save'));
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith(P1, {
        siteIds: [S1],
        cabinets: [{ siteId: S1, cabinetName: '1-4', part: 'civil' }],
        mainElements: [{ featureId: F1, part: 'both' }],
        addClientCuts: [],
      }),
    );
    expect(onCreated).toHaveBeenCalledWith(C1);
  });

  it('says what is missing instead of sending an empty scope', async () => {
    const api = fakeFinanceApi({ options: jest.fn(async () => OPTIONS) });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('picker-save'));
    expect(screen.getByTestId('picker-error')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`picker-site-${S1}`));
    await fireEvent.press(screen.getByTestId('picker-save'));
    expect(screen.getByTestId('picker-error')).toBeTruthy();
    expect(api.create).not.toHaveBeenCalled();
  });
});

describe('NewCertificateScreen editing (ADR-074 part 2-B)', () => {
  async function open(api: FinanceApi) {
    const onCreated = jest.fn();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <NewCertificateScreen
          projectId={P1}
          certificateId={C1}
          api={api}
          onBack={jest.fn()}
          onCreated={onCreated}
        />
      </I18nProvider>,
    );
    return onCreated;
  }

  it('saves a draft’s new scope with the version read', async () => {
    const api = fakeFinanceApi({
      options: jest.fn(async () => OPTIONS),
      getCertificate: jest.fn(async () => certificate()),
      updateScope: jest.fn(async () => certificate()),
    });
    const onCreated = await open(api);
    await fireEvent.changeText(await screen.findByTestId('picker-cut-1.2'), '2');
    await fireEvent.press(screen.getByTestId('picker-save'));
    await waitFor(() =>
      expect(api.updateScope).toHaveBeenCalledWith(
        P1,
        C1,
        {
          siteIds: [S1],
          cabinets: [],
          mainElements: [{ featureId: F1, part: 'civil' }],
          addClientCuts: [{ workOrderItemId: I2, quantity: '2' }],
        },
        3,
      ),
    );
    expect(onCreated).toHaveBeenCalledWith(C1);
  });

  it('revises an issued certificate only with a reason', async () => {
    const issued = certificate({ status: 'issued', number: 4, issueDate: '2026-12-01' });
    const api = fakeFinanceApi({
      options: jest.fn(async () => OPTIONS),
      getCertificate: jest.fn(async () => issued),
      revise: jest.fn(async () => issued),
    });
    await open(api);
    await fireEvent.press(await screen.findByTestId('picker-save'));
    expect(api.revise).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('picker-reason'), 'تصحيح كمية');
    await fireEvent.press(screen.getByTestId('picker-save'));
    await waitFor(() =>
      expect(api.revise).toHaveBeenCalledWith(P1, C1, {
        scope: expect.objectContaining({ siteIds: [S1] }),
        issueDate: undefined,
        confirmNoPlanning: false,
        numbers: [],
        reason: 'تصحيح كمية',
        expectedVersion: 3,
      }),
    );
  });
});

const unfinishedInstallation = (): CertificateOptionsResponse => ({
  ...OPTIONS,
  cabinets: [
    {
      siteId: S1,
      cabinetName: '1-4',
      civilOpen: true,
      installationOpen: true,
      civil: { ready: true, holding: [], holdingCount: 0 },
      installation: {
        ready: false,
        holding: [
          { featureId: F1, featureType: 'box', featureCode: '7', step: 'BOX', left: null },
          { featureId: F1, featureType: 'route', featureCode: 'R-7', step: 'END_CAPS', left: '3' },
          { featureId: F1, featureType: 'cabinet', featureCode: '1-4', step: null, left: null },
        ],
        holdingCount: 7,
      },
    },
  ],
});

describe('NewCertificateScreen finished stages (ADR-097)', () => {
  it('locks an unfinished stage with a word, lists what is left and counts the rest', async () => {
    const api = fakeFinanceApi({ options: jest.fn(async () => unfinishedInstallation()) });
    await setup(api);
    await fireEvent.press(await screen.findByTestId(`picker-site-${S1}`));
    const locked = translate('ar', 'certificates.picker.stageNotFinished', {
      stage: translate('ar', 'certificates.parts.installation'),
    });
    // The word is on the button itself, so a screen reader reads it with the disabled state.
    const button = screen.getByTestId('picker-cabinet-1-4-installation');
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent(has(locked));
    expect(screen.getByTestId('picker-cabinet-1-4-both')).toBeDisabled();
    expect(screen.getByTestId('picker-cabinet-1-4-civil')).toBeEnabled();
    const left = screen.getByTestId('picker-cabinet-1-4-left-installation');
    expect(left).toHaveTextContent(has(translate('ar', 'builtDrawing.check.step.BOX')));
    expect(left).toHaveTextContent(has(translate('ar', 'builtDrawing.check.step.END_CAPS')));
    expect(left).toHaveTextContent(has(translate('ar', 'certificates.picker.leftWaiting')));
    expect(left).toHaveTextContent(
      has(translate('ar', 'certificates.picker.leftMore', { count: '\u20664\u2069' })),
    );
    await fireEvent.press(button);
    await fireEvent.press(screen.getByTestId('picker-save'));
    expect(api.create).not.toHaveBeenCalled();
  });

  it('keeps a stored pick that is no longer finished, marked, and takes it out', async () => {
    const options: CertificateOptionsResponse = {
      ...OPTIONS,
      mainElements: [
        {
          ...(OPTIONS.mainElements[0] as (typeof OPTIONS.mainElements)[number]),
          civil: { ready: true, holding: [], holdingCount: 0 },
          installation: { ready: false, holding: [], holdingCount: 2 },
        },
      ],
    };
    const stored = certificate({
      scope: {
        siteIds: [S1],
        cabinets: [],
        mainElements: [{ featureId: F1, part: 'installation' }],
        addClientCuts: [],
      },
    });
    const api = fakeFinanceApi({
      options: jest.fn(async () => options),
      getCertificate: jest.fn(async () => stored),
      updateScope: jest.fn(async () => stored),
    });
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <NewCertificateScreen
          projectId={P1}
          certificateId={C1}
          api={api}
          onBack={jest.fn()}
          onCreated={jest.fn()}
        />
      </I18nProvider>,
    );
    const mark = await screen.findByTestId(`picker-element-${F1}-stale`);
    expect(mark).toHaveTextContent(has(translate('ar', 'certificates.picker.noLongerFinished')));
    await fireEvent.press(screen.getByTestId(`picker-element-${F1}-takeout`));
    expect(screen.queryByTestId(`picker-element-${F1}-stale`)).toBeNull();
    await fireEvent.changeText(screen.getByTestId('picker-cut-1.2'), '1');
    await fireEvent.press(screen.getByTestId('picker-save'));
    await waitFor(() =>
      expect(api.updateScope).toHaveBeenCalledWith(
        P1,
        C1,
        expect.objectContaining({ mainElements: [] }),
        3,
      ),
    );
  });

  it('says why a pick was refused and what is left of it', async () => {
    const refusal = new ApiError('CONFLICT', 409, undefined, {
      reason: 'CABINET_NOT_FINISHED',
      picks: [
        {
          stage: 'civil',
          siteId: S1,
          cabinetName: '1-4',
          featureId: null,
          holding: [
            {
              featureId: F1,
              featureType: 'route',
              featureCode: 'R-7',
              step: 'BUNDLE_DIG',
              left: '4',
            },
          ],
          holdingCount: 1,
        },
      ],
    });
    const api = fakeFinanceApi({
      options: jest.fn(async () => OPTIONS),
      create: jest.fn(async () => Promise.reject(refusal)),
    });
    await setup(api);
    await fireEvent.press(await screen.findByTestId(`picker-site-${S1}`));
    await fireEvent.press(screen.getByTestId('picker-cabinet-1-4-civil'));
    await fireEvent.press(screen.getByTestId('picker-save'));
    const card = await screen.findByTestId('refusal-unfinished');
    expect(card).toHaveTextContent(has(translate('ar', 'builtDrawing.check.step.BUNDLE_DIG')));
    expect(
      screen.getByText(translate('ar', 'certificates.reasons.CABINET_NOT_FINISHED')),
    ).toBeTruthy();
  });

  it('tells a save that someone else changed the draft', async () => {
    const api = fakeFinanceApi({
      options: jest.fn(async () => OPTIONS),
      getCertificate: jest.fn(async () => certificate()),
      updateScope: jest.fn(async () =>
        Promise.reject(new ApiError('CONFLICT', 409, undefined, { reason: 'VERSION_CHANGED' })),
      ),
    });
    const onCreated = jest.fn();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <NewCertificateScreen
          projectId={P1}
          certificateId={C1}
          api={api}
          onBack={jest.fn()}
          onCreated={onCreated}
        />
      </I18nProvider>,
    );
    await fireEvent.press(await screen.findByTestId('picker-save'));
    expect(
      await screen.findByText(translate('ar', 'certificates.reasons.VERSION_CHANGED')),
    ).toBeTruthy();
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe('NewCertificateScreen a pick no drawing has any more (ADR-097)', () => {
  it('says so in words instead of an empty list', async () => {
    const options: CertificateOptionsResponse = {
      ...OPTIONS,
      cabinets: [
        {
          siteId: S1,
          cabinetName: '1-4',
          civilOpen: true,
          installationOpen: false,
          civil: { ready: false, holding: [], holdingCount: 0 },
        },
      ],
    };
    await setup(fakeFinanceApi({ options: jest.fn(async () => options) }));
    await fireEvent.press(await screen.findByTestId(`picker-site-${S1}`));
    expect(screen.getByTestId('picker-cabinet-1-4-left-civil')).toHaveTextContent(
      has(translate('ar', 'certificates.picker.notInDrawing')),
    );
    expect(screen.getByTestId('picker-cabinet-1-4-civil')).toBeDisabled();
  });
});

describe('NewCertificateScreen revision numbers (ADR-097)', () => {
  it('shows the numbers, swaps two boxes and sends the changed ones with the revision', async () => {
    const issued = certificate({ status: 'issued', number: 4, issueDate: '2026-12-01' });
    const api = fakeFinanceApi({
      options: jest.fn(async () => OPTIONS),
      getCertificate: jest.fn(async () => issued),
      numbers: jest.fn(async () => numbersResponse()),
      revise: jest.fn(async () => issued),
    });
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <NewCertificateScreen
          projectId={P1}
          certificateId={C1}
          api={api}
          onBack={jest.fn()}
          onCreated={jest.fn()}
        />
      </I18nProvider>,
    );
    await fireEvent.press(await screen.findByTestId('number-up-1-4/1'));
    expect(screen.getByTestId('numbers-swapped')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('picker-reason'), 'ترقيم');
    await fireEvent.press(screen.getByTestId('picker-save'));
    await waitFor(() =>
      expect(api.revise).toHaveBeenCalledWith(
        P1,
        C1,
        expect.objectContaining({
          numbers: [
            { featureId: BOX_A, number: 2 },
            { featureId: BOX_B, number: 1 },
          ],
        }),
      ),
    );
  });
});
