import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { I18nProvider } from '../../../shared/i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../../../shared/storage/locale-storage';
import { ApiError } from '../../auth/api/api-client';
import type { FinanceApi } from '../api/finance-api';
import { CC1, P1, S1, contractorCertificate, fakeFinanceApi } from '../model/test-fixtures';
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
    await fireEvent.press(screen.getByTestId('contractor-issue-yes'));
    await waitFor(() =>
      expect(api.issueContractorCertificate).toHaveBeenCalledWith(P1, CC1, {
        issueDate: '2026-12-03',
        expectedVersion: 2,
      }),
    );
    expect(await screen.findByTestId('contractor-files')).toBeTruthy();
  });

  it('asks before it issues, sends nothing on «إلغاء», and says «تم» with the number (item 13)', async () => {
    const api = fakeFinanceApi({
      getContractorCertificate: jest.fn(async () => contractorCertificate()),
      issueContractorCertificate: jest.fn(async () =>
        contractorCertificate({ status: 'issued', number: 3, issueDate: '2026-12-03' }),
      ),
    });
    await setup(api);
    await screen.findByTestId('contractor-issue');
    await pickDate('contractor-issue-date', '2026-12-03');
    await fireEvent.press(screen.getByTestId('contractor-issue'));
    expect(
      screen.getByText(
        'إصدار المستخلص بتاريخ \u20662026-12-03\u2069؟ بعد الإصدار يأخذ رقمه ويُثبَّت ولا يمكن حذفه، وأي تعديل بعده يكون نسخة جديدة بسبب.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId('contractor-issue-cancel'));
    expect(screen.queryByTestId('contractor-issue-ask')).toBeNull();
    expect(api.issueContractorCertificate).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('contractor-issue'));
    await fireEvent.press(screen.getByTestId('contractor-issue-yes'));
    expect(await screen.findByTestId('contractor-issued')).toHaveTextContent(
      'تم إصدار المستخلص رقم 3',
    );
    expect(screen.getByTestId('contractor-title')).toHaveTextContent('مستخلص مقاول \u20663\u2069');
  });

  it('heads a draft with the contractor, «مسودة» once (items 17, 18)', async () => {
    const api = fakeFinanceApi({
      getContractorCertificate: jest.fn(async () => contractorCertificate()),
    });
    await setup(api);
    expect(await screen.findByTestId('contractor-title')).toHaveTextContent('مستخلص مقاول');
    expect(screen.getByTestId('contractor-name')).toHaveTextContent('شركة النور');
    expect(screen.getAllByText('مسودة')).toHaveLength(1);
  });

  it('names the scope of a row, and shows the history in Cairo time (items 14, 15)', async () => {
    const line = contractorCertificate().lines[0];
    if (!line) throw new Error('fixture');
    const api = fakeFinanceApi({
      getContractorCertificate: jest.fn(async () =>
        contractorCertificate({
          lines: [
            { ...line, code: '2-12-4-2', description: 'تركيب بوكسيات', scope: 'لحام البوكس' },
          ],
          detail: [
            {
              ...line,
              code: '2-12-4-2',
              description: 'تركيب بوكسيات',
              scope: 'لحام البوكس',
              place: 'cabinet',
              siteId: S1,
              siteName: 'Site A',
              cabinetName: '1-4',
              supervisorName: 'Sami',
            },
          ],
          history: [{ version: 1, reason: null, byName: 'Admin', at: '2026-12-23T15:22:41.000Z' }],
        }),
      ),
    });
    await setup(api);
    expect(await screen.findByTestId('contractor-line-scope-2-12-4-2')).toHaveTextContent(
      'نطاق العمل: لحام البوكس',
    );
    expect(screen.getByText(/\(لحام البوكس\)/)).toBeTruthy();
    // 15:22 UTC was 17:22 in Cairo.
    expect(screen.getByText('2026-12-23 17:22')).toBeTruthy();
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
    await fireEvent.press(screen.getByTestId('contractor-issue-yes'));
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
