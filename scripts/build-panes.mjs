#!/usr/bin/env node
/**
 * Builds all built-in pane packages and installs them into ~/.zem/extensions
 * as self-contained extension packages:
 *
 *   ~/.zem/extensions/<id>/
 *   ├── pane-manifest.toml   # declarative pane catalog (read by the server)
 *   ├── index.js             # ES module bundle (react/@zem/pane are external)
 *   ├── styles.css           # pane styles (optional)
 *   ├── assets/              # fonts / other emitted assets
 *   └── .dev.json            # dev-only: absolute path to the workspace source
 *
 * The app never imports pane packages directly — it discovers them through the
 * server's /api/extension catalog and loads the bundles at runtime.
 *
 * Usage: pnpm build:panes
 */
import { execSync } from 'node:child_process'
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

const ROOT = path.resolve(import.meta.dirname, '..')
const EXT_DIR = path.join(homedir(), '.zem', 'extensions')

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

function manifestToml(entry) {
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
    if (entry.style) lines.push(`style       = ${tomlString(entry.style)}`)
    lines.push('')
  }
  return lines.join('\n')
}

function copyBuildOutput(tmpDir, extDir) {
  mkdirSync(extDir, { recursive: true })
  for (const name of readdirSync(tmpDir)) {
    const src = path.join(tmpDir, name)
    const dest = path.join(extDir, name)
    const stat = statSync(src)
    if (stat.isDirectory()) {
      rmSync(dest, { recursive: true, force: true })
      cpSync(src, dest, { recursive: true })
    } else {
      copyFileSync(src, dest)
    }
  }
}

function buildPane(entry) {
  const pkgDir = path.join(ROOT, entry.pkg)
  const srcEntry = path.join(pkgDir, 'src', 'index.tsx')
  if (!existsSync(srcEntry)) {
    console.warn(`[build:panes] Skipping ${entry.pkg}: no src/index.tsx`)
    return
  }

  const tmpDir = path.join(process.env.TMPDIR ?? '/tmp', `zem-pane-build-${entry.id}`)
  rmSync(tmpDir, { recursive: true, force: true })

  console.log(`[build:panes] Building ${entry.pkg} → ~/.zem/extensions/${entry.id}`)
  execSync(
    `pnpm exec vite build --config vite.config.ts --outDir ${JSON.stringify(tmpDir)} --emptyOutDir`,
    { cwd: pkgDir, stdio: 'inherit' },
  )

  const extDir = path.join(EXT_DIR, entry.id)
  copyBuildOutput(tmpDir, extDir)

  // Only declare a stylesheet when the build emitted one.
  const style = existsSync(path.join(extDir, 'styles.css')) ? './styles.css' : undefined
  const manifestEntry = { ...entry, style }

  // Declarative manifest (strict schema — must match the server's Manifest)
  writeFileSync(path.join(extDir, 'pane-manifest.toml'), manifestToml(manifestEntry))

  // Dev-only source hint for the Vite dev server loader.
  writeFileSync(path.join(extDir, '.dev.json'), JSON.stringify({ devEntry: srcEntry }, null, 2))

  rmSync(tmpDir, { recursive: true, force: true })
}

mkdirSync(EXT_DIR, { recursive: true })
for (const entry of PANES) {
  try {
    buildPane(entry)
  } catch (err) {
    console.error(`[build:panes] FAILED to build ${entry.pkg}:`, err.message ?? err)
    process.exitCode = 1
  }
}

if (!process.exitCode) {
  console.log(`\n[build:panes] Installed ${PANES.length} panes into ${EXT_DIR}`)
  console.log('[build:panes] done')
}
