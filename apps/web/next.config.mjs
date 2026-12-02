import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // Trace workspace packages (../../packages/*) into the standalone bundle.
  outputFileTracingRoot: path.join(here, '../../'),
  poweredByHeader: false,
  // /field/ is the supervisor app's address (its manifest scope and service worker scope): keep the
  // slash instead of redirecting to /field (ADR-072). Other pages behave the same with or without it.
  skipTrailingSlashRedirect: true,
  // The supervisor app's web build (ADR-072) lives in public/field (made by
  // `pnpm --filter @ftth/mobile export:web`). Its screens are routes of the app itself: every
  // /field/… path without a file extension gets its index.html, before the [locale] pages see it.
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/field', destination: '/field/index.html' },
        { source: '/field/:path((?!.*\\.).*)', destination: '/field/index.html' },
      ],
    };
  },
  async headers() {
    return [
      // The service worker and the page must never be served stale, or an update never arrives.
      {
        source: '/field/:file(sw.js|index.html)',
        headers: [{ key: 'Cache-Control', value: 'no-cache' }],
      },
      {
        source: '/field/_expo/static/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ];
  },
};

export default nextConfig;
