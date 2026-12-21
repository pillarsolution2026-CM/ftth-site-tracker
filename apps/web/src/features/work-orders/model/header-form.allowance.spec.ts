import { describe, expect, it } from 'vitest';
import { workOrderDetail } from '@/test-utils/work-orders';
import {
  EMPTY_HEADER_FORM,
  headerChanges,
  headerPayload,
  headerToFormValues,
  validateHeader,
} from './header-form';

const base = { ...EMPTY_HEADER_FORM, number: 'WO-1' };

describe('work-order allowance percent (ADR-063)', () => {
  it('is sent as the exact decimal string, empty becomes null', () => {
    expect(headerPayload({ ...base, allowancePercent: '15' }).allowancePercent).toBe('15');
    expect(headerPayload({ ...base, allowancePercent: '12.5000' }).allowancePercent).toBe(
      '12.5000',
    );
    expect(headerPayload(base).allowancePercent).toBeNull();
  });

  it('reads «.5», Arabic digits and «٫» and sends the clean decimal', () => {
    for (const v of ['.5', '١٢٫٥', '12,5', '5.']) {
      expect(validateHeader({ ...base, allowancePercent: v }).allowancePercent).toBeUndefined();
    }
    expect(headerPayload({ ...base, allowancePercent: '.5' }).allowancePercent).toBe('0.5');
    expect(headerPayload({ ...base, allowancePercent: '١٢٫٥' }).allowancePercent).toBe('12.5');
    expect(validateHeader({ ...base, allowancePercent: '.' }).allowancePercent).toBe(
      'workOrders.allowancePercentInvalid',
    );
  });

  it('accepts empty, 0, 100 and 4 decimals', () => {
    for (const v of ['', '0', '100', '100.0', '99.9999']) {
      expect(validateHeader({ ...base, allowancePercent: v }).allowancePercent).toBeUndefined();
    }
  });

  it('refuses above 100, more than 4 decimals and non-numbers', () => {
    for (const v of ['100.5', '1.23456', '-1', 'abc', '101']) {
      expect(validateHeader({ ...base, allowancePercent: v }).allowancePercent).toBe(
        'workOrders.allowancePercentInvalid',
      );
    }
  });

  it('is part of the changes, and clearing it sends null', () => {
    const current = { ...workOrderDetail(), allowancePercent: null };
    expect(
      headerChanges(current, { ...headerToFormValues(current), allowancePercent: '15' }),
    ).toEqual({ allowancePercent: '15', expectedVersion: current.version });
    const had = { ...workOrderDetail(), allowancePercent: '15' };
    expect(headerChanges(had, { ...headerToFormValues(had), allowancePercent: '' })).toEqual({
      allowancePercent: null,
      expectedVersion: had.version,
    });
  });
});
