import type { StorageBackend, InstalledExtension, PaneManifest } from '@zem-sh/pane'
import { parseManifest } from '@zem-sh/pane'

/**
 * Filesystem-backed storage: reads and writes pane packages directly from
 * the local filesystem (~/.zem/extensions/).
 *
 * Used by the Tauri desktop app (apps/tauri). Requires Tauri's `invoke` API
 * for filesystem access. Falls back gracefully when not in Tauri.
 */
export class FsStorageBackend implements StorageBackend {
  private basePath: string

  constructor(basePath = '.zem/extensions') {
    this.basePath = basePath
  }

  /**
   * Get the full path by resolving against the home directory.
   * In Tauri, this is handled by Rust commands. In browser fallback,
   * we prefix with the home dir.
   */
  private resolveDir(): string {
    if (this.basePath.startsWith('~')) {
      // Tauri's path API can resolve this
      return this.basePath
    }
    return `~/${this.basePath}`
  }

  async listExtensions(): Promise<InstalledExtension[]> {
    try {
      // Use Tauri's invoke to list the extensions directory
      const result = await this.tauriInvoke<InstalledExtension[]>('list_extensions')
      return result
    } catch {
      return []
    }
  }

  async getManifest(extensionId: string): Promise<PaneManifest> {
    try {
      const manifestStr = await this.tauriInvoke<string>('read_extension_file', {
        extensionId,
        filePath: 'pane-manifest.toml',
      })
      return parseManifest(manifestStr)
    } catch (err) {
      throw new Error(`Failed to read manifest for "${extensionId}": ${err}`)
    }
  }

  async getFile(extensionId: string, filePath: string): Promise<string> {
    try {
      const content = await this.tauriInvoke<string>('read_extension_file', {
        extensionId,
        filePath: filePath.replace(/^\.\//, ''),
      })

      // Return as a blob URL so it can be imported as an ES module
      const mimeType = filePath.endsWith('.css') ? 'text/css' : 'application/javascript'
      return URL.createObjectURL(new Blob([content], { type: mimeType }))
    } catch (err) {
      throw new Error(`Failed to read "${filePath}" from "${extensionId}": ${err}`)
    }
  }

  async install(source: string): Promise<InstalledExtension> {
    try {
      return await this.tauriInvoke<InstalledExtension>('install_extension', { source })
    } catch (err) {
      throw new Error(`Failed to install extension: ${err}`)
    }
  }

  async uninstall(extensionId: string): Promise<void> {
    try {
      await this.tauriInvoke<void>('uninstall_extension', { extensionId })
    } catch (err) {
      throw new Error(`Failed to uninstall "${extensionId}": ${err}`)
    }
  }

  /**
   * Call a Tauri command. Falls back to a stub if not running in Tauri.
   * In production, the Tauri app always has these commands registered.
   */
  private async tauriInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    // Dynamic import so the web app doesn't bundle Tauri APIs
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<T>(command, args)
  }
}
