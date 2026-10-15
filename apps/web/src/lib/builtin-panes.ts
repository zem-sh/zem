/**
 * Local registry of built-in pane packages. These are the same six panes that
 * `scripts/build-panes.mjs` builds and installs into ~/.zem/extensions.
 *
 * The loader always consumes the BUILT bundles — the same artifacts production
 * uses. In dev they are served through Vite's /@fs transform, so their externals
 * (react, @zem-sh/pane) resolve to the app's own optimized instances; in
 * production they are served from the web app's static /extensions directory.
 */
declare const __ZEM_EXTENSIONS_DIR__: string

export interface BuiltInPaneDef {
  /** Extension id (matches the ~/.zem/extensions directory name). */
  id: string
  /** Pane kind — must match what the server's addon registry declares. */
  kind: string
  /** Display title. */
  title: string
  /** Icon reference (nerd:xxx or dev:xxx). */
  icon: string
  /** Short description. */
  description: string
}

export const BUILT_IN_PANE_DEFS: BuiltInPaneDef[] = [
  {
    id: 'zem.terminal-pane',
    kind: 'terminal',
    title: 'Terminal',
    icon: 'nerd:terminal',
    description: 'Full terminal emulator on the Ghostty core — ligatures, images, themes and GPU rendering',
  },
  {
    id: 'zem.explorer-pane',
    kind: 'explorer',
    title: 'Explorer',
    icon: 'nerd:folder',
    description: 'Browse files and folders with an inline code and image viewer',
  },
  {
    id: 'zem.empty-pane',
    kind: 'general',
    title: 'Empty',
    icon: 'nerd:square',
    description: 'Empty placeholder pane',
  },
  {
    id: 'zem.stats-pane',
    kind: 'stats',
    title: 'Stats',
    icon: 'nerd:chart-line',
    description: 'Live system resource stats',
  },
  {
    id: 'zem.version-control-pane',
    kind: 'version-control',
    title: 'Version Control',
    icon: 'nerd:git-branch',
    description: 'Git changes, diffs, conflicts and pull requests',
  },
  {
    id: 'zem.notes-pane',
    kind: 'notes',
    title: 'Notes',
    icon: 'nerd:note',
    description: 'Markdown notes with callouts and code blocks',
  },
]

/** Runtime URL for a pane's built bundle. */
export function paneEntryUrl(def: BuiltInPaneDef, isDev: boolean): string {
  return isDev ? `/@fs${__ZEM_EXTENSIONS_DIR__}/${def.id}/index.js` : `/extensions/${def.id}/index.js`
}
