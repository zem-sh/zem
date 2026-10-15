import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path"
import { homedir } from 'node:os'
import tailwindcss from "@tailwindcss/vite"
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { connectionsInjectPlugin } from './src/lib/vite-connections-plugin'
import { isSharedExternal, SHARED_SPECS } from '../../scripts/shared-runtime.mjs'

const __dirname_var = path.dirname(fileURLToPath(import.meta.url))
const workspaceRoot = path.resolve(__dirname_var, '..', '..')

// Built-in pane bundles (`pnpm build:panes` → ~/.zem/extensions/<id>/index.js).
// In dev they are served through Vite's /@fs transform; the shared-runtime
// plugin below redirects their bare externals to the app's own instances, so
// pane and app share one React, one paneRegistry, and the bundles add no new
// deps for the optimizer to discover.
const extensionsDir = path.join(homedir(), '.zem', 'extensions')
const APP_MAIN = path.resolve(__dirname, 'src/main.tsx')

/** Resolves host-provided shared packages (react, codemirror, zustand, …) from
 *  the app root so pane bundles share the exact modules the app uses. */
function sharedRuntimePlugin(): Plugin {
  return {
    name: 'zem-shared-runtime',
    resolveId(source) {
      if (!isSharedExternal(source)) return null
      return this.resolve(source, APP_MAIN, { skipSelf: true })
    },
  }
}



// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    connectionsInjectPlugin(),
    sharedRuntimePlugin(),
  ],
  define: {
    __ZEM_EXTENSIONS_DIR__: JSON.stringify(extensionsDir),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@zem/lib/api-client": path.resolve(__dirname, "./src/lib/api-client"),
    },
  },
  optimizeDeps: {
    // Pre-bundle the shared runtime so pane bundles never trigger lazy
    // dependency discovery (which would full-reload the page).
    include: SHARED_SPECS,
  },
  clearScreen: false,
  build: {
    // These are resolved at runtime through the import map in index.html
    // (shared with dynamically loaded pane extensions), so they must not be
    // bundled into the app output.
    rollupOptions: {
      external: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "@zem-sh/pane"],
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    fs: {
      allow: [workspaceRoot, extensionsDir],
    },
  },
});
