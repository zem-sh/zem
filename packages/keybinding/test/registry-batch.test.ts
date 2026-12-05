// `registry.batch()` — defer notifications across a group of mutations.
//
// `registerBuiltins` / `registerPaneBindings` in apps/web sweep three id
// prefixes and then register ~90 bindings; without batching that is one full
// snapshot rebuild (and one subscriber notification) per mutation.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { KeybindingRegistry } from '../src/registry'
import type { Binding } from '../src/types'

const binding = (id: string, key = 'a'): Binding => ({
  id,
  scope: 'app',
  keys: [{ key }],
  description: id,
  group: 'Test',
  action: () => {},
})

test('a batch notifies once for many mutations', () => {
  const registry = new KeybindingRegistry()
  let calls = 0
  registry.subscribe(() => calls++)
  registry.batch(() => {
    for (let i = 0; i < 10; i++) registry.register(binding(`app:${i}`, String(i)))
    registry.unregisterByPrefix('app:1')
  })
  assert.equal(calls, 1)
  assert.equal(registry.all().length, 9, 'ten registered, one swept')
})

test('a batch that changes nothing does not notify', () => {
  const registry = new KeybindingRegistry()
  let calls = 0
  registry.subscribe(() => calls++)
  registry.batch(() => {
    registry.unregisterByPrefix('nothing:')
  })
  assert.equal(calls, 0)
})

test('mutations outside a batch still notify immediately', () => {
  const registry = new KeybindingRegistry()
  let calls = 0
  registry.subscribe(() => calls++)
  registry.register(binding('app:one'))
  assert.equal(calls, 1)
  registry.batch(() => registry.register(binding('app:two')))
  assert.equal(calls, 2)
  registry.register(binding('app:three'))
  assert.equal(calls, 3)
})

test('reads inside a batch see fresh state', () => {
  const registry = new KeybindingRegistry()
  let seenInside = -1
  registry.batch(() => {
    registry.register(binding('app:one'))
    seenInside = registry.snapshot().bindings.length
  })
  assert.equal(seenInside, 1, 'the snapshot is invalidated, not frozen')
})

test('nested batches flush once at the outermost level', () => {
  const registry = new KeybindingRegistry()
  let calls = 0
  registry.subscribe(() => calls++)
  registry.batch(() => {
    registry.register(binding('app:one'))
    registry.batch(() => {
      registry.register(binding('app:two'))
      registry.register(binding('app:three'))
    })
    assert.equal(calls, 0, 'the inner batch must not flush')
  })
  assert.equal(calls, 1)
  assert.equal(registry.all().length, 3)
})

test('a throwing batch still flushes what changed', () => {
  const registry = new KeybindingRegistry()
  let calls = 0
  registry.subscribe(() => calls++)
  assert.throws(() => {
    registry.batch(() => {
      registry.register(binding('app:one'))
      throw new Error('boom')
    })
  }, /boom/)
  assert.equal(calls, 1, 'subscribers still learn about the partial mutation')
  assert.equal(registry.all().length, 1)
  // And the registry is usable afterwards — no stuck batch depth.
  registry.register(binding('app:two'))
  assert.equal(calls, 2)
})

test('overrides inside a batch are applied and flushed once', () => {
  const registry = new KeybindingRegistry()
  registry.register(binding('app:one', 'a'))
  registry.register(binding('app:two', 'b'))
  let calls = 0
  registry.subscribe(() => calls++)
  registry.batch(() => {
    registry.setOverride('app:one', [{ key: 'z' }])
    registry.setOverride('app:two', [{ key: 'y' }])
  })
  assert.equal(calls, 1)
  assert.deepEqual(registry.get('app:one')?.keys, [{ key: 'z' }])
  assert.deepEqual(registry.get('app:two')?.keys, [{ key: 'y' }])
})

test('a whole-set override inside a batch still replaces and flushes once', () => {
  const registry = new KeybindingRegistry()
  registry.register(binding('app:one', 'a'))
  registry.register(binding('app:two', 'b'))
  registry.setOverride('app:one', [{ key: 'z' }])
  let calls = 0
  registry.subscribe(() => calls++)
  registry.batch(() => {
    // `setOverrides` replaces the entire set, so `app:one` falls back to its
    // declared default — that is its documented behaviour, batched or not.
    registry.setOverrides({ 'app:two': [{ key: 'y' }] })
  })
  assert.equal(calls, 1)
  assert.deepEqual(registry.get('app:one')?.keys, [{ key: 'a' }])
  assert.deepEqual(registry.get('app:two')?.keys, [{ key: 'y' }])
})
