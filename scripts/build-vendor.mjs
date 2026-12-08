#!/usr/bin/env node
/**
 * Builds the shared vendor bundles into apps/web/public/vendor/.
 *
 * These are the runtime-shared instances of react (+ react-dom + jsx-runtime)
 * and @zem-sh/pane that the host app and every dynamically loaded pane extension
 * resolve through the import map in index.html — so the whole page shares
 * ONE React and ONE paneRegistry.
 *
 * The shared-runtime.json contract is built per-specifier (one file per
 * package/subpath). Every other shared specifier stays external, so a bundle
 * (e.g. @codemirror/view) imports @codemirror/state from the same shared module
 * the app and panes use instead of embedding a second copy. That duplicate-
 * instance problem only shows up in production: in dev Vite dedupes modules
 * itself.
 *
 * react.js is the exception: one self-contained bundle with react + react-dom
 * + react-dom/client + react/jsx-runtime and NO externals, so the circular
 * `require("react-dom")` inside react-dom/client cannot become a second React
 * instance.
 *
 * Rollup (through Vite's build API) does the bundling: it converts CJS
 * dependencies to ESM imports. esbuild alone leaves `require("react")` calls
 * from CJS dependencies such as use-sync-external-store as runtime dynamic
 * requires, which throw "Dynamic require of \"react\" is not supported" in the
 * webview even though the same deps work in dev.
 *
 * The final esbuild pass minifies whitespace, which Vite's library output
 * intentionally keeps for readable stack traces.
 *
 * Usage: pnpm build:vendor
 */
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SHARED_SPECS } from './shared-runtime.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const WEB_DIR = path.join(ROOT, 'apps', 'web')
const OUT_DIR = path.join(WEB_DIR, 'public', 'vendor')
const TMP_ENTRIES = path.join(WEB_DIR, '.vendor-entries')

const requireFromWeb = createRequire(path.join(WEB_DIR, 'package.json'))
const vitePath = requireFromWeb.resolve('vite')
const requireFromVite = createRequire(vitePath)
const esbuildPath = requireFromVite.resolve('esbuild')
const esbuild = (await import(pathToFileURL(esbuildPath).href)).default
const { build } = await import(pathToFileURL(vitePath).href)

rmSync(OUT_DIR, { recursive: true, force: true })
rmSync(TMP_ENTRIES, { recursive: true, force: true })
mkdirSync(TMP_ENTRIES, { recursive: true })

/** Enumerate CJS named exports from a package (node require) and generate
 *  explicit `export const k = ns.k` lines, so react.js exposes the same named
 *  exports as the React/ReactDOM packages (CJS packages whose names Rollup
 *  would otherwise have to infer). */
function generateExplicitExports(specifiers, importNames) {
  const seen = new Set()
  const lines = []

  for (let i = 0; i < specifiers.length; i++) {
    const name = importNames[i]
    const keys = Object.keys(requireFromWeb(specifiers[i])).sort()
    lines.push(`import * as ${name} from ${JSON.stringify(specifiers[i])}`)
    for (const k of keys) {
      if (seen.has(k)) continue
      seen.add(k)
      lines.push(`export const ${k} = ${name}.${k}`)
    }
  }
  return lines
}

/** Build one shared specifier into `<name>.js` (self-contained: dynamic
 *  imports are inlined), keeping `external` as bare imports resolved by the
 *  import map. */
async function buildBundle(name, entry, external) {
  console.log(`[build:vendor] building ${name} → public/vendor/${name}.js`)
  await build({
    root: WEB_DIR,
    configFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    esbuild: { jsx: 'automatic' },
    build: {
      outDir: OUT_DIR,
      emptyOutDir: false,
      copyPublicDir: false,
      target: 'esnext',
      // Minified in the esbuild pass below (Vite's lib output keeps whitespace).
      minify: false,
      lib: { entry, formats: ['es'], fileName: () => `${name}.js` },
      rollupOptions: {
        external,
        output: { inlineDynamicImports: true, entryFileNames: `${name}.js` },
      },
    },
  })

  const file = path.join(OUT_DIR, `${name}.js`)
  const code = readFileSync(file, 'utf8')
  if (code.includes('Dynamic require')) {
    throw new Error(`${name}.js still contains an esbuild dynamic-require shim`)
  }
  const minified = await esbuild.transform(code, { loader: 'js', minify: true, target: 'esnext' })
  writeFileSync(file, minified.code)
}

// ── react.js: react + react-dom + react-dom/client + jsx-runtime, inlined ──

const reactEntry = path.join(TMP_ENTRIES, 'react-vendor.ts')
writeFileSync(
  reactEntry,
  [
    ...generateExplicitExports(
      ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
      ['React', 'ReactDOM', 'ReactDOMClient', 'JSXR'],
    ),
    '',
    'export default React',
  ].join('\n'),
)

// ── zem-pane.js: @zem-sh/pane, with the shared runtime external ────────────

const zemPaneEntry = path.join(WEB_DIR, 'vendor-entries', 'zem-pane.ts')

// ── zem-ui.js: @zem-sh/ui, with the shared runtime external ────────────────

const zemUiEntry = path.join(WEB_DIR, 'vendor-entries', 'zem-ui.ts')

// ── Build ─────────────────────────────────────────────────────────────────

const DEDICATED = new Set(['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@zem-sh/pane', '@zem-sh/ui'])
const vendorFileName = (spec) => `${spec.replace(/^@/, '').replace(/\//g, '-')}.js`

await buildBundle('react', reactEntry, [])
await buildBundle('zem-pane', zemPaneEntry, SHARED_SPECS.filter((spec) => spec !== '@zem-sh/pane'))
await buildBundle('zem-ui', zemUiEntry, SHARED_SPECS.filter((spec) => spec !== '@zem-sh/ui'))

for (const spec of SHARED_SPECS) {
  if (DEDICATED.has(spec)) continue
  const name = vendorFileName(spec).replace(/\.js$/, '')
  const entry = path.join(TMP_ENTRIES, `vendor-${name}.ts`)
  writeFileSync(entry, `export * from ${JSON.stringify(spec)}\n`)
  // Every other shared specifier resolves through the import map, so panes and
  // vendor bundles share one instance of each package.
  await buildBundle(name, entry, SHARED_SPECS.filter((other) => other !== spec))
}

rmSync(TMP_ENTRIES, { recursive: true, force: true })
console.log('[build:vendor] done')
