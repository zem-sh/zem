/**
 * Pane-local settings persistence.
 *
 * The host keeps an opaque record per pane kind under `config.pane_settings`.
 * A pane descriptor receives its record through `onConfigChange` (see
 * `readPaneSettings`), and panes persist individual keys through the writer the
 * host injects into the extension entry (`setPaneSettings`). Panes own the
 * shape and validation of their record; the host only stores it.
 */

/** Persist one key in a pane kind's opaque settings record. Injected by the host. */
export type PaneSettingsWriter = (kind: string, key: string, value: unknown) => void

/**
 * Extract a pane kind's stored settings from the config snapshot passed to
 * `PaneDescriptor.onConfigChange`. A missing or malformed record reads as an
 * empty object, so callers can merge it over their defaults.
 */
export function readPaneSettings(
  config: Record<string, unknown> | undefined | null,
  kind: string,
): Record<string, unknown> {
  const all = config?.pane_settings
  if (!all || typeof all !== 'object' || Array.isArray(all)) return {}
  const record = (all as Record<string, unknown>)[kind]
  if (!record || typeof record !== 'object' || Array.isArray(record)) return {}
  return record as Record<string, unknown>
}
