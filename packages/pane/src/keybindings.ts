/**
 * The host's keybinding reference, opened for one pane.
 *
 * A pane registers its own keys into a private `local:<paneId>` scope, which
 * only the host can see — and only the host should render them, since a pane
 * bundle has neither the app's keybinding registry nor its dialog. A pane asks
 * for the dialog with {@link openPaneKeybindings}; the host listens for
 * {@link PANE_KEYBINDINGS_EVENT} and opens its own reference scoped to that
 * pane's bindings.
 */

/** Window event carrying `{ detail: { paneId } }`. */
export const PANE_KEYBINDINGS_EVENT = 'pane:open-keybindings'

/** Ask the host to open its keybinding reference scoped to `paneId`. */
export function openPaneKeybindings(paneId: number): void {
  window.dispatchEvent(new CustomEvent(PANE_KEYBINDINGS_EVENT, { detail: { paneId } }))
}
