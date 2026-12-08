// Node ESM resolve/load hooks so the package's TypeScript sources can run under
// `node --test` without a bundler or a test framework.
//
// Two things stand in the way of running `src/*.ts` directly:
//   1. Node strips types natively, but the package uses extensionless relative
//      imports (bundler resolution), which Node's ESM resolver rejects.
//   2. `src/index.ts` re-exports `./react`, which needs React — tests import the
//      modules they exercise directly instead, so this hook only needs to cover
//      plain `.ts` (no JSX).
//
// TypeScript itself comes from the workspace (the package already depends on it).

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ts = require('typescript')

const EXTENSIONLESS = /^\.{1,2}\//
const HAS_EXTENSION = /\.[cm]?[jt]sx?$/

export async function resolve(specifier, context, nextResolve) {
  if (EXTENSIONLESS.test(specifier) && !HAS_EXTENSION.test(specifier)) {
    try {
      return await nextResolve(`${specifier}.ts`, context)
    } catch {
      // fall through so the default resolver reports the real error
    }
  }
  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (!url.endsWith('.ts')) return nextLoad(url, context)
  const filename = fileURLToPath(url)
  const source = await readFile(filename, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      isolatedModules: true,
    },
  })
  return { format: 'module', source: outputText, shortCircuit: true }
}
