import type { MetadataRoute } from 'next';
import { baseUrl } from '@/lib/metadata';
import { source } from '@/lib/source';

export const revalidate = false;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const url = (path: string): string => new URL(path, baseUrl).toString();
  const seen = new Set<string>(['/', '/panes', '/download']);

  const pageItems = await Promise.all(
    source.getPages().map(async (page): Promise<MetadataRoute.Sitemap[number] | undefined> => {
      if (seen.has(page.url)) return undefined;
      seen.add(page.url);

      if (page.type === 'docs') {
        const { lastModified } = await page.data.load();
        return {
          url: url(page.url),
          lastModified: lastModified ? new Date(lastModified) : undefined,
          changeFrequency: 'weekly',
          priority: page.url === '/docs' ? 0.8 : 0.7,
        };
      }

      return {
        url: url(page.url),
        changeFrequency: 'monthly',
        priority: 0.5,
      };
    }),
  );

  return [
    {
      url: url('/'),
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: url('/panes'),
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    {
      url: url('/download'),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    ...pageItems.filter((v): v is MetadataRoute.Sitemap[number] => v !== undefined),
  ];
}
