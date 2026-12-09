'use server';

import type { Suggestion } from '@/components/layouts/not-found';
import { DataSourceId, orama } from '@/lib/orama/client';

/**
 * Vector-searches the docs index for pages close to `term`.
 *
 * `not-found.tsx` receives no props, so the caller resolves the pathname on the
 * client and passes the search term here.
 */
export async function getSuggestions(term: string): Promise<Suggestion[]> {
  if (!term) return [];

  const results = await orama.search({
    term,
    mode: 'vector',
    datasources: [DataSourceId],
    groupBy: {
      properties: ['url'],
      max_results: 1,
    },
  });

  if (!results?.groups) return [];

  return results.groups.flatMap((group) => {
    const doc = group.result[0];
    if (!doc) return [];

    return {
      id: doc.id,
      href: doc.document.url as string,
      title: doc.document.title as string,
    };
  });
}
