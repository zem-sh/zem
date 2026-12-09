import './global.css';
import type { Viewport } from 'next';
import {
  baseUrl,
  createMetadata,
  DEFAULT_DESCRIPTION,
  DEFAULT_TITLE,
  SITE_NAME,
} from '@/lib/metadata';
import { Body } from '@/app/layout.client';
import { Provider } from './provider';
import type { ReactNode } from 'react';
import { JetBrains_Mono } from 'next/font/google';
import { TreeContextProvider } from 'fumadocs-ui/contexts/tree';
import { source } from '@/lib/source';
import { JsonLd, siteSchemas } from '@/lib/structured-data';
import { NextProvider } from 'fumadocs-core/framework/next';

export const metadata = createMetadata({
  title: {
    template: `%s | ${SITE_NAME}`,
    default: DEFAULT_TITLE,
  },
  description: DEFAULT_DESCRIPTION,
  metadataBase: baseUrl,
  applicationName: SITE_NAME,
  keywords: [
    'Zem',
    'remote workspace',
    'headless server',
    'terminal host',
    'developer workspace',
    'Rust server',
    'Tauri desktop app',
    'CLI',
    'OpenAPI',
  ],
  authors: [{ name: SITE_NAME, url: 'https://github.com/zem-sh/zem' }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: 'Developer Tools',
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  alternates: {
    canonical: '/',
  },
  openGraph: {
    url: '/',
  },
});

const mono = JetBrains_Mono({
  variable: '--font-mono',
  subsets: ['latin'],
});

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0A0A0A' },
    { media: '(prefers-color-scheme: light)', color: '#fff' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={mono.variable} suppressHydrationWarning>
      <Body>
        {siteSchemas().map((data, index) => (
          <JsonLd key={index} data={data} />
        ))}
        <NextProvider>
          <TreeContextProvider tree={source.getPageTree()}>
            <Provider>{children}</Provider>
          </TreeContextProvider>
        </NextProvider>
      </Body>
    </html>
  );
}
