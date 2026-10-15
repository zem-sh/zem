import { useCallback } from 'react'
import { useToast } from '@/components/toast-provider'
import { LEADER, getKeybindingEngine } from '@/lib/keybinding-init'
import { useKeymapStore } from '@/store/keymap-store'
import { parseSpec, seqKey, type KeySeq } from '@zem-sh/keybinding'

/**
 * Keymap export/import for the settings Keybindings tab.
 *
 * Export downloads the current overrides as JSON. Import validates the whole
 * file before applying any of it, so a malformed file never lands half-applied.
 *
 * Applying goes through the keymap store, not the registry: the store is what
 * persists to config, and `initializeKeybindings` subscribes to it and pushes
 * the overrides into the registry. Writing to both would double-apply.
 */

/** Blob URLs are the existing download mechanism in this codebase (lib/platform.ts). */
function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function parseKeys(spec: string): KeySeq | null {
  try {
    // Use the current leader from the engine
    const engine = getKeybindingEngine()
    const leader = engine ? engine['leader']?.keys ?? LEADER : LEADER
    const keys = parseSpec(spec, { leader, throwOnError: true })
    return keys.length > 0 ? keys : null
  } catch {
    return null
  }
}

export function useKeymapPorting() {
  const { showToast } = useToast()
  const replaceKeymap = useKeymapStore(s => s.replaceKeymap)

  const exportKeymap = useCallback(() => {
    const keymap = useKeymapStore.getState().keymap
    if (Object.keys(keymap).length === 0) {
      showToast({
        title: 'Nothing to export',
        description: 'You have not customized any keybindings yet.',
        status: 'info',
      })
      return
    }
    download('zem-keybindings.json', JSON.stringify(keymap, null, 2))
  }, [showToast])

  const applyImport = useCallback((text: string) => {
    const fail = (description: string) =>
      showToast({ title: 'Import failed', description, status: 'error' })

    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      fail('That file is not valid JSON.')
      return
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      fail('Expected a JSON object mapping binding ids to key specs.')
      return
    }

    // Validate everything up front. Note we do NOT require the binding to be
    // registered: panes install asynchronously, and the registry deliberately
    // holds overrides for ids that register later.
    const next: Record<string, string> = {}
    const seen = new Map<string, string>()
    let dropped = 0
    for (const [id, spec] of Object.entries(parsed)) {
      if (typeof spec !== 'string') { dropped++; continue }
      const keys = parseKeys(spec)
      if (!keys) { dropped++; continue }
      // Compare canonical sequences, not raw strings: "cmd+shift+[" and "cmd+{"
      // are different text for the same chord.
      const canonical = seqKey(keys)
      const prior = seen.get(canonical)
      if (prior) {
        fail(`"${id}" and "${prior}" are both bound to ${spec}.`)
        return
      }
      seen.set(canonical, id)
      next[id] = spec
    }

    const applied = Object.keys(next).length
    if (applied === 0) {
      fail('No valid keybindings were found in that file.')
      return
    }

    replaceKeymap(next)
    showToast({
      title: 'Keymap imported',
      description: dropped > 0
        ? `Applied ${applied} keybinding${applied === 1 ? '' : 's'}, skipped ${dropped} invalid.`
        : `Applied ${applied} keybinding${applied === 1 ? '' : 's'}.`,
      status: 'success',
    })
  }, [replaceKeymap, showToast])

  const importKeymap = useCallback(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'application/json,.json'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return
      void file.text().then(applyImport).catch(() => {
        showToast({ title: 'Import failed', description: 'Could not read that file.', status: 'error' })
      })
    }
    input.click()
  }, [applyImport, showToast])

  return { exportKeymap, importKeymap }
}
