import type { StorageBackend, InstalledExtension, PaneManifest } from '@zem-sh/pane'
import { parseManifest } from '@zem-sh/pane'

/**
 * Server-backed storage: fetches extension data from the zem server API.
 * Caches bundles in the browser's Origin Private File System (OPFS) to avoid
 * re-downloading on every page load.
 *
 * Used by the web app (apps/web) when connecting to a remote server.
 */
export class ServerStorageBackend implements StorageBackend {
  private baseUrl: string
  private cacheRoot: FileSystemDirectoryHandle | null = null

  constructor(baseUrl = '/api/extension') {
    this.baseUrl = baseUrl
  }

  private async getCacheRoot(): Promise<FileSystemDirectoryHandle> {
    if (this.cacheRoot) return this.cacheRoot
    const root = await navigator.storage.getDirectory()
    this.cacheRoot = await root.getDirectoryHandle('zem-extensions', { create: true })
    return this.cacheRoot
  }

  async listExtensions(): Promise<InstalledExtension[]> {
    try {
      const resp = await fetch(this.baseUrl)
      if (!resp.ok) return []
      const json = await resp.json()
      return (json.data ?? []) as InstalledExtension[]
    } catch {
      return []
    }
  }

  async getManifest(extensionId: string): Promise<PaneManifest> {
    // Try cache first
    const cached = await this.readCacheFile(extensionId, 'pane-manifest.toml')
    if (cached) return parseManifest(cached)

    // Fetch from server
    const resp = await fetch(`${this.baseUrl}/${extensionId}/manifest`)
    if (!resp.ok) throw new Error(`Extension "${extensionId}" not found`)
    const json = await resp.json()
    const manifestStr: string = json.data?.manifest ?? ''

    if (!manifestStr) throw new Error(`Empty manifest for "${extensionId}"`)

    // Cache it
    await this.writeCacheFile(extensionId, 'pane-manifest.toml', manifestStr)

    return parseManifest(manifestStr)
  }

  async getFile(extensionId: string, filePath: string): Promise<string> {
    const cleanPath = filePath.replace(/^\.\//, '')

    // Try cache first
    const cached = await this.readCacheFile(extensionId, cleanPath)
    if (cached) return URL.createObjectURL(new Blob([cached], { type: filePath.endsWith('.css') ? 'text/css' : 'application/javascript' }))

    // Fetch from server
    const resp = await fetch(`${this.baseUrl}/${extensionId}/${cleanPath}`)
    if (!resp.ok) throw new Error(`File "${cleanPath}" not found in "${extensionId}"`)
    const text = await resp.text()

    // Cache it
    await this.writeCacheFile(extensionId, cleanPath, text)

    return URL.createObjectURL(new Blob([text], { type: filePath.endsWith('.css') ? 'text/css' : 'application/javascript' }))
  }

  async install(source: string): Promise<InstalledExtension> {
    const resp = await fetch(`${this.baseUrl}/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source }),
    })
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({ error: resp.statusText }))
      throw new Error(err.error?.message ?? `Failed to install: ${resp.statusText}`)
    }
    const json = await resp.json()
    return json.data as InstalledExtension
  }

  async uninstall(extensionId: string): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/${extensionId}`, { method: 'DELETE' })
    if (!resp.ok) throw new Error(`Failed to uninstall "${extensionId}"`)

    // Clear from cache
    try {
      const root = await this.getCacheRoot()
      await root.removeEntry(extensionId, { recursive: true })
    } catch {
      // Cache clear is best-effort
    }
  }

  private async readCacheFile(extId: string, filePath: string): Promise<string | null> {
    try {
      const root = await this.getCacheRoot()
      const extDir = await root.getDirectoryHandle(extId)
      const file = await extDir.getFileHandle(filePath)
      const blob = await file.getFile()
      return await blob.text()
    } catch {
      return null
    }
  }

  private async writeCacheFile(extId: string, filePath: string, content: string): Promise<void> {
    try {
      const root = await this.getCacheRoot()
      const extDir = await root.getDirectoryHandle(extId, { create: true })

      // Create subdirectories if needed
      const parts = filePath.split('/')
      let currentDir = extDir
      for (let i = 0; i < parts.length - 1; i++) {
        currentDir = await currentDir.getDirectoryHandle(parts[i], { create: true })
      }

      const fileName = parts[parts.length - 1]
      const file = await currentDir.getFileHandle(fileName, { create: true })
      const writable = await file.createWritable()
      await writable.write(content)
      await writable.close()
    } catch (err) {
      console.warn(`[ServerStorage] Failed to cache "${extId}/${filePath}":`, err)
    }
  }
}
