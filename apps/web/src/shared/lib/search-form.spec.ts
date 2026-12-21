import { describe, expect, it } from 'vitest';
import { matchesSearch, searchForm } from './search-form';

describe('search-form', () => {
  it('ignores case, hamza, taa marbuta, alef maqsura and extra spaces', () => {
    expect(searchForm('  أحمد  مدرسة إلى ')).toBe(searchForm('احمد مدرسه الي'));
    expect(searchForm('HH-I')).toBe('hh-i');
  });

  it('needs every word, in any order, somewhere in the parts', () => {
    const parts = [31, '1-8-2-1', 'الحفر للرمى المباشر في التربة العادية', 'م3', null];
    expect(matchesSearch('عاديه حفر', parts)).toBe(true);
    expect(matchesSearch('1-8-2', parts)).toBe(true);
    expect(matchesSearch('حفر صخرية', parts)).toBe(false);
    expect(matchesSearch('   ', parts)).toBe(true);
  });
});
