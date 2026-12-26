import { describe, expect, it } from 'vitest';
import {
  certificateTotals,
  CertificateScopeSchema,
  IssueCertificateRequestSchema,
  RecordClientApprovalRequestSchema,
  ReviseCertificateRequestSchema,
} from './certificate.schemas.js';
import { ContractorCertificateScopeSchema } from './contractor-certificate.schemas.js';
import { zoneCabinetOf } from '../design/feature-reading.schemas.js';
import { UpdateWorkOrderRequestSchema } from '../work-orders/work-order.schemas.js';
import { takeoffFigures, TakeoffResponseSchema } from './takeoff.schemas.js';

const SITE = '11111111-1111-4111-8111-111111111111';
const OTHER_SITE = '22222222-2222-4222-8222-222222222222';
const ITEM = '33333333-3333-4333-8333-333333333333';
const ROUTE = '44444444-4444-4444-8444-444444444444';

describe('takeoffFigures (ADR-063)', () => {
  it('splits accepted into invoiced, current and above the work order', () => {
    expect(
      takeoffFigures({
        workOrderQuantity: '500',
        accepted: '450',
        invoiced: '300',
        clientCutOpen: '0',
      }),
    ).toEqual({
      current: '150',
      cumulative: '450',
      remaining: '50',
      percentDone: '90',
      aboveWorkOrder: '0',
    });
  });

  it('invoices only up to the work-order quantity; the rest is «تجاوز أمر التكليف»', () => {
    const figures = takeoffFigures({
      workOrderQuantity: '500',
      accepted: '520.5',
      invoiced: '400',
      clientCutOpen: '0',
    });
    expect(figures.current).toBe('100');
    expect(figures.cumulative).toBe('500');
    expect(figures.remaining).toBe('0');
    expect(figures.percentDone).toBe('100');
    expect(figures.aboveWorkOrder).toBe('20.5');
  });

  it('keeps an open client cut out of «الحالي» until it is added back by choice', () => {
    const figures = takeoffFigures({
      workOrderQuantity: '100',
      accepted: '100',
      invoiced: '90',
      clientCutOpen: '10',
    });
    expect(figures.current).toBe('0');
    expect(figures.cumulative).toBe('90');
    expect(figures.remaining).toBe('10');
  });

  it('has no percentage for a zero work-order quantity', () => {
    expect(
      takeoffFigures({ workOrderQuantity: '0', accepted: '5', invoiced: '0', clientCutOpen: '0' }),
    ).toMatchObject({ current: '0', percentDone: null, aboveWorkOrder: '5' });
  });

  it('accepts a row of a work-order line with no contract item', () => {
    const zero = '0';
    const parsed = TakeoffResponseSchema.safeParse({
      workOrder: { id: SITE, number: 'WO-1', title: null },
      rows: [
        {
          workOrderItemId: ITEM,
          lineNo: 1,
          code: 'C-1',
          description: 'line',
          unit: 'm',
          workType: null,
          contractQuantity: null,
          workOrderQuantity: '10',
          executed: zero,
          accepted: zero,
          invoiced: zero,
          clientCutOpen: zero,
          current: zero,
          cumulative: zero,
          remaining: '10',
          percentDone: '0',
          aboveWorkOrder: zero,
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });
});

describe('certificateTotals (exact, invoice 55 order)', () => {
  it('reproduces the totals of the client invoice 55 without rounding', () => {
    const totals = certificateTotals({
      lines: [
        { workType: 'civil', lineTotal: '218352.45552' },
        { workType: 'installation', lineTotal: '100000' },
        { workType: 'installation', lineTotal: '2536.88264' },
      ],
      allowancePercent: '15',
      vatPercent: '14',
    });
    expect(totals.sections).toEqual([
      { workType: 'civil', total: '218352.45552' },
      { workType: 'installation', total: '102536.88264' },
    ]);
    expect(totals.worksTotal).toBe('320889.33816');
    expect(totals.allowance).toBe('48133.400724');
    expect(totals.totalBeforeVat).toBe('369022.738884');
    expect(totals.vat).toBe('51663.18344376');
    expect(totals.grandTotal).toBe('420685.92232776');
  });

  it('without علاوة the amount before VAT is the works total', () => {
    const totals = certificateTotals({
      lines: [{ workType: 'civil', lineTotal: '1000' }],
      allowancePercent: null,
      vatPercent: '14',
    });
    expect(totals.allowance).toBeNull();
    expect(totals.totalBeforeVat).toBe('1000');
    expect(totals.vat).toBe('140');
    expect(totals.grandTotal).toBe('1140');
  });

  it('a draft without the contract VAT % has no VAT line', () => {
    const totals = certificateTotals({ lines: [], allowancePercent: null, vatPercent: null });
    expect(totals).toMatchObject({ sections: [], worksTotal: '0', vat: null, grandTotal: '0' });
  });
});

describe('certificate scopes', () => {
  it('accepts whole cabinets with their part and Main elements', () => {
    const scope = CertificateScopeSchema.parse({
      siteIds: [SITE],
      cabinets: [{ siteId: SITE, cabinetName: '1-4', part: 'both' }],
      mainElements: [{ featureId: ROUTE, part: 'civil' }],
    });
    expect(scope.addClientCuts).toEqual([]);
  });

  it('refuses an empty scope, a cabinet of another site and repeats', () => {
    expect(CertificateScopeSchema.safeParse({ siteIds: [SITE] }).success).toBe(false);
    expect(
      CertificateScopeSchema.safeParse({
        siteIds: [SITE],
        cabinets: [{ siteId: OTHER_SITE, cabinetName: '1-4', part: 'civil' }],
      }).success,
    ).toBe(false);
    expect(
      CertificateScopeSchema.safeParse({
        siteIds: [SITE],
        cabinets: [
          { siteId: SITE, cabinetName: '1-4', part: 'civil' },
          { siteId: SITE, cabinetName: '1-4', part: 'installation' },
        ],
      }).success,
    ).toBe(false);
    // One cabinet, however its name is spaced or its site is spelled.
    expect(
      CertificateScopeSchema.safeParse({
        siteIds: [SITE, OTHER_SITE],
        cabinets: [
          { siteId: SITE, cabinetName: 'a-4', part: 'civil' },
          { siteId: SITE.toUpperCase(), cabinetName: ' A - 4 ', part: 'installation' },
          { siteId: OTHER_SITE, cabinetName: 'A-4', part: 'both' },
        ],
      }).error?.issues.some((issue) => issue.message === 'A cabinet appears twice'),
    ).toBe(true);
    expect(
      CertificateScopeSchema.safeParse({
        siteIds: [SITE],
        addClientCuts: [{ workOrderItemId: ITEM, quantity: '0' }],
      }).success,
    ).toBe(false);
  });

  it('a client cut added back alone is a valid scope', () => {
    expect(
      CertificateScopeSchema.safeParse({
        siteIds: [SITE],
        addClientCuts: [{ workOrderItemId: ITEM, quantity: '2.5' }],
      }).success,
    ).toBe(true);
  });

  it('an edit after issue needs a reason', () => {
    const scope = {
      siteIds: [SITE],
      cabinets: [{ siteId: SITE, cabinetName: '1-5', part: 'civil' }],
    };
    expect(ReviseCertificateRequestSchema.safeParse({ scope, expectedVersion: 2 }).success).toBe(
      false,
    );
    expect(
      ReviseCertificateRequestSchema.safeParse({ scope, reason: 'تصحيح', expectedVersion: 2 })
        .success,
    ).toBe(true);
  });

  it('client approval lines are unique per item', () => {
    const line = { workOrderItemId: ITEM, clientQuantity: '9' };
    expect(
      RecordClientApprovalRequestSchema.safeParse({
        approvedOn: '2026-11-28',
        lines: [line, line],
        expectedVersion: 3,
      }).success,
    ).toBe(false);
  });

  it('a contractor certificate needs a cabinet or a route', () => {
    expect(ContractorCertificateScopeSchema.safeParse({ siteIds: [SITE] }).success).toBe(false);
    expect(
      ContractorCertificateScopeSchema.safeParse({
        siteIds: [SITE],
        mainElementFeatureIds: [ROUTE],
      }).success,
    ).toBe(true);
  });
});

describe('Secondary zone cabinet (owner 2026-11-29)', () => {
  it('reads the zone cabinet and treats anything else as outside every zone', () => {
    expect(zoneCabinetOf({ zoneCabinet: '1-4' })).toBe('1-4');
    expect(zoneCabinetOf({ zoneCabinet: null })).toBeNull();
    expect(zoneCabinetOf({})).toBeNull();
    expect(zoneCabinetOf({ zoneCabinet: 7 })).toBeNull();
  });

  it('issue confirms a missing planning only when asked', () => {
    expect(
      IssueCertificateRequestSchema.parse({ issueDate: '2026-11-29', expectedVersion: 1 })
        .confirmNoPlanning,
    ).toBe(false);
  });
});

describe('work-order allowance % (owner 2026-11-29)', () => {
  it('accepts a percentage or null and refuses above 100', () => {
    expect(
      UpdateWorkOrderRequestSchema.safeParse({ allowancePercent: '15', expectedVersion: 1 })
        .success,
    ).toBe(true);
    expect(
      UpdateWorkOrderRequestSchema.safeParse({ allowancePercent: null, expectedVersion: 1 })
        .success,
    ).toBe(true);
    expect(
      UpdateWorkOrderRequestSchema.safeParse({ allowancePercent: '100.5', expectedVersion: 1 })
        .success,
    ).toBe(false);
  });

  it('totals put the allowance before VAT, like invoice 55', () => {
    const totals = certificateTotals({
      lines: [{ workType: 'civil', lineTotal: '100' }],
      allowancePercent: '15',
      vatPercent: '14',
    });
    expect(totals).toMatchObject({ allowance: '15', totalBeforeVat: '115', vat: '16.1' });
    expect(totals.grandTotal).toBe('131.1');
  });
});
