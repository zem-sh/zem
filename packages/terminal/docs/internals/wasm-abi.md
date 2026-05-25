# WASM ABI and Memory Layout (Prototype)

This prototype exposes **separate flat arrays** instead of a packed render
buffer. The goal is to keep the WASM side simple while we iterate on the
renderer.

## Core Exports
- `terminal_create(cols, rows, max_scrollback) -> handle`
- `terminal_destroy(handle)`
- `terminal_write(handle, ptr, len) -> error`
- `terminal_resize(handle, cols, rows) -> error`
- `terminal_set_pixel_size(handle, width_px, height_px) -> error`
- `terminal_render_update(handle) -> error`
- `terminal_rows(handle) -> u32`
- `terminal_cols(handle) -> u32`

## Cell Arrays (length = rows * cols)
- `terminal_cell_codepoints_ptr(handle) -> ptr` (u32 codepoint)
- `terminal_cell_fg_rgba_ptr(handle) -> ptr` (u32 RGBA)
- `terminal_cell_bg_rgba_ptr(handle) -> ptr` (u32 RGBA)
- `terminal_cell_ul_rgba_ptr(handle) -> ptr` (u32 RGBA)
- `terminal_cell_underline_styles_ptr(handle) -> ptr` (u8 underline style)
- `terminal_cell_grapheme_offsets_ptr(handle) -> ptr` (u32 grapheme offset)
- `terminal_cell_grapheme_lengths_ptr(handle) -> ptr` (u32 grapheme length)
- `terminal_cells_len(handle) -> u32`

### Additional cell metadata (optional)
- `terminal_cell_content_tags_ptr(handle) -> ptr` (u8 content tag)
- `terminal_cell_wide_ptr(handle) -> ptr` (u8 wide flags)
- `terminal_cell_flags_ptr(handle) -> ptr` (u16 flags)
- `terminal_cell_style_flags_ptr(handle) -> ptr` (u16 style flags)
- `terminal_cell_link_ids_ptr(handle) -> ptr` (u32 link id index)

RGBA packing is `0xRRGGBBAA`.

## Grapheme Buffer
- `terminal_grapheme_buffer_ptr(handle) -> ptr` (u32 codepoints)
- `terminal_grapheme_buffer_len(handle) -> u32`

Each cell uses `g_offset` + `g_len` to reference extra codepoints beyond the
cell’s base codepoint.

## Selection (length = rows)
- `terminal_row_selection_start_ptr(handle) -> ptr` (i16)
- `terminal_row_selection_end_ptr(handle) -> ptr` (i16)

A value of `-1` means no selection on that row.

## Cursor
- `terminal_cursor_info_ptr(handle) -> ptr` (16-byte struct)

Layout: `u16 row`, `u16 col`, `u8 visible`, `u8 style`, `u8 blinking`,
`u8 wide_tail`, `u32 color_rgba`, `u32 reserved`.

## Allocation Helpers
- `terminal_alloc(len) -> ptr`
- `terminal_free(ptr, len)`

## Additional runtime exports used today
- Viewport/scrollbar:
  - `terminal_scroll_viewport`
  - `terminal_scrollbar_total`
  - `terminal_scrollbar_offset`
  - `terminal_scrollbar_len`
- Terminal output drain:
  - `terminal_output_ptr`
  - `terminal_output_len`
  - `terminal_output_consume`
- Palette/default colors:
  - `terminal_set_default_colors`
  - `terminal_set_palette`
  - `terminal_reset_palette`
- Hyperlink metadata:
  - `terminal_link_offsets_ptr`
  - `terminal_link_lengths_ptr`
  - `terminal_link_buffer_ptr`
  - `terminal_link_count`
  - `terminal_link_buffer_len`
- Kitty image placements:
  - `terminal_kitty_placement_stride`
  - `terminal_kitty_placement_count`
  - `terminal_kitty_placements_ptr`
