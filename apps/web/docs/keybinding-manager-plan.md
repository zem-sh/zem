# Universal Keybinding Manager — Investigation & Build Plan

## 1. Current state (investigation)

### `@zem/keyboard` package (`packages/keyboard/src`)
Terminal keymap encoder only. Exports `encodeKeyEvent`, `sequences`, `mapKeyForPty`
(kitty / normalization / before-input / control). Plus a presentational `<Kbd>`.
**Not** an app keybinding manager. Leave it alone for terminal/PTY work.

### `apps/web/src/lib/shortcuts.ts` — the ad-hoc system today
- `Shortcut` interface with hand-written per-binding `match: (e: KeyboardEvent) => boolean`.
- Static module-level arrays: `globalShortcuts`, `layoutShortcuts`, hardcoded
  `explorerShortcuts` (display-only stubs, action `() => {}`).
- `getPaneShortcuts()` re-reads `paneRegistry` descriptors.
- Actions reach deps through a manual DI pattern: module-level `_toggleOverview`
  setters populated by `registerGlobalActions()` in `__root.tsx`.

### Dispatchers (more than one competing keydown listener)
- `routes/__root.tsx` → handles `globalShortcuts`, and **re-implements `⌘O` before the loop**
  (latent ordering bug).
- `components/tiling/tiling-layout.tsx` → separate listener for `layoutShortcuts` + `getPaneShortcuts()`.
- Explorer shortcuts are display-only stubs; real handling lives in a separate hook.
- Sidebar `⌘B` is not registered anywhere — patched by hand in `lib/keybindings.ts`.

### Settings / help
- `lib/keybindings.ts` → `getKeybindingGroups()` aggregates + hand-appends `⌘B`.
- `components/dialog/settings/keybindings.tsx` and `components/keybindings-help.tsx`
  are **read-only display**. No capture, no conflict detection, no save.

### Pane plug-in contract (`packages/pane/src/types.ts`)
- `PaneKeyboardShortcut { key, meta?, shift?, description, action }`.
- `PaneDescriptor.registerKeyboardShortcuts?: () => PaneKeyboardShortcut[]`.
- Single-stroke only; no sequences.

### Problems summary
1. No leader-key / chord / multi-key-sequence support — every binding is a single
   keystroke with optional meta/shift.
2. Multiple competing `keydown` listeners → ordering bugs and event swallowing issues.
3. Static `const` arrays — cannot add/remove/rebind at runtime.
4. No user customization, no conflict detection, no persistence.
5. Match logic duplicated and inconsistent (`exact`/`regex` helpers vs manual
   `metaKey/shiftKey` re-test vs hand-pattern `e.key === ?`).
6. Shifted-symbol (`?`,`{`,`:`) vs base char special-cased per binding.
7. Display layer derives from a hand-maintained aggregator.

---

## 2. Goals for the new manager

1. **Single source of truth & pipeline** — one global `keydown` listener feeding a
   normalized `KeyChord` into a ranked matcher.
2. **Sequence-aware** — (a) single stroke, (b) **leader-key chords** (`<leader> s`),
   (c) **multi-key sequences** (`gg`, `g t`), like Vim. Trie of keystrokes + typing
   timeout (default 750 ms, configurable).
3. **Dynamic registry** — bindings keyed by id; `add / remove / update / enable /
   disable` at runtime. Panes, addons, and user overrides share one API.
4. **Declarative key spec** — a binding declares `keys: KeyChord[]`; the manager owns
   match normalization. The hand-maintained `match:` predicate disappears.
5. **Scopes / contexts** — `global` > `workspace` (tiling) > `pane` (focused pane) >
   `local` (text input / explorer). Active scopes evaluated per keydown; higher
   priority scope swallows the event. Solves `explorer j` vs `layout ⌘j` cleanly.
6. **User rebinding + persistence** — settings tab becomes editable: capture-mode
   records keystrokes, conflict detection warns, persists to a `keymap` slice of
   `ZemConfig`.
7. **Conflict detection** — within a scope, two bindings can't collide; across scopes,
   override is intentional by priority. Dry-run lint surfaces shadowed bindings.
8. **Cross-platform normalization** — `meta`/`ctrl` collapse, AltGr / dead keys, `⌘`
   display vs `Ctrl` display on non-mac.
9. **Auto-generated help/docs** — `KeybindingsHelp` and settings tab read the live
   registry; no hand-maintained `getKeybindingGroups()`.

---

## 3. Core type design (sketch)

```ts
export type Scope = 'global' | 'workspace' | 'pane' | 'local'

export interface KeyChord {
  key: string            // normalized lower-case key, e.g. 's', 'escape', ' '
  ctrl?: boolean
  meta?: boolean         // ⌘ on mac, super on linux
  alt?: boolean
  shift?: boolean
}

// A binding is an ordered sequence of chords:
//   length 1   => single stroke (e.g. [{meta:true, key:'o'}])
//   length >1  => chord sequence (e.g. [{key:' '}, {key:'s'}] for <leader> s)
export type KeySeq = KeyChord[]

export interface BindingContext {
  event: KeyboardEvent
  scope: Scope
  focusedPaneId: number | null
}

export interface Binding {
  id: string                      // 'global:toggle-overview'
  scope: Scope
  keys: KeySeq
  description: string
  group: string
  action: (ctx: BindingContext) => void
  when?: (ctx: BindingContext) => boolean   // dynamic enable/disable predicate
  enabled?: boolean
  source?: 'builtin' | 'pane' | 'addon' | 'user'
  // internal: registry gives back an unsubscribe handle
}
```

Spec-string parser accepts:
- `"cmd+s"` / `"ctrl+s"` / `"alt+s"` / `"shift+s"`
- `"<leader> s"`  (leader expanded from config)
- sequences joined with spaces: `"g g"`, `"<leader> w"`, `"g t"`

---

## 4. Build phases

### Phase 0 — create the core package
New package `packages/keybinding` (keep `@zem/keyboard` for PTY-only concerns).
- `src/keystroke.ts` — `eventToChord(e)`, `parseSpec(str)`, `chordEquals(a,b)`,
  `formatChord(chord)` for display (platform-aware ⌘/Ctrl).
- `src/trie.ts` — sequence trie keyed by `KeySeq`; resolve returns
  `Binding | 'partial' | 'none'`. Timeout-aware walker.
- `src/registry.ts` — in-memory store with `register/unregister(scope,id)/update/
  toggle`, scope buckets, subscribe API (zustand). Emits conflict warnings on
  collisions within a scope. Snapshot + overlay layering (builtin → pane → addon → user).
- `src/engine.ts` — owns the **single** `keydown`/`keyup` global listener.
  Maintains chord buffer + timeout, asks registry to resolve in scope-priority order,
  calls the action with `BindingContext`. Auto-disables non-global scopes while
  `e.target` is an editable input (`INPUT`/`TEXTAREA`/`[contenteditable]`).
- `src/leader.ts` — configurable leader (default `Space` for normal-mode contexts,
  `g` for vim-style); idle reset + cancel on Escape.
- `src/index.ts` — public API + React hooks: `useBinding(binding)`,
  `useScope(scope, active: boolean)`, `useRegistrySnapshot()`.

### Phase 1 — migrate
- Convert each entry in `globalShortcuts` / `layoutShortcuts` / `explorerShortcuts`
  into a `Binding` with a spec; remove the per-`Shortcut` `match` fns.
- Replace the two `keydown` listeners (`__root.tsx`, `tiling-layout.tsx`) with a
  single `engine.attach()` call made once in `AppProviders` / `__root.tsx`.
- Replace the module-level DI setters (`_toggleOverview` etc.) with actions pulled
  directly from zustand stores inside the action closures (or via `useBinding`).
- Keep the manual `⌘B` patch out by registering it properly as `sidebar:toggle`.

### Phase 2 — scopes wiring
- Layout component activates the `workspace` scope while mounted.
- Focused pane activates the `pane` scope and feeds `paneRegistry.get(kind)
  .registerKeyboardShortcuts()` (migrated to `registerBindings(ctx)`) into registry.
- Explorer activates `local` scope.
- `engine` computes the active scope stack per keydown.

### Phase 3 — user rebinding & persistence
- Add `keymap` to `ZemConfig` (`general.keymap?: Record<bindingId, KeySeqSpec>`).
- Settings → Keybindings tab becomes editable:
  - click a row → keystroke-capture modal records a `KeySeq`.
  - live conflict detection against the active registry + user overrides.
  - reset to default, export/import JSON.
- `engine` applies the user overlay on top of builtin descriptors at resolve time.

### Phase 4 — panes & addons as dynamic citizens
- `PaneDescriptor.registerKeyboardShortcuts` upgraded/merged to
  `registerBindings?: (ctx) => Binding[]` returning full `Binding` objects (scope
  forced to `'pane'`, ids prefixed with `pane:<kind>:`).
- Addons get a `[[keybinding]]` manifest section (manifest.toml) loaded into the
  registry with `source: 'addon'`. Hot-reload of addons calls
  `registry.unregisterSource('addon:<id>')`.

### Phase 5 — polish
- `KeybindingsHelp` reads the live registry snapshot, filters by active scopes,
  groups dynamically.
- Chord affordance UI ("⌘K then ⌘S") + on-screen pending-sequence indicator.
- Optional telemetry for unrecognized leader sequences → suggest rebinding.
- Conflict lint CI step exporting the registry snapshot to a JSON for review.

---

## 5. Risk / migration notes

- Keep the old `match` API as a deprecated bridge during Phase 1 so panes don't
  break: `registry.registerFromLegacy(shortcut)` converts a `Shortcut` to a
  `Binding` using its existing `match` as the `when`.
- Single-listener rollout must preserve the existing `e.defaultPrevented` shield:
  bindings should still call `e.preventDefault()` only after a successful match.
- Scope-priority semantics must keep `global` commands (`⌘,`, `⌘P`, `⌘1..9`) working
  even while a pane is focused — verify with the existing `__root.tsx` shortcuts.
- The `@zem/keyboard` package stays dedicated to terminal/PTY encoding; do not
  conflate app bindings with PTY sequences.
