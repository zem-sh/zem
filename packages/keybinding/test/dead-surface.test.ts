// D1–D10 — the dead API surface is gone.
//
// Every one of these had zero callers in `zem` and in `base` (pane packages reach
// the engine through the `window.__zemKeybindingEngine` bridge, so an untyped
// call would still have shown up in a grep). `force` was the worst of them: it
// was documented in the type, in the scope-priority note and in the README, and
// nothing ever read it — so a binding asking to "bypass scope priority" silently
// did not.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { KeybindingRegistry } from '../src/registry'
import { ScopeTrie } from '../src/trie'
import type { Binding } from '../src/types'

const REMOVED_REGISTRY_METHODS = [
  'update',
  'toggle',
  'override',
  'clearAllOverrides',
  'clearScope',
  'defaultKeys',
  'groups',
] as const

const REMOVED_TRIE_METHODS = [
  'isPrefix',
  'conflictsWith',
  'hasNonLeaderBindingWithPrefix',
] as const

test('the removed registry methods are gone', () => {
  const registry = new KeybindingRegistry()
  for (const name of REMOVED_REGISTRY_METHODS) {
    assert.equal(
      (registry as unknown as Record<string, unknown>)[name],
      undefined,
      `registry.${name} should not exist`,
    )
  }
})

test('the removed trie methods are gone', () => {
  const trie = new ScopeTrie('app')
  for (const name of REMOVED_TRIE_METHODS) {
    assert.equal(
      (trie as unknown as Record<string, unknown>)[name],
      undefined,
      `ScopeTrie.${name} should not exist`,
    )
  }
})

// ── The surface that stays must still work ───────────────────────────────────

const binding = (id: string, keys: Binding['keys'], group = 'Test'): Binding => ({
  id,
  scope: 'app',
  keys,
  description: id,
  group,
  action: () => {},
})

test('register / get / all / unregister still behave', () => {
  const registry = new KeybindingRegistry()
  registry.register(binding('app:one', [{ key: 'a' }]))
  registry.register(binding('app:two', [{ key: 'b' }]))
  assert.equal(registry.all().length, 2)
  assert.equal(registry.get('app:one')?.description, 'app:one')
  assert.equal(registry.unregister('app:one'), true)
  assert.equal(registry.unregister('app:one'), false)
  assert.equal(registry.all().length, 1)
})

test('unregisterByPrefix still sweeps by id prefix', () => {
  const registry = new KeybindingRegistry()
  registry.register(binding('pane:x:1', [{ key: 'a' }]))
  registry.register(binding('pane:x:2', [{ key: 'b' }]))
  registry.register(binding('app:keep', [{ key: 'c' }]))
  assert.equal(registry.unregisterByPrefix('pane:x:'), 2)
  assert.equal(registry.all().length, 1)
})

test('overrides still round-trip without the removed accessors', () => {
  const registry = new KeybindingRegistry()
  registry.register(binding('app:one', [{ key: 'a' }]))
  assert.equal(registry.setOverride('app:one', [{ key: 'z' }]), true)
  assert.deepEqual(registry.get('app:one')?.keys, [{ key: 'z' }])
  assert.equal(registry.clearOverride('app:one'), true)
  assert.deepEqual(registry.get('app:one')?.keys, [{ key: 'a' }])
  // The declared default survives in the snapshot even though `defaultKeys`
  // is gone — that is where the settings UI reads it from.
  assert.deepEqual(registry.snapshot().defaults['app:one'], [{ key: 'a' }])
})

test('setOverrides still replaces the whole set', () => {
  const registry = new KeybindingRegistry()
  registry.register(binding('app:one', [{ key: 'a' }]))
  registry.register(binding('app:two', [{ key: 'b' }]))
  registry.setOverrides({ 'app:one': [{ key: 'z' }] })
  assert.deepEqual(registry.get('app:one')?.keys, [{ key: 'z' }])
  assert.deepEqual(registry.get('app:two')?.keys, [{ key: 'b' }])
  registry.setOverrides({})
  assert.deepEqual(registry.get('app:one')?.keys, [{ key: 'a' }])
})

test('scope / peekScope / forgetScope still behave', () => {
  const registry = new KeybindingRegistry()
  assert.ok(registry.scope('local:5'))
  assert.ok(registry.peekScope('local:5'))
  registry.forgetScope('local:5')
  assert.equal(registry.peekScope('local:5'), undefined)
})

test('the snapshot and subscribe contract is unchanged', () => {
  const registry = new KeybindingRegistry()
  const seen: number[] = []
  const unsubscribe = registry.subscribe((snap) => seen.push(snap.bindings.length))
  registry.register(binding('app:one', [{ key: 'a' }]))
  registry.register(binding('app:two', [{ key: 'b' }]))
  unsubscribe()
  registry.register(binding('app:three', [{ key: 'c' }]))
  assert.deepEqual(seen, [1, 2])
  assert.equal(registry.snapshot().bindings.length, 3)
})
