# WASM Core (libghostty-vt Wrapper)

## Summary
We build a custom Zig -> WASM wrapper that exposes the Ghostty terminal engine
(`ghostty-vt` Zig API) to JS. We do not rely on the current C API because it
only exposes key/OSC/SGR/paste utilities; the full Terminal + RenderState is in
Zig.

The current wrapper (`wasm/src/terminal.zig`) exports more than the original
prototype baseline: lifecycle, render buffers, scrollback helpers, palette
updates, output draining, link metadata, and kitty image placement buffers.

## Build Strategy
- Use Ghostty's build system to compile the `ghostty-vt` Zig module to WASM.
- Create our own Zig entry module that:
  - imports `ghostty-vt` as a module
  - exports a C ABI for JS
  - uses `export` to expose functions and memory layout

## Core Types
- `Terminal`: maintains state, scrollback, screen, modes, etc.
- `RenderState`: snapshot of terminal state for rendering (rows, cells, colors,
  cursor, highlights/selection).
- `Stream`: parser for VT sequences. We use a custom handler that:
  - updates `Terminal`
  - captures any responses into an output buffer (DSR/DA, etc.)

## Exported ABI (current groups)
All exports use plain integers, pointers, and lengths (C ABI style).

- Lifecycle:
  - `terminal_create`, `terminal_destroy`
- VT IO and viewport:
  - `terminal_write`, `terminal_resize`, `terminal_set_pixel_size`, `terminal_scroll_viewport`
- Rendering refresh and buffer pointers:
  - `terminal_render_update`
  - `terminal_rows`, `terminal_cols`
  - `terminal_cell_*_ptr` pointer family for codepoints, colors, style flags, grapheme offsets, etc.
- Selection/cursor:
  - `terminal_row_selection_*_ptr`, `terminal_cursor_info_ptr`
- Palette/default colors:
  - `terminal_set_default_colors`, `terminal_set_palette`, `terminal_reset_palette`
- Terminal replies:
  - `terminal_output_ptr`, `terminal_output_len`, `terminal_output_consume`
- Links and kitty graphics metadata:
  - `terminal_link_*`
  - `terminal_kitty_placement_*`
- Allocation helpers:
  - `terminal_alloc`, `terminal_free`

## RenderState Marshaling (current)
The main runtime path (`src/wasm/runtime.ts`) reads typed-array pointer exports
for rows/cols and cell-related buffers. For compatibility, the loader also has
fallback logic for older ABI shapes (`info` and `render` kinds), but current
`wasm/src/terminal.zig` exports use the `cells`-style pointer set.

## Stream Handler
We need a handler similar to Ghostty's `termio.StreamHandler` but trimmed for
browser usage:
- Update terminal state for all actions.
- For actions that require a response (device status, attributes, etc.), push
  response bytes into a ring buffer.
- Some actions are delegated to the JS host (e.g., clipboard requests).

## Error Handling
- Every public function returns a small enum error code.
- Use a shared `last_error` buffer for debugging (optional).
