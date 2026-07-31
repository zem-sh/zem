import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface InstalledPaneConfig {
  packageName: string
  version: string
}

interface PaneStore {
  installedPanes: InstalledPaneConfig[]
  addInstalledPane: (config: InstalledPaneConfig) => void
  removeInstalledPane: (packageName: string) => void
  setInstalledPanes: (panes: InstalledPaneConfig[]) => void
}

export const usePaneStore = create<PaneStore>()(
  persist(
    (set) => ({
      installedPanes: [],

      addInstalledPane: (config) =>
        set((state) => ({
          installedPanes: [
            ...state.installedPanes.filter(
              (p) => p.packageName !== config.packageName,
            ),
            config,
          ],
        })),

      removeInstalledPane: (packageName) =>
        set((state) => ({
          installedPanes: state.installedPanes.filter(
            (p) => p.packageName !== packageName,
          ),
        })),

      setInstalledPanes: (panes) => set({ installedPanes: panes }),
    }),
    {
      name: 'zem-panes',
      partialize: (state) => ({
        installedPanes: state.installedPanes,
      }),
    },
  ),
)
