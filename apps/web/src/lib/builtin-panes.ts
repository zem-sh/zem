/**
 * Local registry of built-in pane packages. These are the same six panes that
 * `scripts/build-panes.mjs` builds and installs into ~/.zem/extensions.
 *
 * In development the loader uses `devPath` to construct an /@fs URL so Vite's
 * dev server transforms and serves the working source with HMR, sharing the
 * app's React instance. In production it uses a relative URL served from the
 * web app's own static directory.
 */
declare const __ZEM_WORKSPACE_ROOT__: string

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
  /** Absolute filesystem path to the pane's src/index.tsx (for /@fs in dev). */
  devPath: string
}

const R = __ZEM_WORKSPACE_ROOT__

export const BUILT_IN_PANE_DEFS: BuiltInPaneDef[] = [
  {
    id: 'zem.terminal-pane',
    kind: 'terminal',
    title: 'Terminal',
    icon: 'nerd:terminal',
    description: 'Full terminal emulator on the Ghostty core — ligatures, images, themes and GPU rendering',
    devPath: `${R}/packages/terminal-pane/src/index.tsx`,
  },
  {
    id: 'zem.explorer-pane',
    kind: 'explorer',
    title: 'Explorer',
    icon: 'nerd:folder',
    description: 'Browse files and folders with an inline code and image viewer',
    devPath: `${R}/packages/explorer-pane/src/index.tsx`,
  },
  {
    id: 'zem.empty-pane',
    kind: 'general',
    title: 'Empty',
    icon: 'nerd:square',
    description: 'Empty placeholder pane',
    devPath: `${R}/packages/empty-pane/src/index.tsx`,
  },
  {
    id: 'zem.stats-pane',
    kind: 'stats',
    title: 'Stats',
    icon: 'nerd:chart-line',
    description: 'Live system resource stats',
    devPath: `${R}/packages/stats-pane/src/index.tsx`,
  },
  {
    id: 'zem.version-control-pane',
    kind: 'version-control',
    title: 'Version Control',
    icon: 'nerd:git-branch',
    description: 'Git changes, diffs, conflicts and pull requests',
    devPath: `${R}/packages/version-control-pane/src/index.tsx`,
  },
  {
    id: 'zem.notes-pane',
    kind: 'notes',
    title: 'Notes',
    icon: 'nerd:note',
    description: 'Markdown notes with callouts and code blocks',
    devPath: `${R}/packages/markdown-notes-pane/src/index.tsx`,
  },
]
