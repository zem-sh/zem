// Registers the resolve hook for `node --test`.
//
// The package's sources use extensionless relative imports (bundler
// resolution), which Node's ESM resolver rejects. Types themselves are handled
// by Node's native type stripping, so this hook only has to append `.ts` —
// no TypeScript dependency, no transpile step, no lockfile change.
//
// Usage: node --import ./test/register.mjs --test test/*.test.ts
import { registerHooks } from 'node:module'

const EXTENSIONLESS = /^\.{1,2}\//
const HAS_EXTENSION = /\.[cm]?[jt]sx?$/

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (EXTENSIONLESS.test(specifier) && !HAS_EXTENSION.test(specifier)) {
      try {
        return nextResolve(`${specifier}.ts`, context)
      } catch {
        // fall through so the default resolver reports the real error
      }
    }
    return nextResolve(specifier, context)
  },
})
