#!/usr/bin/env node
/**
 * Builds all built-in pane packages and installs them into ~/.zem/extensions
 * as self-contained extension packages:
 *
 *   ~/.zem/extensions/<id>/
 *   ├── pane-manifest.toml   # declarative pane catalog (read by the server)
 *   ├── index.js             # single-file ES module bundle (shared runtime external)
 *   ├── styles.css           # pane styles (optional)
 *   └── assets/              # fonts / other emitted assets
 *
 * The app never imports pane packages directly — it discovers them through the
 * server's /api/extension catalog and loads the bundles at runtime.
 *
 * Shared runtime packages (react, codemirror, zustand, … — see
 * shared-runtime.json) stay external and are provided by the host app.
 *
 * Usage:
 *   pnpm build:panes          # build all panes in parallel
 *   pnpm build:panes --watch  # rebuild each pane into ~/.zem/extensions on change
 */
import { spawn } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { SHARED_SPECS } from './shared-runtime.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const EXT_DIR = path.join(homedir(), '.zem', 'extensions')
const WATCH = process.argv.includes('--watch')
const CONCURRENCY = 3

/** Built-in pane packages. `id` is the extension directory name under
 *  ~/.zem/extensions (also the manifest id the server keys on). */
const PANES = [
  {
    pkg: 'packages/terminal-pane',
    id: 'zem.terminal-pane',
    description: 'Terminal pane plugin for Zem',
    panes: [
      {
        kind: 'terminal',
        title: 'Terminal',
        icon: 'nerd:terminal',
        description: 'Full terminal emulator on the Ghostty core — ligatures, images, themes and GPU rendering',
      },
    ],
  },
  {
    pkg: 'packages/explorer-pane',
    id: 'zem.explorer-pane',
    description: 'File explorer pane plugin for Zem',
    panes: [
      {
        kind: 'explorer',
        title: 'Explorer',
        icon: 'nerd:folder',
        description: 'Browse files and folders with an inline code and image viewer',
      },
    ],
  },
  {
    pkg: 'packages/empty-pane',
    id: 'zem.empty-pane',
    description: 'Empty pane plugin for Zem',
    panes: [
      {
        kind: 'general',
        title: 'Empty',
        icon: 'nerd:square',
        description: 'Empty placeholder pane',
      },
    ],
  },
  {
    pkg: 'packages/stats-pane',
    id: 'zem.stats-pane',
    description: 'System stats pane plugin for Zem',
    panes: [
      {
        kind: 'stats',
        title: 'Stats',
        icon: 'nerd:chart-line',
        description: 'Live system resource stats',
      },
    ],
  },
  {
    pkg: 'packages/version-control-pane',
    id: 'zem.version-control-pane',
    description: 'Git version control pane plugin for Zem',
    panes: [
      {
        kind: 'version-control',
        title: 'Version Control',
        icon: 'nerd:git-branch',
        description: 'Git changes, diffs, conflicts and pull requests',
      },
    ],
  },
  {
    pkg: 'packages/markdown-notes-pane',
    id: 'zem.notes-pane',
    description: 'Markdown notes pane plugin for Zem',
    panes: [
      {
        kind: 'notes',
        title: 'Notes',
        icon: 'nerd:note',
        description: 'Markdown notes with callouts and code blocks',
      },
    ],
  },
]

function tomlString(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function writeManifest(entry, extDir) {
  const pkgJson = JSON.parse(readFileSync(path.join(ROOT, entry.pkg, 'package.json'), 'utf8'))
  const lines = [
    `id          = ${tomlString(entry.id)}`,
    `name        = ${tomlString(pkgJson.name.replace('@zem/', ''))}`,
    `version     = ${tomlString(pkgJson.version)}`,
    `description = ${tomlString(entry.description)}`,
    '',
  ]
  for (const pane of entry.panes) {
    lines.push('[[pane]]')
    lines.push(`kind        = ${tomlString(pane.kind)}`)
    lines.push(`title       = ${tomlString(pane.title)}`)
    lines.push(`icon        = ${tomlString(pane.icon)}`)
    if (pane.description) lines.push(`description = ${tomlString(pane.description)}`)
    lines.push(`entry       = ${tomlString('./index.js')}`)
    // Panes inject their own CSS at runtime (?inline), so a stylesheet file is
    // only declared when the build actually emits one.
    if (existsSync(path.join(extDir, 'styles.css'))) lines.push(`style = ${tomlString('./styles.css')}`)
    lines.push('')
  }
  writeFileSync(path.join(extDir, 'pane-manifest.toml'), lines.join('\n'))
}

function copyBuildOutput(tmpDir, extDir) {
  // Remove stale output (e.g. code-split chunks from older builds) so the
  // extension dir contains exactly the current bundle.
  rmSync(extDir, { recursive: true, force: true })
  mkdirSync(extDir, { recursive: true })
  for (const name of readdirSync(tmpDir)) {
    const src = path.join(tmpDir, name)
    const dest = path.join(extDir, name)
    const stat = statSync(src)
    if (stat.isDirectory()) {
      cpSync(src, dest, { recursive: true })
    } else {
      copyFileSync(src, dest)
    }
  }
}

/** Bare specifiers the host always provides regardless of shared-runtime.json. */
const HOST_ALWAYS = ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime']

/** Every bare import in a bundle must be provided by the host (shared contract
 *  + react family) — otherwise production silently 404s on the import map. */
function assertCoveredByHost(entry, id) {
  const bundle = readFileSync(entry, 'utf8')
  const specShape = /^@?[a-zA-Z][\w.-]*(?:\/[\w.-]+)*$/
  const bare = [...bundle.matchAll(/(?:from|import)\s*"([^"]*)"/g)]
    .map((m) => m[1])
    .filter((spec) => !spec.startsWith('.') && specShape.test(spec))
  const missing = [...new Set(bare)].filter(
    (spec) =>
      !HOST_ALWAYS.includes(spec) &&
      !SHARED_SPECS.some((s) => spec === s || spec.startsWith(`${s}/`)),
  )
  if (missing.length > 0) {
    console.error(
      `[build:panes] ${id}: external imports not covered by the host contract:`,
      missing.join(', '),
      '\n  → add them to shared-runtime.json (host) or stop externalizing them.',
    )
    process.exitCode = 1
  }
}

function run(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} exited with ${code}`))))
  })
}

async function buildPane(entry) {
  const pkgDir = path.join(ROOT, entry.pkg)
  const srcEntry = path.join(pkgDir, 'src', 'index.tsx')
  if (!existsSync(srcEntry)) {
    console.warn(`[build:panes] Skipping ${entry.pkg}: no src/index.tsx`)
    return
  }

  const tmpDir = path.join(process.env.TMPDIR ?? '/tmp', `zem-pane-build-${entry.id}`)
  rmSync(tmpDir, { recursive: true, force: true })

  console.log(`[build:panes] Building ${entry.pkg} → ~/.zem/extensions/${entry.id}`)
  await run(
    'pnpm',
    ['exec', 'vite', 'build', '--config', 'vite.config.ts', '--outDir', tmpDir, '--emptyOutDir'],
    pkgDir,
  )

  const extDir = path.join(EXT_DIR, entry.id)
  copyBuildOutput(tmpDir, extDir)
  writeManifest(entry, extDir)
  assertCoveredByHost(path.join(extDir, 'index.js'), entry.id)
  rmSync(tmpDir, { recursive: true, force: true })
}

async function watchPane(entry) {
  const pkgDir = path.join(ROOT, entry.pkg)
  const srcEntry = path.join(pkgDir, 'src', 'index.tsx')
  if (!existsSync(srcEntry)) return

  const extDir = path.join(EXT_DIR, entry.id)
  mkdirSync(extDir, { recursive: true })

  // Initial build into the extension dir, then write the manifest once.
  console.log(`[build:panes] Watching ${entry.pkg} → ~/.zem/extensions/${entry.id}`)
  await run(
    'pnpm',
    ['exec', 'vite', 'build', '--config', 'vite.config.ts', '--outDir', extDir, '--emptyOutDir'],
    pkgDir,
  )
  writeManifest(entry, extDir)

  const child = spawn(
    'pnpm',
    ['exec', 'vite', 'build', '--config', 'vite.config.ts', '--outDir', extDir, '--emptyOutDir', '--watch'],
    { cwd: pkgDir, stdio: 'inherit' },
  )
  child.on('exit', (code) => {
    if (code) process.exitCode = code
  })
  children.push(child)
}

const children = []
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    for (const child of children) child.kill(sig)
    process.exit(0)
  })
}

mkdirSync(EXT_DIR, { recursive: true })

if (WATCH) {
  for (const entry of PANES) watchPane(entry)
  console.log(`\n[build:panes] watch mode active (${PANES.length} panes). Ctrl+C to stop.`)
  // Keep the process alive while the vite watchers run.
  setInterval(() => {}, 1 << 30)
} else {
  const failed = new Set()
  let next = 0
  const worker = async () => {
    while (next < PANES.length) {
      const entry = PANES[next++]
      try {
        await buildPane(entry)
      } catch (err) {
        console.error(`[build:panes] FAILED to build ${entry.pkg}:`, err.message ?? err)
        failed.add(entry.pkg)
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))

  const built = PANES.length - failed.size
  console.log(`\n[build:panes] Installed ${built}/${PANES.length} panes into ${EXT_DIR}`)
  if (failed.size > 0) process.exitCode = 1
  else console.log('[build:panes] done')
}
