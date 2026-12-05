// ─── Launch presets source ────────────────────────────────────────────────────

import { useMemo } from 'react'
import { paneRegistry } from '@zem-sh/pane'
import { createPane } from '@/lib/queries'
import { useLayoutStore } from '@/store/layout-store'
import { useLaunchPresetStore } from '@/store/launch-preset-store'
import { useToast } from '@/components/toast-provider'
import { Layers01Icon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteItem } from '../types'

const launchPane = async (kind: string, params: Record<string, unknown>, name: string) => {
  const state = useLayoutStore.getState()
  const session = state.sessions[state.focusedWs]
  const tab =
    session?.tabs.find((t) => t.id === (session.focusedTabId ?? session.tabs[0]?.id)) ??
    session?.tabs[0]
  if (!session || !tab) return
  const created = await createPane({
    tab_id: tab.id,
    kind,
    name,
    width: 0.5,
    extra: JSON.stringify({ launch: params }),
  })
  useLayoutStore.getState().focusNewPane(session.id, 0, 0, created.id)
}

export function useLaunchPresetsSource(): PaletteItem[] {
  const launchPresets = useLaunchPresetStore((s) => s.presets)
  const { showToast } = useToast()

  return useMemo(
    () =>
      launchPresets.map(
        (preset): PaletteItem => ({
          id: `launch-preset:${preset.id}`,
          title: preset.name,
          description: `Open ${paneRegistry.getTitle(preset.kind)} with saved parameters`,
          keywords: [preset.name, preset.kind, 'preset', 'launch', 'open pane'],
          icon: glyph(paneRegistry.getIcon(preset.kind) ?? Layers01Icon),
          badge: 'Preset',
          run: () => {
            launchPane(preset.kind, preset.params, preset.name).catch(() =>
              showToast({ title: 'Could not open preset', status: 'error' }),
            )
          },
        }),
      ),
    [launchPresets, showToast],
  )
}
