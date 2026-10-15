# @zem-sh/keyboard

Keyboard input encoding shared by zem's terminal stack: turning DOM key events into the byte
sequences a PTY expects, with support for the kitty keyboard protocol and `beforeinput`
composition input. It also carries the shortcut types and the small `Kbd` component used by the
keybinding UI.

This package is the source of truth for the terminal keymap; [@zem-sh/terminal](https://www.npmjs.com/package/@zem-sh/terminal)
depends on it.

## Install

```sh
npm install @zem-sh/keyboard
# or
pnpm add @zem-sh/keyboard
```

Like the rest of zem's published packages, it ships TypeScript source (`src/`) rather than a
compiled bundle, so it needs a toolchain that compiles `.ts` files resolved from `node_modules`
(Vite, esbuild, webpack + ts-loader, …).

## Usage

```ts
import { encodeKeyEvent, encodeBeforeInput, mapKeyForPty, sequences } from '@zem-sh/keyboard'

// A keydown event → the sequence to write to the PTY.
// kittyFlags is the negotiated kitty keyboard protocol flag set (0 = legacy encoding).
const bytes = encodeKeyEvent(event, { enableCtrlCombos: true }, 0)

// IME / composition input → the text to send.
const text = encodeBeforeInput(inputEvent)

// Normalise a sequence for the PTY (application cursor keys, etc.).
const mapped = mapKeyForPty(bytes)
```

`sequences` holds the named escape sequences the encoder builds on.

## Exports

| Entry | Contents |
| --- | --- |
| `@zem-sh/keyboard` | `encodeKeyEvent`, `encodeBeforeInput`, `mapKeyForPty`, `sequences`, and the `InputHandlerConfig` type |
| `@zem-sh/keyboard/kbd` | `Kbd` and `KbdGroup` — styled `<kbd>` elements (Tailwind utility classes, so your app must have Tailwind configured). React is an optional peer dependency, only needed if you import this subpath. |

## License

[MIT](./LICENSE) © zem-sh
