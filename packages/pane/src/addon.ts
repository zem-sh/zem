/**
 * Add-on operation client for panes.
 *
 * The host injects a `PaneAddonApi` into each extension bundle (bound to the
 * extension's id, so panes address themselves by bare pane kind). Panes ask the
 * SDK for a client instead of re-declaring the injected shape: the client
 * encodes object params as JSON and returns the unwrapped result.
 */

/** Host-injected add-on API shape (see the host's pane-runtime). */
export interface PaneAddonApi {
  runPaneQuery: (paneKind: string, query: string, params?: string, paneId?: number) => Promise<unknown>
  runPaneMutation: (paneKind: string, mutation: string, params?: string, paneId?: number) => Promise<unknown>
  /**
   * Set the pane's dynamic icon — the one that changes with what the pane is
   * showing (a site's favicon, an agent's mark). An empty string clears it.
   * Hosts that predate this field omit it.
   */
  setPaneIcon?: (paneId: number, icon: string) => Promise<void>
}

/** Pane-facing add-on client: object params, typed results, no raw transport. */
export interface PaneAddonClient {
  query: <T = unknown>(
    paneKind: string,
    query: string,
    params?: Record<string, unknown>,
    paneId?: number,
  ) => Promise<T>
  mutate: <T = unknown>(
    paneKind: string,
    mutation: string,
    params?: Record<string, unknown>,
    paneId?: number,
  ) => Promise<T>
  /** Set or clear this pane's dynamic icon. Resolves when the host lacks the API. */
  setPaneIcon: (paneId: number, icon: string) => Promise<void>
}

/** Build a pane add-on client over the injected host API. */
export function createPaneAddonClient(api: PaneAddonApi): PaneAddonClient {
  const encode = (params?: Record<string, unknown>) =>
    params === undefined ? undefined : JSON.stringify(params)

  const query = <T = unknown>(
    paneKind: string,
    name: string,
    params?: Record<string, unknown>,
    paneId?: number,
  ): Promise<T> =>
    api.runPaneQuery(paneKind, name, encode(params), paneId) as Promise<T>

  const mutate = <T = unknown>(
    paneKind: string,
    name: string,
    params?: Record<string, unknown>,
    paneId?: number,
  ): Promise<T> =>
    api.runPaneMutation(paneKind, name, encode(params), paneId) as Promise<T>

  return {
    query,
    mutate,
    setPaneIcon: async (paneId, icon) => {
      await api.setPaneIcon?.(paneId, icon)
    },
  }
}
