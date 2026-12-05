// ─── Server presets source ────────────────────────────────────────────────────

import { useMemo } from 'react'
import { presetApi } from '@/lib/api'
import { useToast } from '@/components/toast-provider'
import { DatabaseIcon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteItem } from '../types'

export function useServerPresetsSource(presets: string[]): PaletteItem[] {
  const { showToast } = useToast()

  return useMemo(
    () =>
      presets.map(
        (name): PaletteItem => ({
          id: `server-preset:${name}`,
          title: name,
          description: 'Create a session from this server preset',
          keywords: [name, 'preset', 'load'],
          icon: glyph(DatabaseIcon),
          badge: 'Server',
          run: () => {
            presetApi
              .load(name)
              .then(() =>
                showToast({
                  title: 'Preset loaded',
                  description: `Created session from ${name}`,
                  status: 'success',
                }),
              )
              .catch((error) =>
                showToast({
                  title: 'Could not load preset',
                  description: String(error),
                  status: 'error',
                }),
              )
          },
        }),
      ),
    [presets, showToast],
  )
}
