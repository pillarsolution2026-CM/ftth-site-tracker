import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/test-utils/render';
import { groupOutliers } from '../model/outliers';
import { OutliersWarning } from './outliers-warning';

const groups = groupOutliers(
  [
    {
      kind: 'far_base',
      entity: 'insert',
      handle: '168A3',
      layer: 'HANDHOLES NEW',
      blockName: 'New CH or HH',
      x: 6030,
      y: 4529,
      farX: -3059295,
      farY: -4236960,
      distance: 5_233_207,
    },
  ],
  'm',
);

describe('OutliersWarning', () => {
  it('explains each problem and offers fixing in CAD or ignoring', async () => {
    const onFix = vi.fn();
    const onIgnore = vi.fn();
    renderScreen(
      <OutliersWarning
        groups={groups}
        unit="m"
        view={null}
        busy={false}
        onFix={onFix}
        onIgnore={onIgnore}
      />,
      { locale: 'ar' },
    );
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByText(/New CH or HH/)).toHaveTextContent(/HANDHOLES NEW/);
    expect(screen.getByText(/New CH or HH/)).toHaveTextContent(/5,233/);
    await userEvent.click(screen.getByRole('button', { name: 'الإصلاح بنفسي في الأوتوكاد' }));
    expect(onFix).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'تجاهل ومتابعة' }));
    expect(onIgnore).toHaveBeenCalledOnce();
  });
});
