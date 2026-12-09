import type { Metadata } from 'next/types';
import { Page } from './source';

export const SITE_NAME = 'Zem';
export const DEFAULT_TITLE = 'Zem — Headless Remote Workspace Server';
export const DEFAULT_DESCRIPTION =
  'Zem is a headless remote workspace server for developers — terminal, file explorer, version control, notes and tasks in one Rust binary with web, desktop and CLI clients.';

export const DEFAULT_OG_IMAGE = {
  url: '/banner.png',
  width: 1200,
  height: 630,
  alt: 'Zem — Customize your workspace. Connect to it everywhere.',
  type: 'image/png',
} as const;

export const DEFAULT_TWITTER_IMAGE = {
  url: '/twitter-banner.png',
  width: 1200,
  height: 600,
  alt: 'Zem — Headless remote workspace server for developers',
} as const;

const rawSiteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : undefined);

export const baseUrl = new URL(
  rawSiteUrl ??
    (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : 'https://zem.sh'),
);

export function createMetadata(override: Metadata): Metadata {
  const title = override.title ?? undefined;
  const description = override.description ?? undefined;

  return {
    ...override,
    // Set here rather than in the root layout so a page that only overrides
    // `canonical` does not drop the llms.txt alternate.
    alternates: {
      types: { 'text/plain': '/llms.txt' },
      ...override.alternates,
    },
    openGraph: {
      type: 'website',
      locale: 'en_US',
      title,
      description,
      images: [DEFAULT_OG_IMAGE],
      siteName: SITE_NAME,
      ...override.openGraph,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [DEFAULT_TWITTER_IMAGE],
      ...override.twitter,
    },
  };
}

export function getPageImageUrl(page: Page) {
  const segments = [...page.slugs, 'image.png'];

  return {
    segments,
    url: '/' + [page.locale, 'og', ...segments].filter(Boolean).join('/'),
  };
}
