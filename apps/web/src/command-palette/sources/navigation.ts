// ─── Navigation source ────────────────────────────────────────────────────────

import { useMemo } from 'react'
import { useLayoutStore } from '@/store/layout-store'
import { useSettingsStore } from '@/store/settings-store'
import { InfoIcon, KeyboardIcon, Settings01Icon, SparklesIcon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteDeps, type PaletteItem } from '../types'

const openSettings = (tab: string) => {
  const settings = useSettingsStore.getState()
  settings.setSettingsOpen(true)
  settings.setSettingsTab(tab)
}

export function useNavigationSource(deps: PaletteDeps, isAdmin: boolean): PaletteItem[] {
  return useMemo(() => {
    const items: PaletteItem[] = [
      {
        id: 'settings-general',
        title: 'Settings',
        description: 'General settings',
        keywords: ['settings', 'preferences', 'general', 'configuration'],
        icon: glyph(Settings01Icon),
        shortcut: deps.shortcut('global:settings'),
        run: () => openSettings('general'),
      },
      {
        id: 'settings-keybindings',
        title: 'Keybindings settings',
        keywords: ['keybindings', 'shortcuts', 'keys', 'hotkeys'],
        icon: glyph(KeyboardIcon),
        run: () => openSettings('keybindings'),
      },
      {
        id: 'welcome-tour',
        title: 'Welcome tour',
        description: 'Extension, shortcuts and notifications',
        keywords: ['welcome', 'onboarding', 'tour', 'intro', 'setup', 'getting started'],
        icon: glyph(SparklesIcon),
        run: () => {
          window.dispatchEvent(new CustomEvent('show-onboarding'))
        },
      },
      {
        id: 'settings-about',
        title: 'About',
        keywords: ['about', 'info', 'version'],
        icon: glyph(InfoIcon),
        run: () => openSettings('about'),
      },
      {
        id: 'session-settings',
        title: 'Session Settings',
        description: 'Configure current session',
        keywords: ['session settings', 'session config', 'session configuration'],
        icon: glyph(Settings01Icon),
        run: () => {
          const state = useLayoutStore.getState()
          const session = state.sessions[state.focusedWs]
          if (session) deps.onOpenWsSettings(session.id, session.name)
        },
      },
    ]

    // Server administration is gated on the caller's role.
    if (isAdmin) {
      items.push({
        id: 'admin-settings',
        title: 'Admin Settings',
        description: 'Server administration: users, add-ons, presets',
        keywords: ['admin settings', 'admin', 'server settings', 'server admin', 'server configuration'],
        icon: glyph(Settings01Icon),
        run: () => deps.onOpenAdmin(),
      })
    }

    return items
  }, [deps, isAdmin])
}
