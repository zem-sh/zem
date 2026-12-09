import { getBreadcrumbItems } from 'fumadocs-core/breadcrumb';
import type { Root } from 'fumadocs-core/page-tree';
import { baseUrl, DEFAULT_DESCRIPTION, SITE_NAME } from '@/lib/metadata';

/**
 * Renders a JSON-LD block. `<` is escaped to `<` so a string containing
 * `</script>` cannot terminate the tag.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  );
}

const ORGANIZATION = {
  '@type': 'Organization',
  name: SITE_NAME,
  url: baseUrl.origin,
  logo: new URL('/icon.png', baseUrl).toString(),
  sameAs: ['https://github.com/zem-sh/zem'],
} as const;

export function siteSchemas(): Record<string, unknown>[] {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE_NAME,
      url: baseUrl.origin,
      description: DEFAULT_DESCRIPTION,
      publisher: ORGANIZATION,
    },
    {
      '@context': 'https://schema.org',
      ...ORGANIZATION,
    },
  ];
}

/**
 * `BreadcrumbList` + `TechArticle` for a docs page.
 *
 * Names come from the page tree so they match the sidebar. `pageTreeCodeTitles()`
 * wraps some names in elements, so non-string names are dropped rather than
 * stringified into JSON-LD.
 */
export function docsPageSchemas(
  tree: Root,
  page: { url: string; title?: string; description?: string },
  dateModified?: Date,
): Record<string, unknown>[] {
  const crumbs = getBreadcrumbItems(page.url, tree, { includePage: true }).filter(
    (item): item is { name: string; url: string } =>
      typeof item.name === 'string' && typeof item.url === 'string',
  );

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: SITE_NAME, item: baseUrl.origin },
        ...crumbs.map((crumb, index) => ({
          '@type': 'ListItem',
          position: index + 2,
          name: crumb.name,
          item: new URL(crumb.url, baseUrl).toString(),
        })),
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      headline: page.title,
      description: page.description,
      dateModified: dateModified?.toISOString(),
      mainEntityOfPage: new URL(page.url, baseUrl).toString(),
      author: ORGANIZATION,
      publisher: ORGANIZATION,
    },
  ];
}
