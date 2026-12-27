// ─── Settings source ──────────────────────────────────────────────────────────
// Appearance and chrome toggles. Badges read live store state, so a row shows
// the current value while the palette is open.

import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useTheme } from '@/components/theme-provider'
import { useSettingsStore } from '@/store/settings-store'
import { useThemeStore } from '@/store/theme-store'
import { themeChoices } from '@/lib/theme'
import {
  GripHorizontalIcon,
  LayoutGridIcon,
  Moon01Icon,
  PaletteIcon,
  RectangleHorizontalIcon,
  SquareSplitHorizontalIcon,
  Sun01Icon,
  TextAlignLeftIcon,
  ToggleLeftIcon,
  ToggleRightIcon,
} from '@hugeicons/core-free-icons'
import { glyph, type PaletteItem } from '../types'

export function useSettingsSource(): PaletteItem[] {
  const { theme, setTheme } = useTheme()
  const themeId = useThemeStore((s) => s.theme)
  const customThemes = useThemeStore((s) => s.customThemes)
  const setThemeId = useThemeStore((s) => s.setTheme)
  const settings = useSettingsStore(
    useShallow((s) => ({
      showPaneHeaders: s.showPaneHeaders,
      tabBarMode: s.tabBarMode,
      statusBarMode: s.statusBarMode,
      layoutAnimations: s.layoutAnimations,
      leaderHintMode: s.leaderHintMode,
      borderSize: s.borderSize,
    })),
  )

  return useMemo<PaletteItem[]>(
    () => [
      {
        id: 'setting-toggle-pane-headers',
        title: 'Pane Headers',
        description: 'Show header bar on each pane',
        keywords: ['pane headers', 'show headers', 'toggle headers', 'header bar'],
        icon: glyph(RectangleHorizontalIcon),
        badge: settings.showPaneHeaders ? 'On' : 'Off',
        run: () => {
          const s = useSettingsStore.getState()
          s.setShowPaneHeaders(!s.showPaneHeaders)
        },
      },
      {
        id: 'setting-toggle-tab-bar',
        title: 'Tab Bar',
        description: 'Tab bar display mode',
        keywords: ['tab bar', 'tab bar mode', 'floating tabs', 'toggle tab bar'],
        icon: glyph(TextAlignLeftIcon),
        badge: settings.tabBarMode === 'floating' ? 'Floating' : 'Normal',
        run: () => useSettingsStore.getState().toggleTabBarMode(),
      },
      {
        id: 'setting-toggle-status-bar',
        title: 'Status Bar',
        description: 'Status bar display mode',
        keywords: ['status bar', 'status bar mode', 'floating status', 'toggle status bar'],
        icon: glyph(GripHorizontalIcon),
        badge: settings.statusBarMode === 'floating' ? 'Floating' : 'Normal',
        run: () => useSettingsStore.getState().toggleStatusBarMode(),
      },
      {
        id: 'setting-toggle-layout-animations',
        title: 'Layout Animations',
        description: 'Spring-animate pane moves, resizes, splits, and focused-column scrolling',
        keywords: [
          'layout animations',
          'animations',
          'disable animations',
          'toggle animations',
          'transition',
          'spring',
          'motion',
        ],
        icon: glyph(LayoutGridIcon),
        badge: settings.layoutAnimations ? 'On' : 'Off',
        run: () => {
          const s = useSettingsStore.getState()
          s.setLayoutAnimations(!s.layoutAnimations)
        },
      },
      {
        id: 'setting-theme-light',
        title: 'Theme: Light',
        description: 'Switch to light appearance',
        keywords: ['theme', 'light', 'light mode', 'appearance'],
        icon: glyph(Sun01Icon),
        badge: theme === 'light' ? 'Active' : undefined,
        run: () => setTheme('light'),
      },
      {
        id: 'setting-theme-dark',
        title: 'Theme: Dark',
        description: 'Switch to dark appearance',
        keywords: ['theme', 'dark', 'dark mode', 'appearance'],
        icon: glyph(Moon01Icon),
        badge: theme === 'dark' ? 'Active' : undefined,
        run: () => setTheme('dark'),
      },
      ...themeChoices(customThemes).map(
        (variant): PaletteItem => ({
          id: `setting-variant-${variant.id}`,
          title: `Theme: ${variant.name}`,
          description: `Use the ${variant.name} color theme`,
          keywords: ['theme', 'variant', 'color scheme', variant.name.toLowerCase()],
          icon: glyph(PaletteIcon),
          badge: themeId === variant.id ? 'Active' : undefined,
          run: () => setThemeId(variant.id),
        }),
      ),
      {
        id: 'setting-leader-disabled',
        title: 'Leader Hints: Off',
        description: 'Hide keybinding sequence hints',
        keywords: ['leader hints', 'leader disabled', 'hints off', 'keybinding hints'],
        icon: glyph(ToggleLeftIcon),
        badge: settings.leaderHintMode === 'disabled' ? 'Active' : undefined,
        run: () => useSettingsStore.getState().setLeaderHintMode('disabled'),
      },
      {
        id: 'setting-leader-compact',
        title: 'Leader Hints: Compact',
        description: 'Show compact keybinding hints',
        keywords: ['leader hints', 'leader compact', 'hints compact', 'keybinding hints'],
        icon: glyph(ToggleLeftIcon),
        badge: settings.leaderHintMode === 'compact' ? 'Active' : undefined,
        run: () => useSettingsStore.getState().setLeaderHintMode('compact'),
      },
      {
        id: 'setting-leader-full',
        title: 'Leader Hints: Full',
        description: 'Show detailed keybinding hints',
        keywords: ['leader hints', 'leader full', 'hints full', 'keybinding hints'],
        icon: glyph(ToggleRightIcon),
        badge: settings.leaderHintMode === 'full' ? 'Active' : undefined,
        run: () => useSettingsStore.getState().setLeaderHintMode('full'),
      },
      {
        id: 'setting-border-none',
        title: 'Border Size: None',
        description: 'No focus ring',
        keywords: ['border', 'border size', 'border none', 'no border'],
        icon: glyph(SquareSplitHorizontalIcon, 'opacity-50'),
        badge: settings.borderSize === 0 ? 'Active' : undefined,
        run: () => useSettingsStore.getState().setBorderSize(0),
      },
      {
        id: 'setting-border-thin',
        title: 'Border Size: Thin',
        keywords: ['border', 'border size', 'border thin', 'thin border'],
        icon: glyph(SquareSplitHorizontalIcon),
        badge: settings.borderSize === 1 ? 'Active' : undefined,
        run: () => useSettingsStore.getState().setBorderSize(1),
      },
      {
        id: 'setting-border-normal',
        title: 'Border Size: Normal',
        keywords: ['border', 'border size', 'border normal', 'normal border'],
        icon: glyph(SquareSplitHorizontalIcon),
        badge: settings.borderSize === 2 ? 'Active' : undefined,
        run: () => useSettingsStore.getState().setBorderSize(2),
      },
      {
        id: 'setting-border-thick',
        title: 'Border Size: Thick',
        keywords: ['border', 'border size', 'border thick', 'thick border'],
        icon: glyph(SquareSplitHorizontalIcon),
        badge: settings.borderSize === 3 ? 'Active' : undefined,
        run: () => useSettingsStore.getState().setBorderSize(3),
      },
    ],
    [settings, theme, setTheme, themeId, customThemes, setThemeId],
  )
}
