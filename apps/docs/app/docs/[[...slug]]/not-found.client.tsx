'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Alternatives,
  AlternativesLoading,
  type Suggestion,
} from '@/components/layouts/not-found';
import { getSuggestions } from './suggestions';

/**
 * `not-found.tsx` takes no props, so the missing slug is read from the router
 * here and the search runs on the client.
 */
export function NotFoundSuggestions() {
  const pathname = usePathname();
  const [state, setState] = useState<{ loading: boolean; suggestions: Suggestion[] }>({
    loading: true,
    suggestions: [],
  });

  useEffect(() => {
    // Matches the old `params.slug.join(' ')`: "server panes" for /docs/server/panes.
    const term = pathname.replace(/^\/docs\/?/, '').replace(/\//g, ' ').trim();
    if (!term) {
      setState({ loading: false, suggestions: [] });
      return;
    }

    let cancelled = false;

    getSuggestions(term)
      .then((suggestions) => {
        if (!cancelled) setState({ loading: false, suggestions });
      })
      .catch(() => {
        if (!cancelled) setState({ loading: false, suggestions: [] });
      });

    return () => {
      cancelled = true;
    };
  }, [pathname]);

  if (state.loading) return <AlternativesLoading />;
  return <Alternatives suggestions={state.suggestions} />;
}
