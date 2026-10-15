import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { isSharedExternal } from '../../scripts/shared-runtime.mjs'

// NOTE: this pane deliberately does NOT use `build.lib`.
//
//  1. Library mode force-inlines EVERY asset as base64 (Vite's shouldInline()
//     returns true unconditionally for build.lib). That turned the 16MB of
//     font faces (via `new URL("../fonts/…")` in src/font-urls.ts) into a
//     ~21MB base64 blob inside index.js.
//  2. A plain app build defaults to preserveEntrySignatures: false, which
//     tree-shakes the entry's exports (register/TerminalPane) as "unused" and
//     collapses the whole pane to module side effects only.
//
// A JS-entry build with preserveEntrySignatures: 'strict' + relative base
// keeps the full pane AND emits the fonts as separate files in assets/ — the
// terminal's font store already fetches them lazily by URL (with an IndexedDB
// cache), so index.js stays ~2.4MB and fonts only download when actually used.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  build: {
    rollupOptions: {
      input: './src/index.tsx',
      preserveEntrySignatures: 'strict',
      output: {
        format: 'es',
        entryFileNames: 'index.js',
        assetFileNames: 'assets/[name][extname]',
        inlineDynamicImports: true,
      },
      // Host-provided shared runtime (react, lucide-react, zustand, …) stays
      // external; @zem-sh/terminal (ghostty core + wasm) and everything else is
      // bundled into the extension so the pane is self-contained.
      external: (id) => isSharedExternal(id),
    },
    cssCodeSplit: false,
    // No sourcemap in the shipped extension: the 4.7MB map is dead payload and
    // Vite dev would inline it into every served bundle (~9MB). Pane source
    // maps are only useful when debugging the pane itself — rebuild with
    // `--sourcemap` if you need one.
    sourcemap: false,
  },
})
