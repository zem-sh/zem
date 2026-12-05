// N3 — the ResolveResult reasons that were never produced are gone.
//
// `"when-false"` and `"scope-inactive"` sat in the union and in nothing else: no
// resolution path ever returned them, so any consumer switching on `reason` was
// handling cases that could not happen.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ScopeTrie } from '../src/trie'
import type { Binding, KeyChord, ResolveResult } from '../src/types'

const binding = (id: string, keys: KeyChord[], extra: Partial<Binding> = {}): Binding => ({
  id,
  scope: 'app',
  keys,
  description: id,
  group: 'Test',
  action: () => {},
  ...extra,
})

const all = () => true

/**
 * Mirrors the engine's eligibility filter. `ScopeTrie.resolve` deliberately
 * does not look at `enabled` / `when` itself — the caller supplies `eligible` —
 * so a test that passes `all` sees a disabled binding as a plain match.
 */
const ctx = {
  event: {} as KeyboardEvent,
  scope: 'app' as const,
  focusedPaneId: null,
  activeScopes: ['app'],
}
const engineEligible = (b: Binding) =>
  b.enabled !== false && (b.when ? b.when(ctx) : true)

const reasonOf = (r: ResolveResult) => (r.status === 'none' ? r.reason : r.status)

test('an unknown chord reports no-binding', () => {
  const trie = new ScopeTrie('app')
  trie.register(binding('app:x', [{ key: 'x' }]))
  assert.equal(reasonOf(trie.resolve([{ key: 'q' }], engineEligible)), 'no-binding')
})

test('a disabled terminal reports disabled', () => {
  const trie = new ScopeTrie('app')
  trie.register(binding('app:x', [{ key: 'x' }], { enabled: false }))
  assert.equal(reasonOf(trie.resolve([{ key: 'x' }], engineEligible)), 'disabled')
})

test('a when-false terminal reports disabled, not a phantom reason', () => {
  const trie = new ScopeTrie('app')
  trie.register(binding('app:x', [{ key: 'x' }], { when: () => false }))
  assert.equal(reasonOf(trie.resolve([{ key: 'x' }], engineEligible)), 'disabled')
})

test('an ineligible terminal that also has children reports partial', () => {
  const trie = new ScopeTrie('app')
  trie.register(binding('app:d', [{ key: 'd' }], { enabled: false }))
  trie.register(binding('app:d-d', [{ key: 'd' }, { key: 'd' }]))
  assert.equal(reasonOf(trie.resolve([{ key: 'd' }], engineEligible)), 'partial')
})

test('a deeper buffer that continues nothing reports no-binding', () => {
  const trie = new ScopeTrie('app')
  trie.register(binding('app:d-d', [{ key: 'd' }, { key: 'd' }]))
  assert.equal(
    reasonOf(trie.resolve([{ key: 'd' }, { key: 'q' }], engineEligible)),
    'no-binding',
  )
})

test('only no-binding and disabled are ever produced', () => {
  const trie = new ScopeTrie('app')
  trie.register(binding('app:a', [{ key: 'a' }]))
  trie.register(binding('app:b', [{ key: 'b' }], { enabled: false }))
  trie.register(binding('app:c', [{ key: 'c' }], { when: () => false }))
  trie.register(binding('app:g-g', [{ key: 'g' }, { key: 'g' }]))
  trie.register(binding('app:leader', [{ key: 'a', ctrl: true }, { key: 's' }]))

  const chords: KeyChord[] = [
    { key: 'a' },
    { key: 'b' },
    { key: 'c' },
    { key: 'g' },
    { key: 'q' },
    { key: 'a', ctrl: true },
  ]
  const buffers: KeyChord[][] = chords.map((c) => [c])
  for (const c of chords) buffers.push([c, { key: 'g' }], [c, { key: 'q' }])

  const reasons = new Set<string>()
  for (const buffer of buffers) {
    for (const eligible of [all, engineEligible, (b: Binding) => b.enabled !== false]) {
      const r = trie.resolve(buffer, eligible)
      if (r.status === 'none') reasons.add(r.reason)
    }
  }
  assert.deepEqual([...reasons].sort(), ['disabled', 'no-binding'])
})
