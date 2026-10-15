import { paneRendererRegistry, paneRegistry, parseManifest } from '@zem-sh/pane'
import type { StorageBackend, PaneRendererDescriptor } from '@zem-sh/pane'

/**
 * Called once at app boot. This is the central function that:
 * 1. Registers built-in renderers (bundled with the app)
 * 2. Loads installed extensions from the storage backend
 * 3. Registers renderers for each extension's pane kinds
 *
 * The storage backend is injected by the platform (Tauri or Web).
 */
export async function bootstrapApp(storage: StorageBackend): Promise<void> {
  // 1. Built-in renderers — always available, no disk/network needed
  registerBuiltinRenderers()

  // 2. Load extensions from storage (platform-specific)
  // In the web app, extensions are loaded via pane-setup.ts which calls
  // the /api/extension server endpoints directly. In Tauri, this uses
  // the filesystem backend.
  try {
    const extensions = await storage.listExtensions()
    for (const ext of extensions) {
      try {
        const manifest = await storage.getManifest(ext.id)
        for (const pane of manifest.pane) {
          const entryUrl = await storage.getFile(ext.id, pane.entry)
          const styleUrl = pane.style
            ? await storage.getFile(ext.id, pane.style).catch(() => null)
            : null

          const descriptor: PaneRendererDescriptor = {
            kind: pane.kind,
            title: pane.title,
            icon: pane.icon,
            description: pane.description,
            component: () => import(/* @vite-ignore */ entryUrl),
            styleUrl: styleUrl ?? undefined,
          }

          paneRendererRegistry.register(descriptor)
        }
      } catch (err) {
        console.warn(`[base-app] Failed to load extension "${ext.id}":`, err)
      }
    }
  } catch (err) {
    console.warn('[base-app] Failed to list extensions:', err)
  }

  // 3. Subscribe to renderer changes — when a new renderer is registered,
  //    attempt to register it with the server pane catalog as well
  paneRendererRegistry.subscribe(() => {
    const serverKinds = paneRegistry.getServerKinds()
    if (!serverKinds) return

    for (const renderer of paneRendererRegistry.getAll()) {
      if (serverKinds.includes(renderer.kind) && !paneRegistry.get(renderer.kind)) {
        paneRegistry.register({
          kind: renderer.kind,
          title: renderer.title,
          icon: () => null, // icon resolved from string at display time
          description: renderer.description,
          lazyComponent: renderer.component,
          settingsSchema: renderer.settingsSchema,
          launchSchema: renderer.launchSchema,
          contextMenuActions: renderer.contextMenuActions,
          registerBindings: renderer.registerBindings,
          serialize: renderer.serialize,
          deserialize: renderer.deserialize,
        })
      }
    }
  })
}

/**
 * Register built-in pane renderers. These are bundled with the app and always
 * available. Each built-in pane package should export a PaneRendererDescriptor
 * (or array of descriptors) that we import here.
 *
 * This function is called automatically by bootstrapApp(). It can also be
 * called independently if the app needs to register built-in panes before
 * the storage backend is ready.
 */
export function registerBuiltinRenderers(): void {
  // Built-in panes are registered by the app entry point (apps/web or apps/tauri)
  // via direct imports of pane packages. This function exists as a hook for
  // that registration to happen at the right point in the bootstrap sequence.
  //
  // Each app entry point should:
  //   import { renderer as terminalRenderer } from '@zem/terminal-pane'
  //   import { renderer as explorerRenderer } from '@zem/explorer-pane'
  //   // etc.
  //   paneRendererRegistry.register(terminalRenderer)
  //   paneRendererRegistry.register(explorerRenderer)
}
