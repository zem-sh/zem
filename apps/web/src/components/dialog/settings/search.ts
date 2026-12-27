import type { Binding } from '@zem-sh/keybinding'
import { formatChord } from '@zem-sh/keybinding'
import type { PaneDescriptor } from '@zem-sh/pane'
import type { DialogSearchItem } from '../dialog-layout'

export const paneSettingsSectionId = (kind: string) => `pane-settings:${kind}:settings`
export const panePresetsSectionId = (kind: string) => `pane-settings:${kind}:presets`
export const paneSettingsFieldId = (kind: string, groupIndex: number, fieldKey: string) =>
  `pane-settings:${kind}:field:${groupIndex}:${fieldKey}`

const ITEMS: DialogSearchItem[] = [
  // General
  {
    id: 'settings-general-tab-bar',
    tab: 'general',
    title: 'Floating Tab Bar',
    description: 'Reveal the tab bar on hover instead of keeping it docked',
    keywords: ['tab bar', 'tabs', 'dock', 'hover', 'chrome'],
    section: 'BARS',
    targetId: 'settings-general-tab-bar',
  },
  {
    id: 'settings-general-status-bar',
    tab: 'general',
    title: 'Floating Status Bar',
    description: 'Reveal the status bar on hover instead of keeping it docked',
    keywords: ['status bar', 'statusbar', 'dock', 'hover', 'chrome'],
    section: 'BARS',
    targetId: 'settings-general-status-bar',
  },
  {
    id: 'settings-general-in-app-notifications',
    tab: 'general',
    title: 'In app notifications',
    description: 'Show notification toasts while Zem is open',
    keywords: ['toasts', 'alerts', 'notifications'],
    section: 'NOTIFICATIONS',
    targetId: 'settings-general-in-app-notifications',
  },
  {
    id: 'settings-general-notification-sound',
    tab: 'general',
    title: 'Notification sound',
    description: 'Play a sound when a new notification arrives',
    keywords: ['sound', 'audio', 'alert', 'chime', 'notifications'],
    section: 'NOTIFICATIONS',
    targetId: 'settings-general-notification-sound',
  },
  {
    id: 'settings-general-sound',
    tab: 'general',
    title: 'Sound',
    description: 'Sound played for new notifications',
    keywords: ['notification sound', 'chime', 'audio', 'select sound'],
    section: 'NOTIFICATIONS',
    targetId: 'settings-general-notification-sound-select',
  },
  {
    id: 'settings-general-system-notifications',
    tab: 'general',
    title: 'System notifications',
    description: 'Show alerts in the macOS notification center while Zem is in the background',
    keywords: ['browser notifications', 'native notifications', 'os notifications', 'alerts'],
    section: 'NOTIFICATIONS',
    targetId: 'settings-general-system-notifications',
  },
  {
    id: 'settings-general-notification-permission',
    tab: 'general',
    title: 'Notification permission',
    description: 'Allow Zem to show native notifications when it is in the background',
    keywords: ['permission', 'allow notifications', 'macos notifications', 'browser notifications'],
    section: 'NOTIFICATIONS',
    targetId: 'settings-general-notification-permission',
  },
  {
    id: 'settings-general-test-notification',
    tab: 'general',
    title: 'Test notification',
    description: 'Send a test alert through the native notification center',
    keywords: ['test alert', 'send test', 'notifications'],
    section: 'NOTIFICATIONS',
    targetId: 'settings-general-test-notification',
  },

  // Appearance
  {
    id: 'settings-appearance-zoom',
    tab: 'appearance',
    title: 'Zoom',
    description: 'Scale the whole interface, including terminal text (50% – 200%)',
    keywords: ['scale', 'interface scale', 'font size', 'zoom in', 'zoom out'],
    section: 'APPEARANCE',
    targetId: 'settings-appearance-zoom',
  },
  {
    id: 'settings-appearance-transparent-background',
    tab: 'appearance',
    title: 'Transparent Background',
    description: 'Let the desktop show through the main background, with adjustable opacity (desktop app only)',
    keywords: ['transparent', 'transparency', 'opacity', 'alpha', 'window', 'background', 'glass'],
    section: 'APPEARANCE',
    targetId: 'settings-appearance-transparent-background',
  },
  {
    id: 'settings-appearance-color-scheme',
    tab: 'appearance',
    title: 'Color scheme',
    description: 'System, Light or Dark appearance',
    keywords: ['theme', 'mode', 'light mode', 'dark mode', 'system'],
    section: 'COLOR SCHEME',
    targetId: 'settings-appearance-color-scheme',
  },
  {
    id: 'settings-appearance-themes',
    tab: 'appearance',
    title: 'Themes',
    description: 'Choose a color theme for the app',
    keywords: ['theme', 'palette', 'color palette', 'custom themes', 'appearance'],
    section: 'THEMES',
    targetId: 'settings-appearance-themes',
  },
  {
    id: 'settings-appearance-import-themes',
    tab: 'appearance',
    title: 'Import themes',
    description: 'Import theme files from JSON',
    keywords: ['theme', 'upload', 'json', 'custom theme'],
    section: 'THEMES',
    targetId: 'settings-appearance-themes',
  },
  {
    id: 'settings-appearance-theme-css',
    tab: 'appearance',
    title: 'Theme Extra CSS',
    description: "Themes may ship a CSS block that overrides the app's own styles. Turn this off if a theme breaks the interface.",
    keywords: ['css', 'custom theme', 'styles', 'theme override'],
    section: 'THEMES',
    targetId: 'settings-appearance-theme-extra-css',
  },

  // Layout
  {
    id: 'settings-layout-border-size',
    tab: 'layout',
    title: 'Border Size',
    description: 'Width of the ring around the focused pane',
    keywords: ['border', 'borders', 'none', 'thin', 'normal', 'thick', 'pane border', 'ring', 'focus'],
    section: 'TILING',
    targetId: 'settings-layout-border-size',
  },
  {
    id: 'settings-layout-active-border-color',
    tab: 'layout',
    title: 'Active Border Color',
    description: 'Ring drawn outside the focused pane',
    keywords: ['border', 'focused pane', 'color', 'pane border', 'ring', 'focus'],
    section: 'TILING',
    targetId: 'settings-layout-active-border-color',
  },
  {
    id: 'settings-layout-animations',
    tab: 'layout',
    title: 'Layout Animations',
    description: 'Spring-animate pane moves, resizes, splits, and focused-column scrolling',
    keywords: ['animation', 'motion', 'transitions', 'pane', 'tiling', 'disable animations', 'spring'],
    section: 'TILING',
    targetId: 'settings-layout-animations',
  },
  {
    id: 'settings-layout-animation-stiffness',
    tab: 'layout',
    title: 'Animation Stiffness',
    description: 'Spring stiffness for layout motion; higher moves faster',
    keywords: ['animation', 'spring', 'stiffness', 'speed', 'faster', 'slower', 'motion'],
    section: 'TILING',
    targetId: 'settings-layout-animation-stiffness',
  },
  {
    id: 'settings-layout-animation-damping',
    tab: 'layout',
    title: 'Animation Damping',
    description: '1 never overshoots; lower values arrive sooner with a slight overshoot',
    keywords: ['animation', 'spring', 'damping', 'damping ratio', 'overshoot', 'bounce', 'motion'],
    section: 'TILING',
    targetId: 'settings-layout-animation-damping',
  },
  {
    id: 'settings-layout-default-pane-width',
    tab: 'layout',
    title: 'Default Pane Width',
    description: 'Width for new panes (0.1 – 1.0)',
    keywords: ['new pane width', 'split width', 'pane size', 'column width', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-default-pane-width',
  },
  {
    id: 'settings-layout-min-pane-width',
    tab: 'layout',
    title: 'Minimum Pane Width',
    description: 'Narrowest a pane can be resized to (drag handle and width keys)',
    keywords: ['min width', 'resize', 'pane size', 'minimum width', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-min-pane-width',
  },
  {
    id: 'settings-layout-width-presets',
    tab: 'layout',
    title: 'Rotate Width Presets',
    description: 'Column widths the rotate-width binding cycles through (comma separated, 0.05 – 1.0)',
    keywords: ['presets', 'column widths', 'rotate width', 'widths', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-rotate-width-presets',
  },
  {
    id: 'settings-layout-height-presets',
    tab: 'layout',
    title: 'Height Presets',
    description: 'Pane heights the cycle-height binding rotates through',
    keywords: ['height presets', 'pane height', 'cycle height', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-height-presets',
  },
  {
    id: 'settings-layout-gaps',
    tab: 'layout',
    title: 'Spacing',
    description: 'Gap between tiled panes, in pixels',
    keywords: ['gaps', 'spacing', 'padding', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-gaps',
  },
  {
    id: 'settings-layout-outer-top-gap',
    tab: 'layout',
    title: 'Top Spacing',
    description: 'Space above the tiled panes, in pixels',
    keywords: ['gaps', 'spacing', 'top', 'outer gap', 'margin', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-outer-top-gap',
  },
  {
    id: 'settings-layout-outer-right-gap',
    tab: 'layout',
    title: 'Right Spacing',
    description: 'Space to the right of the tiled panes, in pixels',
    keywords: ['gaps', 'spacing', 'right', 'outer gap', 'margin', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-outer-right-gap',
  },
  {
    id: 'settings-layout-outer-bottom-gap',
    tab: 'layout',
    title: 'Bottom Spacing',
    description: 'Space below the tiled panes, in pixels',
    keywords: ['gaps', 'spacing', 'bottom', 'outer gap', 'margin', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-outer-bottom-gap',
  },
  {
    id: 'settings-layout-outer-left-gap',
    tab: 'layout',
    title: 'Left Spacing',
    description: 'Space to the left of the tiled panes, in pixels',
    keywords: ['gaps', 'spacing', 'left', 'outer gap', 'margin', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-outer-left-gap',
  },
  {
    id: 'settings-layout-center-focused-column',
    tab: 'layout',
    title: 'Focused Column',
    description: 'Where the focused column lands when focus moves',
    keywords: ['center', 'centering', 'scroll', 'focused column', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-center-focused-column',
  },
  {
    id: 'settings-layout-center-lone-column',
    tab: 'layout',
    title: 'Center Lone Column',
    description: "Center a tab's only column",
    keywords: ['center', 'single column', 'lone column', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-center-lone-column',
  },
  {
    id: 'settings-layout-default-column-display',
    tab: 'layout',
    title: 'New Columns',
    description: 'How a newly opened column shows its panes',
    keywords: ['tabbed', 'tabs', 'stack', 'new column', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-default-column-display',
  },
  {
    id: 'settings-layout-single-pane-full-width',
    tab: 'layout',
    title: 'Single Pane Full Width',
    description: "Stretch a tab's only pane over the full width; adding a pane restores the column widths",
    keywords: ['full width', 'single pane', 'stretch', 'pane', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-single-pane-full-width',
  },
  {
    id: 'settings-layout-show-pane-headers',
    tab: 'layout',
    title: 'Show Pane Headers',
    description: 'Display header bar on each pane',
    keywords: ['pane headers', 'headers', 'pane header', 'title bar', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-show-pane-headers',
  },
  {
    id: 'settings-layout-active-pane-opacity',
    tab: 'layout',
    title: 'Active Pane Opacity',
    description: 'Opacity of the focused pane',
    keywords: ['opacity', 'transparency', 'active pane', 'focused pane', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-active-pane-opacity',
  },
  {
    id: 'settings-layout-inactive-pane-opacity',
    tab: 'layout',
    title: 'Inactive Pane Opacity',
    description: 'Opacity of unfocused panes',
    keywords: ['opacity', 'transparency', 'inactive pane', 'unfocused pane', 'tiling'],
    section: 'TILING',
    targetId: 'settings-layout-inactive-pane-opacity',
  },
  {
    id: 'settings-layout-floating-default-width',
    tab: 'layout',
    title: 'Default Window Width',
    description: 'Width for new floating windows (0.1 – 1.0)',
    keywords: ['floating', 'window width', 'window size', 'new window'],
    section: 'FLOATING',
    targetId: 'settings-layout-floating-default-width',
  },
  {
    id: 'settings-layout-floating-default-height',
    tab: 'layout',
    title: 'Default Window Height',
    description: 'Height for new floating windows (0.1 – 1.0)',
    keywords: ['floating', 'window height', 'window size', 'new window'],
    section: 'FLOATING',
    targetId: 'settings-layout-floating-default-height',
  },

  // Desktop
  {
    id: 'settings-desktop-launch-at-login',
    tab: 'desktop',
    title: 'Launch at Login',
    description: 'Start Zem automatically when you sign in',
    keywords: ['autostart', 'startup', 'login', 'desktop app'],
    section: 'DESKTOP APP',
    targetId: 'settings-desktop-launch-at-login',
  },
  {
    id: 'settings-desktop-traffic-lights',
    tab: 'desktop',
    title: 'Show Traffic Lights',
    description: 'Show the macOS close, minimize and full-screen buttons',
    keywords: ['window buttons', 'macos', 'traffic lights', 'close minimize fullscreen'],
    section: 'DESKTOP APP',
    targetId: 'settings-desktop-traffic-lights',
  },
  {
    id: 'settings-desktop-tray-icon',
    tab: 'desktop',
    title: 'Show Tray Icon',
    description: 'Hide the menu bar / system tray icon. Closing the window then quits instead of hiding.',
    keywords: ['menu bar', 'system tray', 'tray', 'desktop app'],
    section: 'DESKTOP APP',
    targetId: 'settings-desktop-tray-icon',
  },
  {
    id: 'settings-desktop-server',
    tab: 'desktop',
    title: 'Local server',
    description: 'Check for, start, stop, or install the local Zem server',
    keywords: ['server', 'status', 'start', 'stop', 'restart', 'add server', 'connection'],
    section: 'SERVER',
    targetId: 'settings-desktop-server-status',
  },
  {
    id: 'settings-desktop-server-process',
    tab: 'desktop',
    title: 'Process',
    description: 'Start, stop or restart the server on this machine',
    keywords: ['server', 'start', 'stop', 'restart', 'process'],
    section: 'SERVER',
    targetId: 'settings-desktop-server-process',
  },
  {
    id: 'settings-desktop-server-files',
    tab: 'desktop',
    title: 'Server files',
    description: "Open the server's data directory or log file",
    keywords: ['server', 'data directory', 'log file', 'logs', 'files'],
    section: 'SERVER',
    targetId: 'settings-desktop-server-files',
  },
  {
    id: 'settings-desktop-server-search-again',
    tab: 'desktop',
    title: 'Search again',
    description: 'Re-check this machine for a local Zem server',
    keywords: ['server', 'rescan', 'refresh', 'detect'],
    section: 'SERVER',
    targetId: 'settings-desktop-server-search-again',
  },
  {
    id: 'settings-desktop-server-install',
    tab: 'desktop',
    title: 'Install a Zem server',
    description: 'Download a build, put it on your PATH, then run zem server start',
    keywords: ['server', 'download', 'releases', 'install'],
    section: 'SERVER',
    targetId: 'settings-desktop-server-install',
  },

  // Extensions
  {
    id: 'settings-extensions',
    tab: 'extensions',
    title: 'Extensions',
    description: "Extensions provide panes and are installed from a GitHub repository's releases.",
    keywords: ['extension', 'addon', 'pane', 'github', 'installed'],
    targetId: 'settings-extensions',
  },
  {
    id: 'settings-extensions-install',
    tab: 'extensions',
    title: 'Install Extension',
    description: 'Install an extension from a GitHub repository',
    keywords: ['extension', 'install', 'github', 'owner/repo', 'addon'],
    targetId: 'settings-extensions',
  },
  {
    id: 'settings-extensions-refresh',
    tab: 'extensions',
    title: 'Refresh Extensions',
    description: 'Reload the extension list and update checks',
    keywords: ['extension', 'refresh', 'reload', 'update'],
    targetId: 'settings-extensions',
  },

  // Keybindings
  {
    id: 'settings-keybindings',
    tab: 'keybindings',
    title: 'Keybindings',
    description: 'Manage keyboard shortcuts, presets, and the leader key',
    keywords: ['keybindings', 'shortcuts', 'keys', 'keymap'],
    targetId: 'settings-keybindings',
  },
  {
    id: 'settings-keybindings-preset',
    tab: 'keybindings',
    title: 'Keybinding Preset',
    description: 'Choose a style; editing any shortcut switches to Custom.',
    keywords: ['keymap', 'vim', 'emacs', 'preset', 'shortcuts'],
    targetId: 'settings-keybindings-preset',
  },
  {
    id: 'settings-keybindings-leader',
    tab: 'keybindings',
    title: 'Leader key',
    description: 'Prefix for multi-chord shortcuts',
    keywords: ['leader', 'prefix', 'shortcut', 'chord'],
    targetId: 'settings-keybindings-leader',
  },
  {
    id: 'settings-keybindings-leader-hints',
    tab: 'keybindings',
    title: 'Leader Hints',
    description: 'How keybinding sequences are shown after the leader key',
    keywords: ['leader', 'hints', 'disabled', 'compact', 'full'],
    targetId: 'settings-keybindings-leader-hints',
  },
  {
    id: 'settings-keybindings-sequence-timeout',
    tab: 'keybindings',
    title: 'Sequence Timeout',
    description: 'How long a pending key sequence waits for the next key, or no limit',
    keywords: ['sequence', 'timeout', 'leader', 'delay', 'no limit', 'chord'],
    targetId: 'settings-keybindings-sequence-timeout',
  },
  {
    id: 'settings-keybindings-export',
    tab: 'keybindings',
    title: 'Export keymap',
    description: 'Download your keybindings as a file',
    keywords: ['keymap', 'export', 'download', 'shortcuts'],
    targetId: 'settings-keybindings',
  },
  {
    id: 'settings-keybindings-import',
    tab: 'keybindings',
    title: 'Import keymap',
    description: 'Import keybindings from a file',
    keywords: ['keymap', 'import', 'upload', 'shortcuts'],
    targetId: 'settings-keybindings',
  },
  {
    id: 'settings-keybindings-reset',
    tab: 'keybindings',
    title: 'Reset all keybindings',
    description: 'Restore every shortcut to its default',
    keywords: ['keymap', 'reset', 'defaults', 'shortcuts'],
    targetId: 'settings-keybindings',
  },
  {
    id: 'settings-keybindings-filter',
    tab: 'keybindings',
    title: 'Filter keybindings',
    description: 'Filter the keybinding list on the page',
    keywords: ['keybinding', 'search', 'filter', 'shortcuts'],
    targetId: 'settings-keybindings-filter',
  },

  // About
  {
    id: 'settings-about',
    tab: 'about',
    title: 'About Zem',
    description: 'Version 0.1.0 · Your remote dev environment, pane by pane.',
    keywords: ['about', 'version', 'zem', 'app'],
    targetId: 'settings-about',
  },
  {
    id: 'settings-about-onboarding',
    tab: 'about',
    title: 'Show onboarding',
    description: 'Reopen the onboarding walkthrough',
    keywords: ['onboarding', 'walkthrough', 'welcome', 'tour'],
    targetId: 'settings-about-onboarding',
  },
  {
    id: 'settings-about-website',
    tab: 'about',
    title: 'Zem website',
    description: 'zem.sh',
    keywords: ['website', 'docs', 'homepage', 'links'],
    targetId: 'settings-about',
  },
  {
    id: 'settings-about-github',
    tab: 'about',
    title: 'GitHub repository',
    description: 'github.com/zem-sh/zem',
    keywords: ['github', 'source', 'repository', 'links'],
    targetId: 'settings-about',
  },
]

export const SETTINGS_SEARCH_ITEMS: readonly DialogSearchItem[] = ITEMS

export function buildPaneSearchItems(panes: readonly PaneDescriptor[]): DialogSearchItem[] {
  const items: DialogSearchItem[] = []
  for (const pane of panes) {
    const kind = pane.id ?? pane.kind
    const tab = `pane-settings:${kind}`
    const paneLabel = pane.title
    items.push({
      id: `pane-settings:${kind}`,
      tab,
      title: `${paneLabel} settings`,
      description: pane.description ?? `Configure the ${paneLabel} pane`,
      keywords: ['pane', 'settings', paneLabel, pane.kind],
      section: 'PANE SETTINGS',
      targetId: paneSettingsSectionId(kind),
    })
    items.push({
      id: `pane-settings:${kind}:presets`,
      tab,
      title: `${paneLabel} launch presets`,
      description: `Saved launch parameters for ${paneLabel}`,
      keywords: ['preset', 'launch', 'pane', paneLabel],
      section: 'PRESETS',
      targetId: panePresetsSectionId(kind),
    })
    const schema = pane.settingsSchema
    if (schema === undefined) continue
    schema.groups.forEach((group, groupIndex) => {
      for (const field of group.fields) {
        items.push({
          id: `pane-settings:${kind}:field:${groupIndex}:${field.key}`,
          tab,
          title: field.label,
          description:
            'description' in field && field.description
              ? field.description
              : field.type === 'info'
                ? field.value
                : undefined,
          keywords: ['pane', paneLabel, pane.kind, group.title, field.key, field.type],
          section: group.title,
          targetId: paneSettingsFieldId(kind, groupIndex, field.key),
        })
      }
    })
  }
  return items
}

export function buildKeybindingSearchItems(bindings: readonly Binding[]): DialogSearchItem[] {
  return bindings.map((binding) => {
    const chords = binding.keys.map((chord) => formatChord(chord).join('')).join(' ')
    const group = binding.group || 'General'
    return {
      id: `settings-keybinding:${binding.id}`,
      tab: 'keybindings',
      title: binding.description,
      description: `${group} · ${chords}`,
      keywords: ['keybinding', 'shortcut', group, chords, binding.id],
      section: group,
      targetId: `settings-keybinding:${binding.id}`,
    }
  })
}
