// Post-build strip: remove Tailwind's global @property --tw-* registrations and
// the universal `*,:before,:after,::backdrop` fallback blocks from pane CSS.
//
// These are emitted by Tailwind for transform/animation utilities. They are
// inert (they only declare defaults for --tw-* custom properties) but they are
// global-scope rules, so they must not ship in a pane bundle. The host app
// already registers the same properties app-wide, so pane utilities still work.
//
// Usage: node scripts/strip-pane-css.mjs packages/empty-pane/dist/index.js [path...]

import { readFileSync, writeFileSync } from 'node:fs'

const PATTERNS = [
  // @property --tw-<name>{syntax:"*";inherits:false;initial-value:...}
  /@property\s+--tw-[a-z0-9-]+\{(?:[^{}])*\}/g,
  // @supports(...){*,:before,:after,::backdrop{--tw-*:...;...}}
  // The condition may contain nested parens but never braces.
  /@supports[^{]*\{\s*\*,\s*:before,\s*:after,\s*::backdrop\s*\{(?:[^{}])*\}\s*\}/g,
]

for (const file of process.argv.slice(2)) {
  let source
  try {
    source = readFileSync(file, 'utf8')
  } catch {
    console.error(`strip-pane-css: cannot read ${file}`)
    process.exit(1)
  }
  const original = source
  for (const re of PATTERNS) source = source.replace(re, '')
  if (source !== original) {
    writeFileSync(file, source)
    console.log(`✔ stripped global CSS from ${file}`)
  }
}
