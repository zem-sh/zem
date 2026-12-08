// P2-1 — emit batching and lazy snapshot building.
//
// `unregisterByPrefix` used to call `unregister` per id, so a sweep of N
// bindings emitted N times and rebuilt the whole snapshot each time. `emit()`
// also built a snapshot even when nobody was subscribed.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { KeybindingRegistry } from '../src/registry'
import type { Binding } from '../src/types'

function binding(id: string, scope = 'app'): Binding {
  return {
    id,
    scope,
    keys: [{ key: id.slice(-1) }],
    description: id,
    group: 'Test',
    action: () => {},
  }
}

test('unregisterByPrefix notifies once for the whole sweep', () => {
  const registry = new KeybindingRegistry()
  for (let i = 0; i < 5; i++) registry.register(binding(`pane:x:${i}`))
  let calls = 0
  registry.subscribe(() => calls++)
  const removed = registry.unregisterByPrefix('pane:x:')
  assert.equal(removed, 5)
  assert.equal(calls, 1, 'one notification, not one per binding')
})

test('a sweep that removes nothing does not notify', () => {
  const registry = new KeybindingRegistry()
  registry.register(binding('app:keep'))
  let calls = 0
  registry.subscribe(() => calls++)
  assert.equal(registry.unregisterByPrefix('nope:'), 0)
  assert.equal(calls, 0)
})

test('a single unregister still notifies once', () => {
  const registry = new KeybindingRegistry()
  registry.register(binding('app:one'))
  let calls = 0
  registry.subscribe(() => calls++)
  assert.equal(registry.unregister('app:one'), true)
  assert.equal(calls, 1)
})

test('the snapshot stays correct when nothing is subscribed', () => {
  const registry = new KeybindingRegistry()
  registry.register(binding('app:one'))
  registry.register(binding('app:two'))
  const before = registry.snapshot()
  assert.equal(before.bindings.length, 2)
  registry.unregisterByPrefix('app:')
  const after = registry.snapshot()
  assert.equal(after.bindings.length, 0, 'rebuilt lazily on the next read')
  assert.notEqual(before, after, 'cache was invalidated')
})

test('subscribers still receive a snapshot built after the mutation', () => {
  const registry = new KeybindingRegistry()
  const seen: number[] = []
  registry.subscribe((snap) => seen.push(snap.bindings.length))
  registry.register(binding('app:one'))
  registry.register(binding('app:two'))
  registry.unregister('app:one')
  assert.deepEqual(seen, [1, 2, 1])
})

test('overrides survive a batched sweep', () => {
  const registry = new KeybindingRegistry()
  registry.register(binding('pane:x:1'))
  registry.setOverride('pane:x:1', [{ key: 'z' }])
  registry.unregisterByPrefix('pane:x:')
  registry.register(binding('pane:x:1'))
  assert.deepEqual(registry.get('pane:x:1')?.keys, [{ key: 'z' }])
})
