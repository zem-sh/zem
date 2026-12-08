// Registers the TypeScript resolve/load hooks for `node --test`.
// Usage: node --import ./test/register.mjs --test test/engine.test.ts
import { register } from 'node:module'

register('./ts-hooks.mjs', import.meta.url)
