import type { AuthApi } from '../../auth/api/api-client';
import { createFinanceApi } from './finance-api';
import { C1, CC1, P1, R1, S1, W1 } from '../model/test-fixtures';

/** A fake `call` that answers `result` and records its arguments. */
function fakeCall(result: unknown) {
  const fn = jest.fn<Promise<unknown>, unknown[]>(async () => result);
  const download = jest.fn(async () => ({ bytes: new Uint8Array(), contentType: 'x' }));
  return { fn, download, call: fn as unknown as AuthApi['call'] };
}

describe('createFinanceApi (ADR-074 part 2)', () => {
  it('reads the list, one certificate, the options and the work orders', async () => {
    const { fn, call, download } = fakeCall({});
    const api = createFinanceApi({ call, download });
    await api.listCertificates(P1);
    await api.getCertificate(P1, C1);
    await api.options(P1);
    await api.listWorkOrders(P1);
    await api.takeoff(P1, W1);
    expect(fn.mock.calls.map((args) => args[0])).toEqual([
      `/projects/${P1}/certificates`,
      `/projects/${P1}/certificates/${C1}`,
      `/projects/${P1}/certificates/options`,
      `/projects/${P1}/work-orders`,
      `/projects/${P1}/work-orders/${W1}/takeoff`,
    ]);
  });

  it('writes with the web routes and bodies', async () => {
    const { fn, call, download } = fakeCall(null);
    const api = createFinanceApi({ call, download });
    const scope = { siteIds: [S1], cabinets: [], mainElements: [], addClientCuts: [] };
    await api.create(P1, scope);
    await api.deleteDraft(P1, C1, 3);
    await api.issue(P1, C1, {
      issueDate: '2026-12-03',
      confirmNoPlanning: true,
      expectedVersion: 3,
    });
    const approval = { approvedOn: '2026-12-03', lines: [], note: null, expectedVersion: 4 };
    await api.recordClientApproval(P1, C1, approval);
    expect(fn.mock.calls.map((args) => [args[0], args[2]])).toEqual([
      [`/projects/${P1}/certificates`, { method: 'POST', body: { scope } }],
      [`/projects/${P1}/certificates/${C1}?expectedVersion=3`, { method: 'DELETE' }],
      [
        `/projects/${P1}/certificates/${C1}/issue`,
        {
          method: 'POST',
          body: { issueDate: '2026-12-03', confirmNoPlanning: true, expectedVersion: 3 },
        },
      ],
      [`/projects/${P1}/certificates/${C1}/client-approval`, { method: 'POST', body: approval }],
    ]);
  });

  it('edits a draft, revises an issued one and reads its documents', async () => {
    const { fn, call, download } = fakeCall({});
    const api = createFinanceApi({ call, download });
    const scope = { siteIds: [S1], cabinets: [], mainElements: [], addClientCuts: [] };
    await api.updateScope(P1, C1, scope, 3);
    const revision = { scope, confirmNoPlanning: false, reason: 'x', expectedVersion: 4 };
    await api.revise(P1, C1, revision);
    await api.documents(P1, C1, 4);
    await api.makePdf(P1, C1, 'warranty', 4);
    expect(fn.mock.calls.map((args) => [args[0], args[2]])).toEqual([
      [
        `/projects/${P1}/certificates/${C1}/scope`,
        { method: 'PUT', body: { scope, expectedVersion: 3 } },
      ],
      [`/projects/${P1}/certificates/${C1}/revisions`, { method: 'POST', body: revision }],
      [`/projects/${P1}/certificates/${C1}/documents?version=4`, undefined],
      [`/projects/${P1}/certificates/${C1}/documents/warranty/pdf?version=4`, { method: 'POST' }],
    ]);
  });

  it('downloads each file of a version', async () => {
    const { call, download } = fakeCall({});
    const api = createFinanceApi({ call, download });
    await api.certificateFile(P1, C1, 2, { kind: 'invoice' });
    await api.certificateFile(P1, C1, 2, { kind: 'sheet', sheet: 'installation' });
    await api.certificateFile(P1, C1, 2, { kind: 'materials' });
    await api.certificateFile(P1, C1, 2, { kind: 'word', type: 'handover' });
    await api.certificateFile(P1, C1, 2, { kind: 'pdf', type: 'handover' });
    await api.contractorFile(P1, CC1, 1, 'pdf');
    const one = `/projects/${P1}/certificates/${C1}`;
    expect(download.mock.calls.map((args: unknown[]) => args[0])).toEqual([
      `${one}/invoice.xlsx?version=2`,
      `${one}/sheets/installation.xlsx?version=2`,
      `${one}/materials.xlsx?version=2`,
      `${one}/documents/handover.docx?version=2`,
      `${one}/documents/handover.pdf?version=2`,
      `/projects/${P1}/contractor-certificates/${CC1}/certificate.pdf?version=1`,
    ]);
  });

  it('calls the contractor-certificate routes', async () => {
    const { fn, call, download } = fakeCall(null);
    const api = createFinanceApi({ call, download });
    const scope = { siteIds: [S1], cabinets: [], mainElementFeatureIds: [] };
    await api.listContractorCertificates(P1);
    await api.contractorOptions(P1, null);
    await api.contractorOptions(P1, R1);
    await api.createContractorCertificate(P1, R1, scope);
    await api.updateContractorScope(P1, CC1, scope, 2);
    await api.issueContractorCertificate(P1, CC1, { issueDate: '2026-12-03', expectedVersion: 2 });
    await api.reviseContractorCertificate(P1, CC1, { scope, reason: 'x', expectedVersion: 3 });
    await api.deleteContractorDraft(P1, CC1, 2);
    const root = `/projects/${P1}/contractor-certificates`;
    expect(fn.mock.calls.map((args) => [args[0], args[2]])).toEqual([
      [root, undefined],
      [`${root}/options`, undefined],
      [`${root}/options?contractorId=${R1}`, undefined],
      [root, { method: 'POST', body: { contractorId: R1, scope } }],
      [`${root}/${CC1}/scope`, { method: 'PUT', body: { scope, expectedVersion: 2 } }],
      [
        `${root}/${CC1}/issue`,
        { method: 'POST', body: { issueDate: '2026-12-03', expectedVersion: 2 } },
      ],
      [
        `${root}/${CC1}/revisions`,
        { method: 'POST', body: { scope, reason: 'x', expectedVersion: 3 } },
      ],
      [`${root}/${CC1}?expectedVersion=2`, { method: 'DELETE' }],
    ]);
  });
});
