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
    expect(screen.getByRole('heading', { name: 'Supervisor app' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Download the Android app/ });
    expect(link).toHaveAttribute('href', APP.url);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/Version/)).toHaveTextContent('0.1.0');
    expect(screen.queryByRole('link', { name: /web version/ })).toBeNull();
  });

  it('offers both, side by side, when the web version is served (ADR-072)', () => {
    render(
      <LocaleProvider locale="en">
        <MobileAppDownloadCard app={APP} webAppPath="/field/" />
      </LocaleProvider>,
    );
    expect(screen.getByRole('link', { name: /Download the Android app/ })).toHaveAttribute(
      'href',
      APP.url,
    );
    expect(screen.getByRole('link', { name: /Open the web version/ })).toHaveAttribute(
      'href',
      '/field/',
    );
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument();
  });

  it('speaks Arabic on the Arabic page', () => {
    render(
      <LocaleProvider locale="ar">
        <MobileAppDownloadCard app={APP} webAppPath="/field/" />
      </LocaleProvider>,
    );
    expect(screen.getByRole('link', { name: /تحميل تطبيق أندرويد/ })).toHaveAttribute(
      'href',
      APP.url,
    );
    expect(screen.getByRole('link', { name: /افتح نسخة الويب/ })).toHaveAttribute(
      'href',
      '/field/',
    );
    expect(screen.getByText(/إضافة إلى الشاشة الرئيسية/)).toBeInTheDocument();
  });

  it('shows the web version alone when no Android build is configured', () => {
    render(
      <LocaleProvider locale="en">
        <MobileAppDownloadCard app={null} webAppPath="/field/" />
      </LocaleProvider>,
    );
    expect(screen.queryByRole('link', { name: /Android/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Open the web version/ })).toBeInTheDocument();
  });

  it('shows nothing while neither is configured', () => {
    const { container } = render(
      <LocaleProvider locale="en">
        <MobileAppDownloadCard app={null} />
      </LocaleProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
