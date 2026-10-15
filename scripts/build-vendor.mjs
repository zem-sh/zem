#!/usr/bin/env node
/**
 * Builds the shared vendor bundles into apps/web/public/vendor/.
 *
 * These are the runtime-shared instances of react (+ react-dom + jsx-runtime)
 * and @zem-sh/pane that the host app and every dynamically loaded pane extension
 * resolve through the import map in index.html — so the whole page shares
 * ONE React and ONE paneRegistry.
 *
 * react.js: one self-contained bundle with react + react-dom + react-dom/client
 * + react/jsx-runtime, NO externals. Bundling everything together eliminates
 * the dynamic-require issue that occurs when react-dom-client's circular
 * `require("react-dom")` forces esbuild to keep `require("react")` as a
 * dynamic call. Since everything is inlined, there are zero bare imports
 * and esbuild's CJS→ESM conversion handles the circular reference cleanly.
 *
 * zem-pane.js: @zem-sh/pane (a workspace ESM package) bundled standalone, leaving
 * react/react-dom/react/jsx-runtime as bare imports. At runtime the import map
 * resolves them to react.js (the single shared instance).
 *
 * Why explicit re-exports instead of `export *`:
 * esbuild's CJS→ESM conversion cannot hoist named exports from React's CJS
 * wrappers via `export *`. Importing the CJS module as a namespace and
 * re-exporting each key individually produces correct named exports.
 *
 * The shared-runtime.json contract is built per-specifier (one file per
 * package/subpath) so the import map can serve exactly what panes import.
 *
 * Usage: pnpm build:vendor
 */
import { createRequire } from 'node:module'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SHARED_SPECS } from './shared-runtime.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const WEB_DIR = path.join(ROOT, 'apps', 'web')
const OUT_DIR = path.join(WEB_DIR, 'public', 'vendor')
const TMP_ENTRIES = path.join(WEB_DIR, '.vendor-entries')

// esbuild is a transitive dependency of vite (pnpm strict layout), so resolve
// it from vite's own node_modules rather than the app root.
const requireFromWeb = createRequire(path.join(WEB_DIR, 'package.json'))
const vitePath = requireFromWeb.resolve('vite')
const requireFromVite = createRequire(vitePath)
const esbuildPath = requireFromVite.resolve('esbuild')
const esbuild = (await import(pathToFileURL(esbuildPath).href)).default
const { build } = esbuild

rmSync(OUT_DIR, { recursive: true, force: true })
rmSync(TMP_ENTRIES, { recursive: true, force: true })
mkdirSync(TMP_ENTRIES, { recursive: true })

/** Enumerate CJS named exports from a package (node require) and generate
 *  explicit `export const k = ns.k` lines. The namespace import pattern
 *  is the only approach esbuild can correctly hoist from React's CJS
 *  wrappers to ESM named exports. */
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

// ── react.js: react + react-dom + react-dom/client + jsx-runtime ──────────

const reactBody = [
  ...generateExplicitExports(
    ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
    ['React', 'ReactDOM', 'ReactDOMClient', 'JSXR'],
  ),
  '',
  'export default React',
]

const reactEntry = path.join(TMP_ENTRIES, 'react-vendor.ts')
writeFileSync(reactEntry, reactBody.join('\n'))

// ── zem-pane.js: @zem-sh/pane (ESM workspace package — plain export *) ───────

const zemPaneEntry = path.join(WEB_DIR, 'vendor-entries', 'zem-pane.ts')

// ── Build ─────────────────────────────────────────────────────────────────

const TARGETS = [
  // Everything in one file, zero externals. The import map maps react,
  // react-dom, react-dom/client and react/jsx-runtime to this one bundle.
  { name: 'react', entry: reactEntry, external: [] },
  // @zem-sh/pane externally depends on react/react-dom/react/jsx-runtime which
  // the import map resolves to react.js above.
  { name: 'zem-pane', entry: zemPaneEntry, external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'] },
]

for (const target of TARGETS) {
  console.log(`[build:vendor] building ${target.name} → public/vendor/${target.name}.js`)
  await build({
    entryPoints: [target.entry],
    bundle: true,
    format: 'esm',
    outfile: path.join(OUT_DIR, `${target.name}.js`),
    external: target.external,
    define: { 'process.env.NODE_ENV': '"production"' },
    jsx: 'automatic',
    minify: true,
    logLevel: 'warning',
  })
}

// ── Shared runtime: one vendor bundle per specifier ─────────────────────────
// Every package/subpath in shared-runtime.json (except the dedicated react /
// @zem-sh/pane bundles above) gets a standalone ESM bundle the import map serves
// to pane extensions at runtime.

const DEDICATED = new Set(['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@zem-sh/pane'])
const VENDOR_EXTERNAL = ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@zem-sh/pane']

const vendorFileName = (spec) => `${spec.replace(/^@/, '').replace(/\//g, '-')}.js`

for (const spec of SHARED_SPECS) {
  if (DEDICATED.has(spec)) continue
  const outfile = path.join(OUT_DIR, vendorFileName(spec))
  const entry = path.join(TMP_ENTRIES, `vendor-${vendorFileName(spec)}.ts`)
  writeFileSync(entry, `export * from ${JSON.stringify(spec)}\n`)
  console.log(`[build:vendor] building ${spec} → public/vendor/${vendorFileName(spec)}`)
  await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    outfile,
    external: VENDOR_EXTERNAL,
    define: { 'process.env.NODE_ENV': '"production"' },
    jsx: 'automatic',
    minify: true,
    logLevel: 'warning',
  })
}
rmSync(TMP_ENTRIES, { recursive: true, force: true })
console.log('[build:vendor] done')
