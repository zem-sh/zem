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
  id: 'workspace:go-to-definition',
  scope: 'workspace',                       // 'zemx' | 'local' | 'pane' | 'workspace' | 'global'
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
registry.setOverride('workspace:go-to-definition', parseSpec('g t'))
registry.clearOverride('workspace:go-to-definition')   // back to the declared default
registry.setOverrides(config.keymap)                   // the whole set, as config hands it over
```

`registry.snapshot()` returns the cached `{ bindings, conflicts, overrides, defaults }` used by `useSyncExternalStore`-style consumers; conflicts are recomputed per scope whenever a binding changes.

## API surface

- **Registry** — `register()`, `unregister()`, `unregisterByPrefix()`, `update()`, `toggle()`, `clearScope()`, `get()`, `all()`, `groups()`, `subscribe()`, `snapshot()`
- **Overrides** — `setOverride()`, `clearOverride()`, `clearAllOverrides()`, `setOverrides()`, `defaultKeys()`, `override()`
- **Engine** — `attach()`, `handle()`, `setActiveScopes()`, `pushScope()` / `popScope()`, `setLeader()`, `setFocusedPane()`, `suspend()` / `resume()`, `subscribeBuffer()`, `subscribeActiveScopes()`, `subscribeTransientExit()`, `pendingBuffer()`
- **Chords** — `parseSpec`, `parseChord`, `eventToChord`, `chordEquals`, `seqEquals`, `formatChord`, `formatSeq`, `prettyKey`, `isStandaloneModifier`, `chordToSpec`, `seqToSpec`
- **React** — `useBinding`, `useRegistrySnapshot`, `useActiveScopes`, `usePendingSequence`, `useFocusedPaneSync`

## Scope priority

`SCOPE_PRIORITY` is `["zemx", "local", "pane", "workspace", "global"]`: higher scopes are consulted first and swallow the key. `zemx` is a sticky single-key mode that must win even inside inputs, `local` covers text/explorer handlers, `global` only fires when nothing else claims the key. A binding sets `force: true` to bypass the ordering — use it for things like an Escape that has to close a dialog while a field is focused.

## License

[MIT](./LICENSE) © zem-sh
