// ─── Session tools source ─────────────────────────────────────────────────────

import { useMemo } from 'react'
import { PlayIcon, TerminalIcon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteDeps, type PaletteItem } from '../types'

export function useSessionToolsSource(deps: PaletteDeps): PaletteItem[] {
  return useMemo(
    () => [
      {
        id: 'open-tasks',
        title: 'Run task...',
        description: 'Open task runner',
        keywords: ['tasks', 'run task', 'task runner', 'scripts'],
        icon: glyph(PlayIcon),
        run: () => deps.onOpenTools('tasks'),
      },
      {
        id: 'open-env',
        title: 'Manage env vars',
        description: 'Open environment variables manager',
        keywords: ['env', 'environment variables', 'env vars', 'environment'],
        icon: glyph(TerminalIcon),
        run: () => deps.onOpenTools('env'),
      },
    ],
    [deps],
  )
}
