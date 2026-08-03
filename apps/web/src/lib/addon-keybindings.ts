import { getQueryClient } from '@/lib/queries'
import { useLayoutStore } from '@/store/layout-store'
import { addonApi, commandApi } from './api'
import type { AddonManifestKeybinding } from './api/types'
import { parseSpec, type Binding, type KeyChord, type KeybindingRegistry } from '@zem/keybinding'

/**
 * Addon-declared keybindings.
 *
 * An addon can ship a `[[keybinding]]` section in its manifest.toml, declaring a
 * shortcut (spec string) that runs one of its commands. This module reads those
 * declarations off the server and registers them in the keybinding registry as
 * `source: 'addon'` bindings — the same citizen model as pane bindings.
 *
 * Sync strategy: addons install/uninstall/update through the server, and the app
 * reflects that by invalidating the `['addons']` react-query cache. We subscribe
 * to that cache and re-pull every addon's manifest whenever it changes, so a
 * newly installed addon's shortcuts appear (and a removed one's disappear)
 * without a reload.
 */

export interface AddonKeybindingDef extends AddonManifestKeybinding {}

const ADDON_PREFIX = 'addon:'

/** While the overview is open it owns the keyboard, like every workspace binding. */
const overviewClosed = () => !useLayoutStore.getState().overviewOpen

/** Short key: "com.zem.stats" → "stats", used to make ids stable and readable. */
function shortKey(addonId: string): string {
  return addonId.split('.').pop() ?? addonId
}

/** Is `scope` one the keybinding engine understands? Defaults to workspace. */
function validScope(scope: string): Binding['scope'] {
  return scope === 'global' || scope === 'workspace' || scope === 'pane' || scope === 'local'
    ? scope
    : 'workspace'
}

function bindingFor(
  addonId: string,
  def: AddonKeybindingDef,
  leader: KeyChord[],
): Binding | null {
  let keys: ReturnType<typeof parseSpec>
  try {
    keys = parseSpec(def.keys, { leader, throwOnError: true })
  } catch {
    console.warn(`Ignoring invalid keybinding spec for ${addonId} "${def.id}": ${JSON.stringify(def.keys)}`)
    return null
  }
  if (keys.length === 0) return null

  return {
    id: `${ADDON_PREFIX}${shortKey(addonId)}:${def.id}`,
    scope: validScope(def.scope),
    keys,
    description: def.description || `${def.command} (${addonId})`,
    group: def.group || addonId,
    source: 'addon',
    when: overviewClosed,
    action: () => {
      commandApi.run(def.command, {
        addon: addonId,
        pane: def.pane || undefined,
      }).catch(err => {
        console.error(`[keybinding] addon command failed for ${addonId} "${def.id}"`, err)
      })
    },
  }
}

/** Fetch every addon manifest and register its declared keybindings. */
export async function syncAddonBindings(engine: KeybindingEngineLike, leader: KeyChord[]): Promise<void> {
  let metas: { id: string }[]
  try {
    metas = await addonApi.listInstalled()
  } catch {
    return
  }

  const bindings: Binding[] = []
  await Promise.allSettled(metas.map(async (meta) => {
    try {
      const manifest = await addonApi.getManifest(meta.id)
      for (const def of manifest.keybindings ?? []) {
        const b = bindingFor(meta.id, def, leader)
        if (b) bindings.push(b)
      }
    } catch {
      // A manifest failing to load must not take down the rest
    }
  }))

  engine.registry.unregisterByPrefix(ADDON_PREFIX)
  for (const b of bindings) engine.registry.register(b)
}

/** Subscribe to the addon list query so install/uninstall/update re-syncs. */
export function setupAddonKeybindingSync(engine: KeybindingEngineLike, leader: KeyChord[]): () => void {
  const qc = getQueryClient()
  if (!qc) return () => {}

  const unsubscribe = qc.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && event.query.queryKey[0] === 'addons') {
      void syncAddonBindings(engine, leader)
    }
  })
  void syncAddonBindings(engine, leader)
  return unsubscribe
}

// The engine type is imported as a value by keybinding-init; to keep this module
// import-light and avoid a cycle, we only need the pieces we touch.
export interface KeybindingEngineLike {
  registry: KeybindingRegistry
}

export type { KeyChord } from '@zem/keybinding'

