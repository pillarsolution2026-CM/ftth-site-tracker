import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { Certificate } from '@ftth/shared';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { FinanceApi } from '../api/finance-api';
import { C1, I1, I2, P1, S1, certificate, fakeFinanceApi } from '../model/test-fixtures';
import { CertificateScreen } from './CertificateScreen';

async function setup(api: FinanceApi) {
  const onDeleted = jest.fn();
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <CertificateScreen
        projectId={P1}
        certificateId={C1}
        api={api}
        onBack={jest.fn()}
        onDeleted={onDeleted}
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
    },
  });

describe('CertificateScreen (ADR-074 part 2)', () => {
  it('shows the totals and lines, and issues the draft with the version read', async () => {
    const issued = certificate({ status: 'issued', number: 4, issueDate: '2026-12-03' });
    const api = fakeFinanceApi({
      getCertificate: jest.fn(async () => certificate()),
      issue: jest.fn(async () => issued),
    });
    await setup(api);
    expect(await screen.findByText('188.100')).toBeTruthy();
    expect(screen.getByTestId('certificate-line-1.1')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('certificate-issue-date'), '2026-12-03');
    await fireEvent.press(screen.getByTestId('certificate-issue'));
    await waitFor(() =>
      expect(api.issue).toHaveBeenCalledWith(P1, C1, {
        issueDate: '2026-12-03',
        confirmNoPlanning: false,
        expectedVersion: 3,
      }),
    );
    expect(await screen.findByTestId('certificate-approval-open')).toBeTruthy();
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
    await fireEvent.changeText(screen.getByTestId('certificate-approval-date'), '2026-12-03');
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
});
