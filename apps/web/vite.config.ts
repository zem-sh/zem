import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path"
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import tailwindcss from "@tailwindcss/vite"
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { SHARED_SPECS } from '../../scripts/shared-runtime.mjs'

const __dirname_var = path.dirname(fileURLToPath(import.meta.url))
const workspaceRoot = path.resolve(__dirname_var, '..', '..')
const requireFromApp = createRequire(path.join(__dirname_var, 'package.json'))

/** Every specifier a pane bundle may import: what the import map in index.html
 *  names, plus the shared-runtime contract that builds them. */
function sharedSpecs(): string[] {
  const html = readFileSync(path.resolve(__dirname_var, 'index.html'), 'utf8')
  const match = html.match(/<script type="importmap">([\s\S]*?)<\/script>/)
  if (!match) throw new Error('apps/web/index.html has no import map')
  const imports = (JSON.parse(match[1]).imports ?? {}) as Record<string, string>
  return [...new Set([...Object.keys(imports), ...SHARED_SPECS])]
}

const RESERVED = new Set([
  'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false',
  'finally', 'for', 'function', 'if', 'implements', 'import', 'in',
  'instanceof', 'interface', 'let', 'new', 'null', 'package', 'private',
  'protected', 'public', 'return', 'static', 'super', 'switch', 'this', 'throw',
  'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield',
])

/** The names a shared package exports, read from the package the app resolves,
 *  and whether the module still needs a star re-export for them.
 *
 *  A pane bundle imports these packages by name, and Vite's optimized dep for a
 *  CommonJS package exposes only a default export — `import { useState } from
 *  "react"` cannot be satisfied by it, and `export *` from it cannot be
 *  interop'd either. So the names are re-exported one by one; a package this
 *  cannot introspect (a linked workspace package, TypeScript source) already has
 *  them, and gets the star re-export instead. */
function bridgeShape(spec: string): { names: string[]; star: boolean } {
  let mod: unknown
  try {
    mod = requireFromApp(spec)
  } catch {
    return { names: [], star: true }
  }
  if (mod === null || (typeof mod !== 'object' && typeof mod !== 'function')) {
    return { names: [], star: true }
  }
  // Every own property, not just the enumerable ones: that is the set an
  // interop layer turns into named exports.
  const names = [...new Set([...Object.keys(mod), ...Object.getOwnPropertyNames(mod)])].filter(
    (name) => /^[A-Za-z_$][\w$]*$/.test(name) && !RESERVED.has(name) && name !== '__esModule',
  )
  return { names, star: names.length === 0 }
}

const BRIDGE_PREFIX = '/@zem/shared-runtime/'

/**
 * Pane bundles are served from disk by the host, in dev as in production, so
 * opening a pane reads a file instead of transforming the bundle plus its whole
 * dependency graph on demand.
 *
 * A bundle served raw resolves its bare imports through the import map in
 * index.html. In production that map points at the host's `/vendor/*` modules,
 * which the app loads as well. In dev the app loads the same packages from this
 * server instead, so the map is rewritten to bridge modules that re-export the
 * app's own instances — otherwise a pane resolves a second React and a second
 * paneRegistry, and every hook in it throws.
 *
 * The bridges exist because a pane imports these packages by name while Vite's
 * optimized dep for a CommonJS package exposes only a default export.
 */
function paneImportMapPlugin(): Plugin {
  const specs = sharedSpecs()
  const bridgeUrl = (spec: string) => `${BRIDGE_PREFIX}${encodeURIComponent(spec)}.js`

  return {
    name: 'zem:pane-import-map',
    apply: 'serve',
    resolveId(source) {
      return source.startsWith(BRIDGE_PREFIX) ? source : null
    },
    load(id) {
      if (!id.startsWith(BRIDGE_PREFIX)) return null
      const spec = decodeURIComponent(id.slice(BRIDGE_PREFIX.length).replace(/\.js$/, ''))
      const literal = JSON.stringify(spec)
      const { names, star } = bridgeShape(spec)
      return [
        `import * as __ns from ${literal}`,
        'const __d = __ns.default',
        'const __m = __d && (typeof __d === "object" || typeof __d === "function")',
        '  ? { ...__d, ...__ns }',
        '  : __ns',
        ...(star ? [`export * from ${literal}`] : []),
        'export default __d ?? __m',
        ...names.map((name) => `export const ${name} = __m[${JSON.stringify(name)}]`),
      ].join('\n')
    },
    // After Vite's own HTML transform, which injects its client into <head>:
    // an import map added once a module script has started loading is ignored.
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const imports = Object.fromEntries(specs.map((spec) => [spec, bridgeUrl(spec)]))
        return rewriteImportMap(html, imports)
      },
    },
  }
}

/** Replaces the import map and moves it to the top of <head> so it is in place
 *  before the first module script starts loading. */
function rewriteImportMap(html: string, imports: Record<string, string>): string {
  const match = html.match(/<script type="importmap">([\s\S]*?)<\/script>/)
  if (!match) return html
  const map = JSON.parse(match[1])
  map.imports = { ...map.imports, ...imports }
  const script = `<script type="importmap">${JSON.stringify(map)}</script>`
  return html.replace(match[0], '').replace('<head>', `<head>${script}`)
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    paneImportMapPlugin(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@zem/lib/api-client": path.resolve(__dirname, "./src/lib/api-client"),
    },
  },
  optimizeDeps: {
    // Pre-bundle the shared runtime so nothing a pane imports can trigger lazy
    // dependency discovery (which would full-reload the page).
    //
    // @zem-sh/pane and @zem-sh/ui are linked workspace packages: prebundling
    // them freezes the source in the dep-optimizer cache, so edits would keep
    // serving the stale prebundle. Let Vite serve them as source instead — the
    // app imports them at boot, so nothing new is discovered later, and a pane
    // resolves the same source module through its bridge.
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
    // server through it — except the pane bundles, which zem-web serves from
    // disk itself, and including the HMR socket, which zem-web tunnels.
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
      allow: [workspaceRoot],
    },
  },
});
