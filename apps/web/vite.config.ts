import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path"
import { homedir } from 'node:os'
import tailwindcss from "@tailwindcss/vite"
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { isSharedExternal, SHARED_SPECS } from '../../scripts/shared-runtime.mjs'

const __dirname_var = path.dirname(fileURLToPath(import.meta.url))
const workspaceRoot = path.resolve(__dirname_var, '..', '..')
const APP_MAIN = path.resolve(__dirname, 'src/main.tsx')

// Pane bundles live in ~/.zem/extensions, installed there by the host from
// github.com/zem-sh/base. In dev they are served through Vite's own transform so
// a pane shares the app's React and paneRegistry; a bundle served raw would
// resolve `react` through the import map in index.html instead — a second React,
// and "Invalid hook call" from every pane hook.
const extensionsDir = path.join(homedir(), '.zem', 'extensions')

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

/** Rewrites `GET /host/extensions/…` to Vite's /@fs transform for the installed
 *  bundle, so a pane shares the app's React and paneRegistry in dev. */
function extensionTransformPlugin(): Plugin {
  const root = path.resolve(extensionsDir)
  const PREFIX = '/host/extensions'
  return {
    name: 'zem:extension-transform',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next()
        const [pathname, query] = (req.url ?? '').split('?')
        if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) return next()
        const target = path.resolve(root, `.${decodeURIComponent(pathname.slice(PREFIX.length))}`)
        // Never serve outside the extensions directory.
        if (target !== root && !target.startsWith(root + path.sep)) {
          res.statusCode = 403
          res.end('Forbidden')
          return
        }
        req.url = `/@fs${target}${query ? `?${query}` : ''}`
        next()
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    sharedRuntimePlugin(),
    extensionTransformPlugin(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@zem/lib/api-client": path.resolve(__dirname, "./src/lib/api-client"),
    },
  },
  optimizeDeps: {
    // Pre-bundle the shared runtime so pane bundles never trigger lazy
    // dependency discovery (which would full-reload the page).
    //
    // @zem-sh/pane and @zem-sh/ui are linked workspace packages: prebundling
    // them freezes the source in the dep-optimizer cache, so edits would keep
    // serving the stale prebundle. Let Vite serve them as source instead — the
    // app imports them at boot, so loading an extension adds no new discovery,
    // and app + extension still resolve the same module instance.
    //
    // The host bridge packages are only reached through dynamic imports, so
    // Vite's startup scan misses them; without this, the first `invoke()`
    // resolves to an unoptimized URL (HTTP 504) and the desktop app loses its
    // config, connection and dialog bridge until the dev server restarts.
    include: [
      ...SHARED_SPECS.filter((spec) => spec !== '@zem-sh/pane' && spec !== '@zem-sh/ui'),
      '@tauri-apps/api/core',
      '@tauri-apps/plugin-dialog',
      '@tauri-apps/plugin-notification',
    ],
    // Discovery can still pre-bundle the linked workspace packages even when
    // they are left out of `include` (freezing stale source in the cache), so
    // exclude them explicitly.
    exclude: ['@zem-sh/pane', '@zem-sh/ui'],
  },
  clearScreen: false,
  build: {
    // These are resolved at runtime through the import map in index.html
    // (shared with dynamically loaded pane extensions), so they must not be
    // bundled into the app output.
    rollupOptions: {
      external: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "@zem-sh/pane", "@zem-sh/ui"],
    },
  },
  server: {
    // Loopback on IPv4, deliberately. Vite's default `localhost` binds ::1 on
    // macOS, and the hosts that forward to this server — the desktop shell and
    // `pnpm dev:host` — address it as 127.0.0.1, which then refuses.
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
    // With the app served through `zem-web --dev-proxy http://127.0.0.1:1420`,
    // the page origin is zem-web's (:50052) and every request reaches this
    // server through it — including the pane bundles, which
    // extensionTransformPlugin rewrites above, and the HMR socket, which
    // zem-web tunnels.
    //
    // The other dev topology: the browser talks to this server directly, and
    // only the host surface is proxied to zem-web.
    proxy: {
      '/host': {
        target: 'http://127.0.0.1:50052',
        changeOrigin: true,
      },
      // The server's API and its sockets go through zem-web as well, so a page
      // served here is same-origin with the server it talks to and the host
      // adds the credential. A path that merely starts with the same letters
      // is a client route, hence the anchored patterns.
      '^/api(/|$)': {
        target: 'http://127.0.0.1:50052',
        changeOrigin: true,
        ws: true,
      },
      '^/ws(/|$)': {
        target: 'http://127.0.0.1:50052',
        changeOrigin: true,
        ws: true,
      },
      '^/api-docs(/|$)': {
        target: 'http://127.0.0.1:50052',
        changeOrigin: true,
      },
    },
    fs: {
      allow: [workspaceRoot, extensionsDir],
    },
  },
});
