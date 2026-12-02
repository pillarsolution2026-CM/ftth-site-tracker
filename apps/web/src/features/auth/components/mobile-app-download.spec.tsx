import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import { MobileAppDownloadCard } from './mobile-app-download';

const APP = { version: '0.1.0', url: 'https://expo.dev/artifacts/eas/example.apk' };

describe('MobileAppDownloadCard (login page)', () => {
  it('offers the Android app as a plain download link with its version', () => {
    render(
      <LocaleProvider locale="en">
        <MobileAppDownloadCard app={APP} />
      </LocaleProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Supervisor app (Android)' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Download the app/ });
    expect(link).toHaveAttribute('href', APP.url);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/Version/)).toHaveTextContent('0.1.0');
  });

  it('speaks Arabic on the Arabic page', () => {
    render(
      <LocaleProvider locale="ar">
        <MobileAppDownloadCard app={APP} />
      </LocaleProvider>,
    );
    expect(screen.getByRole('link', { name: /تحميل التطبيق/ })).toHaveAttribute('href', APP.url);
  });

  it('shows nothing while no build is configured', () => {
    const { container } = render(
      <LocaleProvider locale="en">
        <MobileAppDownloadCard app={null} />
      </LocaleProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
