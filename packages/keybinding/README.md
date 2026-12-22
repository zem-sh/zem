# @zem-sh/keybinding

Sequence-aware keybinding engine: chords and multi-key sequences, scoped priority, leader keys, bindings a user can rebind at runtime, and conflict detection — with React hooks for the UI.

It is what [zem](https://github.com/zem-sh/zem) and [@zem-sh/pane](https://www.npmjs.com/package/@zem-sh/pane) wire shortcuts through: panes declare bindings with `registerBindings`, the app stamps their id, source and scope, and the registry keeps them.

## Install

```sh
npm install @zem-sh/keybinding
# or
pnpm add @zem-sh/keybinding
```

Like the rest of zem's published packages it ships TypeScript source (`src/`) rather than a compiled bundle, so it needs a toolchain that compiles `.ts` files resolved from `node_modules` — [Vite](https://vite.dev), esbuild, webpack + ts-loader, and so on.

React is an optional peer dependency: the engine runs on its own, and the hooks (`useBinding`, `useRegistrySnapshot`, `useActiveScopes`, `usePendingSequence`) are only there if you want bindings reflected in UI.

## Quick start

```ts
import { KeybindingRegistry, KeybindingEngine, parseSpec } from '@zem-sh/keybinding'

const registry = new KeybindingRegistry()
const engine = new KeybindingEngine(registry, { leader: { keys: parseSpec('<leader>') } })

registry.register({
  id: 'app:go-to-definition',
  scope: 'app',                             // 'zemx' | 'local' | 'pane' | 'app' | 'global'
  keys: parseSpec('g d'),                   // multi-key sequences and '<leader> s' work too
  description: 'Go to definition',
  group: 'Navigation',
  action: () => goToDefinition(),
})

const detach = engine.attach()               // window keydown listener; returns a teardown fn
```

Sequences resolve against a trie per scope, so `g d` is only matched once the second chord arrives and a partial prefix is reported as `partial` rather than swallowing input.

## Rebinding

Overrides live apart from bindings and are applied at dispatch time, so a re-registered binding (pane hot-reload, addon reinstall) keeps the user's key:

```ts
registry.setOverride('app:go-to-definition', parseSpec('g t'))
registry.clearOverride('app:go-to-definition')         // back to the declared default
registry.setOverrides(config.keymap)                   // the whole set, as config hands it over
```

`registry.snapshot()` returns the cached `{ bindings, conflicts, overrides, defaults }` used by `useSyncExternalStore`-style consumers; conflicts are recomputed per scope whenever a binding changes.

## API surface

- **Registry** — `register()`, `unregister()`, `unregisterByPrefix()`, `get()`, `all()`, `scope()`, `peekScope()`, `forgetScope()`, `subscribe()`, `snapshot()`
- **Overrides** — `setOverride()`, `clearOverride()`, `setOverrides()`
- **Engine** — `attach()`, `handle()`, `setActiveScopes()`, `pushScope()` / `popScope()`, `setLeader()`, `setSequenceTimeout()`, `setFocusedPane()`, `suspend()` / `resume()`, `subscribeBuffer()`, `subscribeActiveScopes()`, `subscribeTransientExit()`, `subscribeUnknownSequence()`, `exitTransientModes()`, `pendingBuffer()`, `nextChords()`, `nextBindings()`
- **Chords** — `parseSpec`, `parseChord`, `eventToChord`, `chordEquals`, `seqEquals`, `formatChord`, `formatSeq`, `prettyKey`, `isStandaloneModifier`, `chordToSpec`, `seqToSpec`
- **Conflicts** — `findSequenceConflicts()`, `describeConflicts()` — what a rebind would collide with, including the prefix clashes the engine resolves by waiting
- **React** — `useBinding`, `useRegistrySnapshot`, `useActiveScopes`, `usePendingSequence`, `useFocusedPaneSync`

## Scope priority

`SCOPE_PRIORITY` is `["zemx", "local", "pane", "app", "global"]`: higher scopes are consulted first and swallow the key. `zemx` is a sticky single-key mode that must win even inside inputs, `local` covers text/explorer handlers, `global` only fires when nothing else claims the key. A scope that is not one of these ranks last, so an unrecognised scope can never shadow an app-level mode.

## Keyboard ownership

The engine's listener sits on `window` in the capture phase, so it runs before every pane handler. When it takes a key it calls `preventDefault()` **and** `stopImmediatePropagation()` — `preventDefault` alone is not enough, because panes and terminal handlers are free to ignore `defaultPrevented`. The `keyup` of a consumed key is withheld the same way.

While a mode owns the keyboard — a pending sequence (ZEM) or the active `zemx` scope (ZEMX) — **no** key reaches a pane, including keys that resolve to nothing: `zemx` resolves against its own scope only, so an unbound key can never fall through to a pane's `local:<paneId>` bindings. Outside a mode, unbound keys and plain typing in editable targets pass through untouched.

A pending sequence aborts after `sequenceTimeoutMs` (default 750ms, idle-based, `0` disables) and reports an unknown sequence. Suspend the engine (`suspend()` / `resume()`) whenever a modal or a pane takes over the keyboard.

## Ambiguous prefixes

When one binding's sequence is a strict prefix of another's in the same scope, firing the shorter one immediately would make the longer one unreachable. `ScopeTrie.resolve` reports that case as `ambiguous` instead of `match`, and the engine holds the shorter binding while the buffer stays open and the sequence timeout keeps re-arming:

- typing the longer sequence fires that one, and the held binding never runs;
- letting the timeout expire fires the shorter one (no unknown-sequence flash — it was a real binding);
- a chord that continues nothing fires the shorter one, then that chord is dispatched as a fresh key rather than swallowed;
- Escape, `suspend()` and a focus change drop the held binding without running it.

The held binding's `when` guard is re-checked at fire time, so a guard that went false while waiting suppresses the action. A disabled or `when`-false continuation does not create ambiguity, and `sequenceTimeoutMs: 0` restores immediate firing. `findSequenceConflicts()` reports both prefix directions so a rebind UI can warn before writing an override.

## License

[MIT](./LICENSE) © zem-sh
