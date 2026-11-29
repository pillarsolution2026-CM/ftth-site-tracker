import { describe, expect, it } from 'vitest';
import { workOrderDetail } from '@/test-utils/work-orders';
import { EMPTY_HEADER_FORM, headerChanges, headerPayload, headerToFormValues } from './header-form';

describe('work-order governorate (ADR-063)', () => {
  it('is sent as text, empty becomes null', () => {
    expect(
      headerPayload({ ...EMPTY_HEADER_FORM, number: 'WO-1', governorate: ' Giza ' }),
    ).toMatchObject({
      governorate: 'Giza',
    });
    expect(headerPayload({ ...EMPTY_HEADER_FORM, number: 'WO-1' }).governorate).toBeNull();
  });

  it('is part of the changes with the version', () => {
    const current = { ...workOrderDetail(), governorate: null };
    const values = { ...headerToFormValues(current), governorate: 'Cairo' };
    expect(headerChanges(current, values)).toEqual({
      governorate: 'Cairo',
      expectedVersion: current.version,
    });
  });
});
