import { ltr } from '@ftth/i18n';
import type { ImportRowIssue } from '@ftth/shared';
import { rowIssueText, rowList } from './issue-messages';

describe('import issue texts', () => {
  it('lists other rows so they never read as one number', () => {
    expect(rowList('193,199')).toBe(`${ltr('193')}، ${ltr('199')}`);
    expect(rowList(' 7 ')).toBe(ltr('7'));
  });

  it('uses the list in the warning', () => {
    const issue = {
      code: 'UNIT_FORM_VARIANT',
      severity: 'warning',
      field: 'unit',
      params: { otherRows: '193,199' },
    } as unknown as ImportRowIssue;
    const seen: Record<string, string | number>[] = [];
    rowIssueText(issue, (_key, params) => {
      seen.push(params ?? {});
      return '';
    });
    expect(seen.at(-1)?.otherRows).toBe(`${ltr('193')}، ${ltr('199')}`);
  });
});
