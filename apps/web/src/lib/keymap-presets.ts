export type KeymapProfile = 'vim' | 'emacs' | 'custom'

export interface KeymapPreset {
  id: Exclude<KeymapProfile, 'custom'>
  label: string
  description: string
  keymap: Record<string, string>
}

/**
 * Vim is the native ZEM map: bindings declared by the app already use the
 * leader-prefixed Vim layout, so it needs no overrides.
 */
export const VIM_KEYMAP: Record<string, string> = {
  // The palette keeps the native arrow-key navigation and adds Vim-friendly
  // Ctrl+j / Ctrl+k movement while it is open.
  'global:command-palette-next': 'ctrl+j',
  'global:command-palette-previous': 'ctrl+k',
}

/**
 * Emacs keeps the same commands but uses Ctrl-oriented sequences. The map is
 * intentionally expressed by stable binding ids, so selecting it remains
 * independent of the current declared defaults and user customizations.
 */
export const EMACS_KEYMAP: Record<string, string> = {
  'global:toggle-overview': 'ctrl+o',
  'global:new-project': 'ctrl+x n',
  'global:settings': 'ctrl+x ,',
  'global:keybindings-help': 'ctrl+x ?',
  'global:command-palette': 'ctrl+x p',
  'global:command-palette-next': 'ctrl+n',
  'global:command-palette-previous': 'ctrl+p',

  ...Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [`global:jump-project-${i + 1}`, `ctrl+x g ${i + 1}`]),
  ),
  ...Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [`layout:switch-tab-${i + 1}`, `ctrl+x ${i + 1}`]),
  ),

  'layout:split-down': 'ctrl+x 2',
  'layout:close-pane': 'ctrl+x d',
  'layout:close-project': 'ctrl+x shift+w',
  'layout:close-column': 'ctrl+x shift+c',
  'layout:focus-prev-col': 'ctrl+x left',
  'layout:focus-next-col': 'ctrl+x right',
  'layout:focus-prev-pane': 'ctrl+x up',
  'layout:focus-next-pane': 'ctrl+x down',
  'layout:move-pane-left': 'ctrl+x shift+left',
  'layout:move-pane-right': 'ctrl+x shift+right',
  'layout:move-pane-up': 'ctrl+x shift+up',
  'layout:move-pane-down': 'ctrl+x shift+down',
  'layout:decrease-col-width': 'ctrl+x [',
  'layout:increase-col-width': 'ctrl+x ]',
  'layout:decrease-pane-height': 'ctrl+x shift+[',
  'layout:increase-pane-height': 'ctrl+x shift+]',
  'layout:toggle-full-width': 'ctrl+x f',
  'layout:cycle-width-presets': 'ctrl+x r',

  'zemx:enter': 'ctrl+x a',
  'zemx:focus-prev-col': 'ctrl+b',
  'zemx:focus-next-col': 'ctrl+f',
  'zemx:focus-prev-pane': 'ctrl+p',
  'zemx:focus-next-pane': 'ctrl+n',
  'zemx:split-down': 'ctrl+2',
  'zemx:close-pane': 'ctrl+d',
  'zemx:decrease-col-width': 'ctrl+x [',
  'zemx:increase-col-width': 'ctrl+x ]',
  'zemx:toggle-full-width': 'ctrl+x f',

  // Built-in pane launch bindings. The pane registry keeps these ids stable
  // (`pane:<kind>:<index>`) even when panes are installed asynchronously.
  'pane:general:new-empty': 'ctrl+x m',
  'pane:explorer:new-explorer': 'ctrl+x shift+e',
  'pane:explorer:open-local-explorer': 'ctrl+x e',
  'pane:terminal:new-terminal': 'ctrl+x n',
  'pane:version-control:new-version-control': 'ctrl+x shift+g',
  'pane:stats:new-stats': 'ctrl+x shift+s',
}

export const KEYMAP_PRESETS: KeymapPreset[] = [
  {
    id: 'vim',
    label: 'Vim',
    description: 'Leader sequences with hjkl navigation and operator-style pane actions.',
    keymap: VIM_KEYMAP,
  },
  {
    id: 'emacs',
    label: 'Emacs',
    description: 'Ctrl-based sequences with familiar Emacs-style navigation.',
    keymap: EMACS_KEYMAP,
  },
]

export function getKeymapPreset(profile: Exclude<KeymapProfile, 'custom'>): KeymapPreset {
  return KEYMAP_PRESETS.find(preset => preset.id === profile) ?? KEYMAP_PRESETS[0]!
}

export function keymapsEqual(a: Record<string, string>, b: Record<string, string>): boolean {
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) return false
  return aKeys.every(key => a[key] === b[key])
}
