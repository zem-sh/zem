import { corePaneId } from './core-extension'

export type KeymapProfile = 'vim' | 'emacs' | 'custom'

/** Binding id for a pane-declared binding: `pane:<pane id>:<binding id>`. */
const paneBinding = (kind: string, id: string) => `pane:${corePaneId(kind)}:${id}`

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
export const VIM_KEYMAP: Record<string, string> = {}

/**
 * Emacs keeps the same commands but uses Ctrl-oriented sequences. The map is
 * intentionally expressed by stable binding ids, so selecting it remains
 * independent of the current declared defaults and user customizations.
 */
export const EMACS_KEYMAP: Record<string, string> = {
  'global:toggle-overview': 'ctrl+o',
  'global:new-session': 'ctrl+x n',
  'global:settings': 'ctrl+x ,',
  'global:keybindings-help': 'ctrl+x ?',
  'global:command-palette': 'ctrl+x p',

  ...Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [`global:jump-session-${i + 1}`, `ctrl+x g ${i + 1}`]),
  ),
  ...Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [`layout:switch-tab-${i + 1}`, `ctrl+x ${i + 1}`]),
  ),

  'layout:split-down': 'ctrl+x 2',
  'layout:close-pane': 'ctrl+x d d',
  'layout:close-tab': 'ctrl+x d t',
  'layout:close-session': 'ctrl+x d p',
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
  'layout:cycle-width-presets-prev': 'ctrl+x shift+r',
  'layout:cycle-height-presets': 'ctrl+x v',
  'layout:toggle-column-tabs': 'ctrl+x u',
  'layout:pin-column-left': 'ctrl+x i',
  'layout:pin-column-right': 'ctrl+x shift+i',
  'layout:center-column': 'ctrl+x g',
  'layout:center-visible-columns': 'ctrl+x shift+g',
  'layout:equalize': 'ctrl+x e',
  'layout:balance-visible-columns': 'ctrl+x w',
  'layout:cascade': 'ctrl+x e',
  'layout:tile-windows': 'ctrl+x shift+t',

  'zemx:enter': 'ctrl+x a',
  'zemx:focus-prev-col': 'ctrl+b',
  'zemx:focus-next-col': 'ctrl+f',
  'zemx:focus-prev-pane': 'ctrl+p',
  'zemx:focus-next-pane': 'ctrl+n',
  'zemx:split-down': 'ctrl+2',
  'zemx:decrease-col-width': 'ctrl+x [',
  'zemx:increase-col-width': 'ctrl+x ]',
  'zemx:toggle-full-width': 'ctrl+x f',

  // Built-in pane launch bindings. The pane registry keys bindings by the
  // qualified pane id (`pane:<addon id>:<pane name>:<binding id>`).
  [paneBinding('general', 'new-empty')]: 'ctrl+x m',
  [paneBinding('explorer', 'new-explorer')]: 'ctrl+x shift+e',
  [paneBinding('explorer', 'open-local-explorer')]: 'ctrl+x e',
  [paneBinding('terminal', 'new-terminal')]: 'ctrl+x n',
  [paneBinding('version-control', 'new-version-control')]: 'ctrl+x shift+g',
  [paneBinding('stats', 'new-stats')]: 'ctrl+x shift+s',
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
