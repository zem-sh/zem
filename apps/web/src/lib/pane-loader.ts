import { paneRegistry } from '@zem-sh/pane'

export interface InstalledPaneInfo {
  packageName: string
  version: string
}

interface InternalPaneInfo extends InstalledPaneInfo {
  module: any
}

const STORAGE_KEY = 'zem-panes'

const installed = new Map<string, InternalPaneInfo>()

/** Persisted pane metadata kept in localStorage so panes survive page reloads. */
export interface PersistedPane {
  packageName: string
  version: string
}

function readPersisted(): PersistedPane[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (parsed?.state?.installedPanes) return parsed.state.installedPanes as PersistedPane[]
    return []
  } catch {
    return []
  }
}

function writePersisted(panes: PersistedPane[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { installedPanes: panes } }))
  } catch {
    // storage full or private browsing — silently ignore
  }
}

/** Get the list of panes that should be reinstalled on next session. */
export function getPersistedPanes(): PersistedPane[] {
  return readPersisted()
}

/** Persist a pane so it will be reinstalled automatically next session. */
export function persistPane(pkg: PersistedPane): void {
  const panes = readPersisted().filter((p) => p.packageName !== pkg.packageName)
  panes.push(pkg)
  writePersisted(panes)
}

/** Remove a pane from the persistence list (uninstall). */
export function removePersistedPane(packageName: string): void {
  writePersisted(readPersisted().filter((p) => p.packageName !== packageName))
}

/**
 * Install a pane from npm via esm.sh CDN.
 * The pane module must export `register()` and `unregister()` functions.
 */
export async function installPane(
  packageName: string,
  version = 'latest',
): Promise<void> {
  if (installed.has(packageName)) {
    throw new Error(`Pane "${packageName}" is already installed`)
  }

  const url = `https://esm.sh/${packageName}@${version}`
  let mod: any

  try {
    mod = await import(/* @vite-ignore */ url)
  } catch (err) {
    throw new Error(
      `Failed to load pane "${packageName}" from CDN: ${err instanceof Error ? err.message : String(err)}`,
    )
  }

  if (typeof mod.register !== 'function') {
    throw new Error(
      `Pane "${packageName}" does not export a register() function. The module must export register() to work with this system.`,
    )
  }

  // Register the pane — this calls paneRegistry.register() via the global bridge.
  // The package name is the extension id, so its pane kinds become ids.
  paneRegistry.registerFromExtension(packageName, mod.register)

  installed.set(packageName, {
    packageName,
    version,
    module: mod,
  })
  persistPane({ packageName, version })
}

/**
 * Uninstall a previously installed pane and remove it from persistence.
 */
export async function uninstallPane(packageName: string): Promise<void> {
  const info = installed.get(packageName)
  if (!info) {
    throw new Error(`Pane "${packageName}" is not installed`)
  }

  if (typeof info.module.unregister === 'function') {
    paneRegistry.registerFromExtension(packageName, info.module.unregister)
  }

  installed.delete(packageName)
  removePersistedPane(packageName)
}

/**
 * Get all currently installed panes (from the current session).
 */
export function getInstalledPanes(): InstalledPaneInfo[] {
  return Array.from(installed.values()).map(({ module: _m, ...rest }) => rest)
}

/**
 * Check if a pane package is currently installed in this session.
 */
export function isPaneInstalled(packageName: string): boolean {
  return installed.has(packageName)
}
