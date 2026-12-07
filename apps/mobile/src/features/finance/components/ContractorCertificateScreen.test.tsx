import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { FinanceApi } from '../api/finance-api';
import { CC1, P1, contractorCertificate, fakeFinanceApi } from '../model/test-fixtures';
import { ContractorCertificateScreen } from './ContractorCertificateScreen';
import { pickDate } from '../../../shared/ui/date-field-testing';

async function setup(api: FinanceApi, share = jest.fn(async () => undefined)) {
  const onDeleted = jest.fn();
  const onEditScope = jest.fn();
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <ContractorCertificateScreen
        projectId={P1}
        certificateId={CC1}
        api={api}
        onBack={jest.fn()}
        onDeleted={onDeleted}
        onEditScope={onEditScope}
        share={share}
      />
    </I18nProvider>,
  );
  return { onDeleted, onEditScope, share };
}

describe('ContractorCertificateScreen (ADR-074 part 2-B)', () => {
  it('issues a draft with the version read', async () => {
    const api = fakeFinanceApi({
      getContractorCertificate: jest.fn(async () => contractorCertificate()),
      issueContractorCertificate: jest.fn(async () =>
        contractorCertificate({ status: 'issued', number: 1, issueDate: '2026-12-03' }),
      ),
    });
    await setup(api);
    expect((await screen.findAllByText('80.000')).length).toBe(2);
    await pickDate('contractor-issue-date', '2026-12-03');
    await fireEvent.press(screen.getByTestId('contractor-issue'));
    await waitFor(() =>
      expect(api.issueContractorCertificate).toHaveBeenCalledWith(P1, CC1, {
        issueDate: '2026-12-03',
        expectedVersion: 2,
      }),
    );
    expect(await screen.findByTestId('contractor-files')).toBeTruthy();
  });

  it('shows the contractor reason of a refused write', async () => {
    const api = fakeFinanceApi({
      getContractorCertificate: jest.fn(async () => contractorCertificate()),
      issueContractorCertificate: jest.fn(async () =>
        Promise.reject(new ApiError('CONFLICT', 409, undefined, { reason: 'NOTHING_TO_INVOICE' })),
      ),
    });
    await setup(api);
    await fireEvent.press(await screen.findByTestId('contractor-issue'));
    expect(await screen.findByTestId('finance-problem')).toBeTruthy();
  });

  it('deletes a draft after the confirmation', async () => {
    const api = fakeFinanceApi({
      getContractorCertificate: jest.fn(async () => contractorCertificate()),
      deleteContractorDraft: jest.fn(async () => undefined),
    });
    const { onDeleted } = await setup(api);
    await fireEvent.press(await screen.findByTestId('contractor-delete'));
    await fireEvent.press(screen.getByTestId('contractor-delete-yes'));
    await waitFor(() => expect(api.deleteContractorDraft).toHaveBeenCalledWith(P1, CC1, 2));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  });

  it('shares the PDF of an issued one and offers the revision', async () => {
    const issued = contractorCertificate({ status: 'issued', number: 5, issueDate: '2026-12-01' });
    const bytes = new Uint8Array([9]);
    const api = fakeFinanceApi({
      getContractorCertificate: jest.fn(async () => issued),
      contractorFile: jest.fn(async () => ({ bytes, contentType: 'application/pdf' })),
    });
    const { share, onEditScope } = await setup(api);
    await fireEvent.press(await screen.findByTestId('contractor-file-pdf'));
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith(
        'contractor-certificate-5-v2.pdf',
        bytes,
        'application/pdf',
      ),
    );
    await fireEvent.press(screen.getByTestId('contractor-revise'));
    expect(onEditScope).toHaveBeenCalled();
  });
});
