import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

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
      // Only runtime-shared packages stay external (resolved via the app's
      // import map); zustand/tauri are bundled into the extension.
      external: ['react', 'react-dom', '@zem/pane'],
    },
    cssCodeSplit: false,
    target: 'es2020',
  },
})
