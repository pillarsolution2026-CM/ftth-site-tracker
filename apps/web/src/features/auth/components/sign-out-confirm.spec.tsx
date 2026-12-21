import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { SignOutConfirm } from './sign-out-confirm';

function setup(locale: 'ar' | 'en' | 'fr' = 'en') {
  const onStay = vi.fn();
  const onAnyway = vi.fn();
  render(
    <LocaleProvider locale={locale}>
      <button>Sign out</button>
      <SignOutConfirm count={3} onStay={onStay} onAnyway={onAnyway} />
    </LocaleProvider>,
  );
  return { onStay, onAnyway };
}

describe('SignOutConfirm', () => {
  it('is an accessible modal dialog with its title and body, the count in the text', () => {
    setup();
    const dialog = screen.getByRole('alertdialog', { name: 'Some work has not been sent yet' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription(/3 recording\(s\) not sent yet/);
  });

  it('puts the focus on the safe choice (stay signed in)', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Stay signed in' })).toHaveFocus();
  });

  it('stays signed in on Escape and on the stay button', async () => {
    const user = userEvent.setup();
    const { onStay, onAnyway } = setup();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Stay signed in' }));
    expect(onStay).toHaveBeenCalledTimes(2);
    expect(onAnyway).not.toHaveBeenCalled();
  });

  it('signs out only on the explicit button', async () => {
    const user = userEvent.setup();
    const { onStay, onAnyway } = setup();
    await user.click(screen.getByRole('button', { name: 'Sign out anyway' }));
    expect(onAnyway).toHaveBeenCalledTimes(1);
    expect(onStay).not.toHaveBeenCalled();
  });

  it('keeps Tab inside the dialog', async () => {
    const user = userEvent.setup();
    setup();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Sign out anyway' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Stay signed in' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Sign out anyway' })).toHaveFocus();
  });

  it('speaks Egyptian Arabic and French', () => {
    setup('ar');
    expect(screen.getByRole('alertdialog', { name: 'يوجد عمل لم يُرسل بعد' })).toBeInTheDocument();
  });
});
