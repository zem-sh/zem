# @zem-sh/pane

The pane plugin system: a registry of pane kinds, the React provider that owns pane focus, per-pane metadata, and the settings / launch schema types that drive zem's dialogs. It is the contract between a host app and every pane that can appear in a workspace.

Used by [zem](https://github.com/zem-sh/zem) — built-in panes (terminal, explorer, editor, stats, …) and installed extensions are both described with these types.

## Install

```sh
npm install @zem-sh/pane
# or
pnpm add @zem-sh/pane
```

Like the rest of zem's published packages it ships TypeScript source (`src/`) rather than a compiled bundle, so it needs a toolchain that compiles `.ts` files resolved from `node_modules` — [Vite](https://vite.dev), esbuild, webpack + ts-loader, and so on.

`react` is a peer dependency (`^19.1.0`). The components a pane renders — `Button`, `Input`, `Icon`, `PaneHeader`, `PaneScrollArea`, menus, dialogs — come from [`@zem-sh/ui`](../ui), not from this package: this one is the registry/contract, that one is the design system.

## One instance per host

The host owns the registries; panes must not carry their own copy. Extensions externalize `react` and this package and import them at runtime, so every pane shares the host's single registry — in zem that goes through the host's import map (`/vendor/zem-pane.js` in prod, Vite's optimized deps in dev), with the same shape mirrored on `window.__zemPaneRegistry` for CDN-loaded bundles.

## Quick start

```tsx
import { PaneProvider, paneRegistry, usePane, type PaneComponentProps } from '@zem-sh/pane'
import { parseSpec } from '@zem-sh/keybinding'

// The registry is server-authoritative: a kind only sticks once the host has
// declared it, so panes the server cannot create are never advertised.
paneRegistry.setServerKinds(['kanban'])

paneRegistry.register({
  kind: 'kanban',
  title: 'Kanban',
  icon: Kanban01Icon,                                 // a Hugeicons glyph (@hugeicons/core-free-icons)
  component: Kanban,                                 // PaneComponentProps => ReactNode
  registerBindings: () => [
    { keys: parseSpec('g k'), description: 'New board', action: () => openKanban() },
  ],
})
```

A pane component gets its focus behaviour from `usePane`, which returns a `rootRef` to attach to the pane's root element:

```tsx
function Kanban({ paneId, isFocused }: PaneComponentProps) {
  const { rootRef } = usePane(paneId, isFocused)
  return <div ref={rootRef}>…</div>
}
```

The host wraps its panes in `<PaneProvider>`; focus is logical and DOM focus is kept in sync (retried across frames so async-mounted targets — a terminal canvas, a CodeMirror editor — still receive it).

## API surface

- **Registries** — `paneRegistry` (`register`, `unregister`, `get`, `getAll`, `getTitle`, `getIcon`, `defaultKind`, `setServerKinds`, `subscribe`), `paneRendererRegistry` (renderers for installed extensions), `paneMetaRegistry` (per-pane live metadata, e.g. the terminal's cwd)
- **React** — `PaneProvider`, `usePaneContext`, `usePane`, `PaneViewRenderer`
- **Extension authoring** — `defineExtension`, `definePane`, `createExtensionHost`, `useExtensionHost`, and live host services (`host.query` / `mutate`, `host.saveSetting`, `host.token`, `host.tunnelApi`, …)
- **Extensions** — `parseManifest`, `StorageBackend` / `InstalledExtension` (the host implements storage: filesystem for a desktop shell, server API + OPFS for the web app)
- **Types** — `PaneDescriptor`, `PaneComponentProps`, `PaneAppTheme`, `PaneContextMenuAction`, `PaneBinding` (a `Binding` minus the ids the app stamps), `PaneSettings*`, `PaneLaunch*`, `ExtensionManifest`, `PaneRendererDescriptor`

Settings and launch schemas are plain data (`PaneSettingsSchema`, `PaneLaunchSchema`) so the host renders the dialogs; the pane only supplies fields and their `onChange` handlers.

## License

[MIT](./LICENSE) © zem-sh
