import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { LoginHero } from './login-hero';

describe('LoginHero (sign-in page)', () => {
  it('names the platform and says what it does in three points', () => {
    render(
      <LocaleProvider locale="en">
        <LoginHero />
      </LocaleProvider>,
    );
    expect(screen.getByRole('region', { name: 'FTTH Site Tracker' })).toBeInTheDocument();
    expect(
      screen.getByText('From drawing to payment certificate, in one place'),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('speaks Arabic on the Arabic page', () => {
    render(
      <LocaleProvider locale="ar">
        <LoginHero />
      </LocaleProvider>,
    );
    expect(screen.getByText('من الرسمة للمستخلص، في مكان واحد')).toBeInTheDocument();
  });
});
