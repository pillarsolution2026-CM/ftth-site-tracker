import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { translate } from '@ftth/i18n';
import { unitText } from '../../../shared/model/unit-text';
import type { Certificate } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { FinanceApi } from '../api/finance-api';
import {
  BOX_A,
  C1,
  F1,
  I1,
  I2,
  P1,
  S1,
  certificate,
  fakeFinanceApi,
  has,
  numbersResponse,
} from '../model/test-fixtures';
import { ShareUnavailableError, type shareFile } from '../../../shared/device/share-file';
import type { pickFile } from '../../../shared/device/pick-file';
import { CertificateScreen } from './CertificateScreen';
import { pickDate } from '../../../shared/ui/date-field-testing';

async function setup(
  api: FinanceApi,
  share: typeof shareFile = jest.fn(async () => undefined),
  pick?: typeof pickFile,
) {
  const onDeleted = jest.fn();
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <CertificateScreen
        projectId={P1}
        certificateId={C1}
        api={api}
        onBack={jest.fn()}
        onDeleted={onDeleted}
        onEditScope={jest.fn()}
        share={share}
        pick={pick}
      />
    </I18nProvider>,
  );
  return onDeleted;
}

const withPlanningMissing = (): Certificate =>
  certificate({
    checks: {
      planningMissing: [{ drawingId: I1, siteId: S1, kind: 'general' }],
      outsideZone: [],
      unfinished: [],
      numbers: [],
    },
  });

// The first test renders the whole certificate, asks, cancels and issues: slow on a busy machine.
jest.setTimeout(30_000);

describe('CertificateScreen (ADR-074 part 2)', () => {
  it('shows the totals and lines, and issues the draft with the version read', async () => {
    const issued = certificate({ status: 'issued', number: 4, issueDate: '2026-12-03' });
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () => certificate()),
      issue: jest.fn(async () => issued),
    });
    await setup(api);
    expect(await screen.findByText('188.100')).toBeTruthy();
    const line = within(screen.getByTestId('certificate-line-1.1'));
    // The unit on its own line, never right after the quantity (owner trial 2026-12-07).
    expect(line.getByText(`${translate('ar', 'items.unit')}: ${unitText('m')}`)).toBeTruthy();
    await pickDate('certificate-issue-date', '2026-12-03');
    await fireEvent.press(screen.getByTestId('certificate-issue'));
    // «إصدار» freezes it: it asks first, and «إلغاء» sends nothing (user test item 13).
    expect(screen.getByTestId('certificate-issue-ask')).toBeTruthy();
    expect(
      screen.getByText(
        'إصدار المستخلص بتاريخ \u20662026-12-03\u2069؟ بعد الإصدار يأخذ رقمه ويُثبَّت ولا يمكن حذفه، وأي تعديل بعده يكون نسخة جديدة بسبب.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId('certificate-issue-cancel'));
    expect(api.issue).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('certificate-issue'));
    await fireEvent.press(screen.getByTestId('certificate-issue-yes'));
    await waitFor(() =>
      expect(api.issue).toHaveBeenCalledWith(P1, C1, {
        issueDate: '2026-12-03',
        confirmNoPlanning: false,
        expectedVersion: 3,
      }),
    );
    expect(await screen.findByTestId('certificate-approval-open')).toBeTruthy();
    expect(screen.getByTestId('certificate-issued')).toHaveTextContent('تم إصدار المستخلص رقم 4');
    // The number kept left to right, no «#» (item 17).
    expect(screen.getByTestId('certificate-title')).toHaveTextContent('مستخلص \u20664\u2069');
  });

  it('shows the history in Cairo time, not UTC (item 14)', async () => {
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () =>
        certificate({
          history: [{ version: 1, reason: null, byName: 'Admin', at: '2026-12-23T15:22:41.000Z' }],
        }),
      ),
    });
    await setup(api);
    expect(await screen.findByText('2026-12-23 17:22')).toBeTruthy();
  });

  it('asks to confirm a drawing with no planning before issuing', async () => {
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () => withPlanningMissing()),
      issue: jest.fn(async () => certificate({ status: 'issued', number: 1 })),
    });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('certificate-issue'));
    expect(api.issue).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('certificate-confirm-no-planning'));
    await fireEvent.press(screen.getByTestId('certificate-issue'));
    await fireEvent.press(screen.getByTestId('certificate-issue-yes'));
    await waitFor(() =>
      expect(api.issue).toHaveBeenCalledWith(
        P1,
        C1,
        expect.objectContaining({ confirmNoPlanning: true }),
      ),
    );
  });

  it('reads the certificate again when someone else changed it', async () => {
    const getCertificate = jest.fn(async () => certificate());
    const api = fakeFinanceApi({
      getCertificate,
      issue: jest.fn(async () =>
        Promise.reject(new ApiError('CONFLICT', 409, undefined, { reason: 'VERSION_CHANGED' })),
      ),
    });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('certificate-issue'));
    await fireEvent.press(screen.getByTestId('certificate-issue-yes'));
    expect(await screen.findByTestId('finance-problem')).toBeTruthy();
    await waitFor(() => expect(getCertificate).toHaveBeenCalledTimes(2));
  });

  it('deletes the draft only after the confirmation', async () => {
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () => certificate()),
      deleteDraft: jest.fn(async () => undefined),
    });
    const onDeleted = await setup(api);
    await fireEvent.press(await screen.findByTestId('certificate-delete'));
    expect(api.deleteDraft).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('certificate-delete-yes'));
    await waitFor(() => expect(api.deleteDraft).toHaveBeenCalledWith(P1, C1, 3));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  });

  it('records the client approval, refusing more than the line', async () => {
    const issued = certificate({ status: 'issued', number: 4, issueDate: '2026-12-01' });
    const approved = certificate({ ...issued, status: 'client_approved' });
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () => issued),
      recordClientApproval: jest.fn(async () => approved),
    });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('certificate-approval-open'));
    await pickDate('certificate-approval-date', '2026-12-03');
    await fireEvent.changeText(screen.getByTestId('certificate-approval-line-1.2'), '5');
    await fireEvent.press(screen.getByTestId('certificate-approval-submit'));
    expect(api.recordClientApproval).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('certificate-approval-line-1.2'), '3');
    await fireEvent.press(screen.getByTestId('certificate-approval-submit'));
    await waitFor(() =>
      expect(api.recordClientApproval).toHaveBeenCalledWith(P1, C1, {
        approvedOn: '2026-12-03',
        lines: [
          { workOrderItemId: I1, clientQuantity: '10' },
          { workOrderItemId: I2, clientQuantity: '3' },
        ],
        note: null,
        expectedVersion: 3,
      }),
    );
  });

  it('shares the Excel invoice of the version shown', async () => {
    const issued = certificate({ status: 'issued', number: 4, issueDate: '2026-12-01' });
    const bytes = new Uint8Array([1, 2, 3]);
    const share = jest.fn(async () => undefined);
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () => issued),
      certificateFile: jest.fn(async () => ({ bytes, contentType: 'x' })),
    });
    await setup(api, share);
    await fireEvent.press(await screen.findByTestId('file-invoice'));
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith(
        'invoice-4-v3.xlsx',
        bytes,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ),
    );
    expect(api.certificateFile).toHaveBeenCalledWith(P1, C1, 3, { kind: 'invoice' });
  });

  it('asks for a newer app when the share module is missing', async () => {
    const issued = certificate({ status: 'issued', number: 4 });
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () => issued),
      certificateFile: jest.fn(async () => ({ bytes: new Uint8Array(), contentType: 'x' })),
    });
    await setup(
      api,
      jest.fn(async () => Promise.reject(new ShareUnavailableError())),
    );
    await fireEvent.press(await screen.findByTestId('file-sheet-civil'));
    expect(await screen.findByTestId('files-error')).toBeTruthy();
  });

  it('makes a PDF only after the confirmation', async () => {
    const issued = certificate({ status: 'issued', number: 4 });
    const ready = {
      type: 'warranty' as const,
      templateReady: true,
      templateMissing: [],
      edited: null,
      pdf: null,
    };
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () => issued),
      documents: jest.fn(async () => ({ version: 3, documents: [ready] })),
      makePdf: jest.fn(async () => ({
        ...ready,
        pdf: {
          createdAt: '2026-12-03T10:00:00+02:00',
          createdByName: 'Mo',
          fromEdited: false,
          sha256: 'a'.repeat(64),
        },
      })),
    });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('file-make-pdf-warranty'));
    expect(api.makePdf).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('file-make-pdf-yes-warranty'));
    await waitFor(() => expect(api.makePdf).toHaveBeenCalledWith(P1, C1, 'warranty', 3));
    expect(await screen.findByTestId('file-pdf-warranty')).toBeTruthy();
  });

  it('uploads an edited Word picked from the phone, and refuses another type (5-D1)', async () => {
    const issued = certificate({ status: 'issued', number: 4 });
    const status = {
      type: 'warranty' as const,
      templateReady: true,
      templateMissing: [],
      edited: null,
      pdf: null,
    };
    const word = { name: 'w.docx', size: 2048, mimeType: 'x', uri: 'file:///w.docx' };
    const pick = jest
      .fn()
      .mockResolvedValueOnce({ wrongType: 'w.pdf' })
      .mockResolvedValueOnce({ file: { ...word, size: 6 * 1024 * 1024 } })
      .mockResolvedValueOnce({ file: word });
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () => issued),
      documents: jest.fn(async () => ({ version: 3, documents: [status] })),
      uploadEdited: jest.fn(async () => ({
        ...status,
        edited: {
          fileName: 'w.docx',
          uploadedAt: '2026-12-05T10:00:00+02:00',
          uploadedByName: 'Mo',
        },
      })),
    });
    await setup(api, undefined, pick as unknown as typeof pickFile);
    await fireEvent.press(await screen.findByTestId('file-upload-word-warranty'));
    expect(await screen.findByTestId('files-upload-error')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('file-upload-word-warranty'));
    await waitFor(() => expect(pick).toHaveBeenCalledTimes(2));
    expect(api.uploadEdited).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('file-upload-word-warranty'));
    await waitFor(() => expect(api.uploadEdited).toHaveBeenCalledWith(P1, C1, 'warranty', 3, word));
    expect(await screen.findByText(/w\.docx — Mo/)).toBeTruthy();
    expect(screen.queryByTestId('files-upload-error')).toBeNull();
  });
});

const unfinishedPick = {
  stage: 'installation' as const,
  siteId: S1,
  cabinetName: '1-4',
  featureId: null,
  holding: [
    { featureId: F1, featureType: 'box', featureCode: '7', step: 'BOX' as const, left: null },
  ],
  holdingCount: 3,
};

describe('CertificateScreen finished picks and numbers (ADR-097)', () => {
  it('shows an unfinished pick and wrong numbers as problems that stop the issue', async () => {
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () =>
        certificate({
          checks: {
            planningMissing: [],
            outsideZone: [],
            unfinished: [unfinishedPick],
            numbers: [{ featureId: BOX_A, problem: 'DUPLICATE' }],
          },
        }),
      ),
    });
    await setup(api);
    const unfinished = await screen.findByTestId('certificate-checks-unfinished');
    expect(unfinished).toHaveTextContent(has(translate('ar', 'certificates.checks.unfinished')));
    expect(unfinished).toHaveTextContent(has(translate('ar', 'builtDrawing.check.step.BOX')));
    expect(unfinished).toHaveTextContent(
      has(translate('ar', 'certificates.picker.leftMore', { count: '\u20662\u2069' })),
    );
    expect(screen.getByTestId('certificate-checks-numbers')).toHaveTextContent(
      has(translate('ar', 'certificates.checks.numberProblem.DUPLICATE')),
    );
    expect(screen.getByTestId('certificate-issue')).toBeDisabled();
  });

  it('says the three refusals in words, with what is left or wrong', async () => {
    const refuse = (details: object) =>
      jest.fn(async () => Promise.reject(new ApiError('CONFLICT', 409, undefined, details)));
    for (const [reason, extra, tid] of [
      ['CABINET_NOT_FINISHED', { picks: [unfinishedPick] }, 'refusal-unfinished'],
      [
        'ELEMENT_NOT_FINISHED',
        { picks: [{ ...unfinishedPick, cabinetName: null, featureId: F1 }] },
        'refusal-unfinished',
      ],
      [
        'NUMBERS_INVALID',
        { problems: [{ featureId: BOX_A, problem: 'OUT_OF_SEQUENCE' }] },
        'refusal-number-OUT_OF_SEQUENCE',
      ],
    ] as const) {
      const api = fakeFinanceApi({
        getCertificate: jest.fn(async () => certificate()),
        issue: refuse({ reason, ...extra }),
      });
      await setup(api);
      await pickDate('certificate-issue-date', '2026-12-03');
      await fireEvent.press(await screen.findByTestId('certificate-issue'));
      await fireEvent.press(screen.getByTestId('certificate-issue-yes'));
      expect(
        await screen.findByText(translate('ar', `certificates.reasons.${reason}`)),
      ).toBeTruthy();
      expect(screen.getByTestId(tid)).toBeTruthy();
      await screen.unmount();
    }
  });

  it('holds the issue back while typed numbers are not saved, and reads the certificate after a save', async () => {
    const getCertificate = jest.fn(async () => certificate());
    const api = fakeFinanceApi({
      getCertificate,
      numbers: jest.fn(async () => numbersResponse()),
      saveNumbers: jest.fn(async () => numbersResponse(4)),
    });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('number-up-1-4/1'));
    expect(screen.getByTestId('certificate-issue')).toBeDisabled();
    expect(screen.getByTestId('certificate-save-numbers-first')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('numbers-save'));
    await waitFor(() => expect(getCertificate).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId('certificate-issue')).toBeEnabled());
    expect(screen.queryByTestId('certificate-save-numbers-first')).toBeNull();
  });

  it("shows an issued certificate's numbers frozen and its drawings", async () => {
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () => certificate({ status: 'issued', number: 4 })),
      numbers: jest.fn(async () => numbersResponse()),
    });
    await setup(api);
    expect(await screen.findByTestId('number-row-1-4/1')).toBeTruthy();
    expect(screen.queryByTestId('number-input-1-4/1')).toBeNull();
    expect(await screen.findByTestId('drawings-none')).toBeTruthy();
  });
});
