/**
 * Cache-busting token for everything under /brand. Bump it (and CACHE_NAME in public/sw.js) whenever a logo file changes:
 * /brand/* is served with a one-year immutable Cache-Control header (next.config.ts) and pre-cached by public/sw.js.
 */
export const BRAND_VERSION = '2';

export const brandUrl = (file: string): string => `/brand/${file}?v=${BRAND_VERSION}`;
