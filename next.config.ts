import type { NextConfig } from 'next';

// Baseline security headers. A nonce-based Content-Security-Policy is deliberately a hardening task for the
// integration/security stage (it must be tested against real pages); see docs/architecture/OWNER_APPROVAL_CHECKLIST.md.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

/**
 * Logo / brand files never change under the same URL (BRAND_VERSION in src/shared/ui/brand.ts is part of the URL),
 * so browsers and the Vercel edge may keep them for a year.
 */
const immutableAssetHeaders = [
  { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
];

/** The service worker file itself must always be revalidated, otherwise a new worker can never roll out. */
const serviceWorkerHeaders = [
  { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
  { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
  { key: 'Service-Worker-Allowed', value: '/' },
];

/**
 * Strict by default since 1.0.0: `next build` fails on type and lint errors (the tree passes both with 0 errors).
 * Set STRICT_BUILD=0 ONLY as an emergency escape hatch for a single deploy — never as a standing setting.
 */
const strictBuild = process.env.STRICT_BUILD !== '0';

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: !strictBuild },
  typescript: { ignoreBuildErrors: !strictBuild },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/brand/:path*', headers: immutableAssetHeaders },
      { source: '/sw.js', headers: serviceWorkerHeaders },
    ];
  },
};

export default config;
