/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useEffect, useRef, useState } from 'react';
import { brandUrl } from './brand';

export type BrandLogoVariant = 'header' | 'hero' | 'splash' | 'login';

type Source = { src: string; srcSet?: string; size: number };

/** Only the rendered size differs; every file is the Owner's artwork, enhanced once and resized (tools/make_brand_assets.py). */
const VARIANTS: Readonly<Record<BrandLogoVariant, Source>> = {
  header: { src: brandUrl('icon-192.png'), size: 44 },
  hero: {
    src: brandUrl('logo-384.png'),
    srcSet: `${brandUrl('logo-384.png')} 1x, ${brandUrl('logo-768.png')} 2x`,
    size: 200,
  },
  splash: { src: brandUrl('icon-512.png'), size: 152 },
  login: {
    src: brandUrl('logo-384.png'),
    srcSet: `${brandUrl('logo-384.png')} 1x, ${brandUrl('logo-768.png')} 2x`,
    size: 288,
  },
};

/**
 * The logo is shown whole and uncropped. It has a light background, so it always sits on a light "plate"
 * (visible only in dark theme, see `.cl-logo` in globals.css). Falls back to a text wordmark if the file is missing.
 */
export function BrandLogo(props: { name?: string; variant?: BrandLogoVariant; height?: number }) {
  const { name = 'Classora', variant = 'header' } = props;
  const { src, srcSet, size } = VARIANTS[variant];
  const px = props.height ?? size;
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // A server-rendered image can fail before React attaches onError; check once after hydration.
  useEffect(() => {
    const img = ref.current;
    if (img !== null && img.complete && img.naturalWidth === 0) setFailed(true);
  }, []);
  if (failed) return <span className="cl-wordmark">{name}</span>;
  const eager = variant === 'login' || variant === 'splash';
  return (
    <span className={`cl-logo cl-logo--${variant}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- brand asset with a text fallback */}
      <img
        ref={ref}
        src={src}
        {...(srcSet === undefined ? {} : { srcSet })}
        alt={name}
        width={px}
        height={px}
        draggable={false}
        // inline so the corners are rounded from the very first paint, before any stylesheet
        style={{
          borderRadius: '22%',
          aspectRatio: '1 / 1',
          objectFit: 'contain',
          height: 'auto',
          maxWidth: '100%',
        }}
        decoding="async"
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : 'auto'}
        onError={() => setFailed(true)}
      />
    </span>
  );
}
