// P2-2 — resolving against a scope must not create a trie, and a closed pane's
// trie must not linger.
//
// `registry.scope()` created a trie on demand, so every pane that ever held
// focus left one in the map — and `get` / `register` / `unregister` / `all` /
// `unregisterByPrefix` all walk every trie.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { KeybindingRegistry } from '../src/registry'
import { KeybindingEngine } from '../src/engine'
import type { KeyChord } from '../src/types'

function press(engine: KeybindingEngine, chord: KeyChord, target: unknown = null) {
  const ev = {
    type: 'keydown',
    key: chord.key,
    code: '',
    ctrlKey: !!chord.ctrl,
    metaKey: !!chord.meta,
    altKey: !!chord.alt,
    shiftKey: !!chord.shift,
    target,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    stopPropagation() {},
    stopImmediatePropagation() {},
  }
  engine.handle(ev as unknown as KeyboardEvent)
  return ev
}

test('focusing a pane with no bindings does not create a trie', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true })
  engine.setFocusedPane(9)
  press(engine, { key: 'x' })
  assert.equal(registry.peekScope('local:9'), undefined)
})

test('nextBindings / nextChords do not create tries either', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true })
  engine.setFocusedPane(9)
  engine.nextBindings([])
  engine.nextChords([])
  assert.equal(registry.peekScope('local:9'), undefined)
})

test('a closed pane leaves no trie behind', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true })
  registry.register({
    id: 'local:5:delete',
    scope: 'local:5',
    keys: [{ key: 'd' }],
    description: 'd',
    group: 'Test',
    action: () => {},
  })
  engine.setFocusedPane(5)
  assert.ok(registry.peekScope('local:5'), 'created by the registration')

  engine.forgetPane(5)
  assert.equal(registry.peekScope('local:5'), undefined, 'dropped on close')
  assert.equal(registry.get('local:5:delete'), undefined)
})

test('forgetScope keeps a scope that still holds bindings', () => {
  const registry = new KeybindingRegistry()
  registry.register({
    id: 'local:5:delete',
    scope: 'local:5',
    keys: [{ key: 'd' }],
    description: 'd',
    group: 'Test',
    action: () => {},
  })
  registry.forgetScope('local:5')
  assert.ok(registry.peekScope('local:5'), 'bindings must not vanish silently')
})

test('forgetScope on an unknown scope is a no-op', () => {
  const registry = new KeybindingRegistry()
  registry.forgetScope('local:404')
  assert.equal(registry.peekScope('local:404'), undefined)
})

test('a pane scope can be recreated after being forgotten', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true })
  engine.setFocusedPane(5)
  engine.forgetPane(5)
  registry.register({
    id: 'local:5:delete',
    scope: 'local:5',
    keys: [{ key: 'd' }],
    description: 'd',
    group: 'Test',
    action: () => {},
  })
  const fired: string[] = []
  registry.register({
    id: 'local:5:again',
    scope: 'local:5',
    keys: [{ key: 'e' }],
    description: 'e',
    group: 'Test',
    action: () => fired.push('again'),
  })
  engine.setFocusedPane(5)
  press(engine, { key: 'e' })
  assert.deepEqual(fired, ['again'])
})

test('the fixed scopes are still pre-created', () => {
  const registry = new KeybindingRegistry()
  for (const scope of ['zemx', 'global', 'app', 'pane', 'local']) {
    assert.ok(registry.peekScope(scope), scope)
  }
})

test('scope() still creates on demand for callers that want it', () => {
  const registry = new KeybindingRegistry()
  assert.equal(registry.peekScope('local:77'), undefined)
  assert.ok(registry.scope('local:77'))
  assert.ok(registry.peekScope('local:77'))
})
