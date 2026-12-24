import type { ComponentType } from 'react'

export interface LayoutRendererProps {
  tabId: number
}

export type LayoutRenderer = ComponentType<LayoutRendererProps>

const renderers = new Map<string, LayoutRenderer>()
const listeners = new Set<() => void>()
let version = 0

function emit() {
  version += 1
  listeners.forEach(fn => fn())
}

/** Client layout renderers, keyed by engine id (`tiling`, `com.example.wm:i3`). */
export const layoutRegistry = {
  register(id: string, renderer: LayoutRenderer) {
    renderers.set(id, renderer)
    emit()
  },
  unregister(id: string) {
    renderers.delete(id)
    emit()
  },
  get(id: string): LayoutRenderer | undefined {
    return renderers.get(id)
  },
  subscribe(fn: () => void) {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  },
  version() {
    return version
  },
}
