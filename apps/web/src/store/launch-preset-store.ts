import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface LaunchPreset {
  id: string
  kind: string
  name: string
  params: Record<string, unknown>
  updatedAt: number
}

interface LaunchPresetStore {
  presets: LaunchPreset[]
  addPreset: (preset: LaunchPreset) => void
  removePreset: (id: string) => void
}

export const useLaunchPresetStore = create<LaunchPresetStore>()(
  persist(
    (set) => ({
      presets: [],

      addPreset: (preset) =>
        set((state) => ({
          presets: [
            ...state.presets.filter(
              (p) => p.kind !== preset.kind || p.id !== preset.id,
            ),
            preset,
          ],
        })),

      removePreset: (id) =>
        set((state) => ({
          presets: state.presets.filter((p) => p.id !== id),
        })),
    }),
    {
      name: 'zem-launch-presets',
      partialize: (state) => ({
        presets: state.presets,
      }),
    },
  ),
)
