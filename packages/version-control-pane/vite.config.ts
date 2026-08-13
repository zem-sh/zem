import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { isSharedExternal } from '../../scripts/shared-runtime.mjs'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    lib: {
      entry: path.resolve(__dirname, 'src/index.tsx'),
      name: 'VersionControlPane',
      formats: ['es'],
      fileName: 'index',
    },
    rollupOptions: {
      // Host-provided shared runtime (react, codemirror, zustand, …) stays
      // external; everything else is bundled into a single index.js.
      external: (id) => isSharedExternal(id),
      output: {
        inlineDynamicImports: true,
      },
    },
    cssCodeSplit: false,
    target: 'es2020',
  },
})
