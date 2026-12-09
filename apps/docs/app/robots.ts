import type { MetadataRoute } from 'next';
import { baseUrl } from '@/lib/metadata';

export const revalidate = false;

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', '/static.json', '/export/'],
    },
    sitemap: new URL('/sitemap.xml', baseUrl).toString(),
    host: baseUrl.origin,
  };
}
