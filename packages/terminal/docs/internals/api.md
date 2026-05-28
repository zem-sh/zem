# API Surface Map

This page documents the current module boundaries.

## Stable entry point

Use `terminal` unless you explicitly need lower-level control.

```ts
import { Terminal, createTerminal } from "terminal";
```

Primary exports:
- `Terminal`
- `createTerminal(options)`
- Theme helpers: `getBuiltinTheme`, `parseGhosttyTheme`, `listBuiltinThemeNames`, ...
- Font source types: `TerminalFontSource`, `TerminalFontPreset`, ...

## Advanced subpath exports

These are available for specialized integrations.

- `terminal/internal`
  - broad internal barrel exposing most implementation modules (surface/runtime/renderer/input/pty/etc.)
- `terminal/xterm`
  - xterm-style compatibility `Terminal` wrapper for migration

Published package exports are currently:
- `terminal`
- `terminal/internal`
- `terminal/xterm`

## Compatibility expectations

- `terminal` (root entry) is the primary API and should change the slowest.
- `terminal/xterm` is a migration-oriented compatibility shim.
- `terminal/internal` is intentionally internal and least stable.

## Design intent

- Keep common app integration ergonomic through `new Terminal({ root })`.
- Keep pane, tab, and tile layout outside the terminal package.
- Keep low-level control possible through subpath modules.
- Avoid forcing users to wire canvas/IME/PTY primitives for common cases.
