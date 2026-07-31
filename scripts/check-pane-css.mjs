// Build-time guard: fail if any pane bundle ships CSS that can leak globally.
//
// Pane CSS is injected into document.head at runtime, so it must never contain
// global-scope rules (Tailwind preflight element resets, :root theme vars, etc.).
// The host app already provides preflight + theme vars app-wide; panes may only
// ship class-scoped utilities and custom component classes.
//
// Usage: node scripts/check-pane-css.mjs <path-to-dist-index-js> [path...]
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

const LEAK_PATTERNS = [
  // Tailwind preflight: universal reset / box-sizing applied to every element
  /\*[^{}]*:after\s*,?[^{}]*:before|:before\s*,?\s*:after|::backdrop\s*\{/,
  // Tailwind preflight: root / host element rules (font, tap-highlight, etc.)
  /html\s*,\s*:host|:root\s*,\s*:host|:root\s*\{/,
  // Tailwind preflight: file-selector, headings, links, form elements, media
  /::file-selector-button\s*\{|h1\s*,\s*h2\s*,\s*h3\s*,\s*h4\s*,\s*h5\s*,\s*h6\s*\{|abbr:where\(\[title\]\)\s*\{|button\s*,\s*input\s*,\s*optgroup\s*,\s*select\s*,\s*textarea\s*\{/,
  // Tailwind theme layer variables emitted on :root (font-sans, spacing, colors)
  /@layer\s+theme\s*\{|--font-sans\s*:/,
]

function findLeaks(source) {
  const hits = []
  for (const re of LEAK_PATTERNS) {
    const m = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)
    let match
    while ((match = m.exec(source)) !== null) {
      const idx = match.index
      const ctx = source.slice(Math.max(0, idx - 60), idx + 80).replace(/\n/g, ' ')
      hits.push(`  ${re} @ ${idx}  …${ctx}…`)
    }
  }
  return hits
}

const { values, positionals } = parseArgs({ options: { quiet: { type: 'boolean' } }, allowPositionals: true })
const files = values.quiet ? [] : positionals
if (files.length === 0) {
  console.error('usage: check-pane-css.mjs <dist/index.js …>')
  process.exit(1)
}

let failed = false
for (const file of files) {
  let source
  try {
    source = readFileSync(file, 'utf8')
  } catch {
    console.error(`check-pane-css: cannot read ${file}`)
    failed = true
    continue
  }
  const hits = findLeaks(source)
  if (hits.length) {
    failed = true
    console.error(`\n✖ Pane CSS leak detected in ${file}`)
    for (const h of hits) console.error(h)
  } else if (!values.quiet) {
    console.log(`✔ ${file}`)
  }
}

if (failed) {
  console.error('\nPane bundles must NOT inject global CSS. Only class-scoped utilities and custom component classes are allowed. Fix the offending pane, then rebuild.')
  process.exit(1)
}
