// Fix A — an unrecognised scope must never outrank a known one.
//
// `scopeRank` used to return `SCOPE_PRIORITY.indexOf(scope)`, i.e. -1 for
// anything it did not know, and `orderedScopes` sorts ascending — so an unknown
// scope sorted above `zemx` and could shadow every app-level mode.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { SCOPE_PRIORITY, scopeRank } from '../src/types'
import { orderedScopes, KeybindingRegistry } from '../src/registry'
import { KeybindingEngine } from '../src/engine'
import type { KeyChord } from '../src/types'

test('known scopes keep their declared ranks', () => {
  SCOPE_PRIORITY.forEach((scope, i) => {
    assert.equal(scopeRank(scope), i, scope)
  })
})

test('pane-private local scopes rank as local', () => {
  assert.equal(scopeRank('local:5'), scopeRank('local'))
  assert.equal(scopeRank('local:1234'), scopeRank('local'))
})

test('an unknown scope ranks last, not above zemx', () => {
  assert.equal(scopeRank('workspace'), SCOPE_PRIORITY.length)
  assert.ok(scopeRank('workspace') > scopeRank('global'))
  assert.ok(scopeRank('workspace') > scopeRank('zemx'))
})

test('orderedScopes puts unknown scopes after every known scope', () => {
  assert.deepEqual(orderedScopes(['workspace', 'global', 'zemx', 'app']), [
    'zemx',
    'app',
    'global',
    'workspace',
  ])
})

test('unknown scopes keep insertion order among themselves', () => {
  assert.deepEqual(orderedScopes(['zeta', 'alpha', 'global']), [
    'global',
    'zeta',
    'alpha',
  ])
})

// ── Engine-level: an unknown scope cannot hijack a key ───────────────────────

function press(engine: KeybindingEngine, chord: KeyChord) {
  const e = {
    type: 'keydown',
    key: chord.key,
    code: '',
    ctrlKey: !!chord.ctrl,
    metaKey: !!chord.meta,
    altKey: !!chord.alt,
    shiftKey: !!chord.shift,
    target: null,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    stopPropagation() {},
    stopImmediatePropagation() {},
  }
  engine.handle(e as unknown as KeyboardEvent)
  return e
}

test('a global binding wins over the same key in an unknown scope', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true })
  const fired: string[] = []
  registry.register({
    id: 'global:x',
    scope: 'global',
    keys: [{ key: 'x' }],
    description: 'x',
    group: 'Test',
    action: () => fired.push('global'),
  })
  registry.register({
    id: 'workspace:x',
    scope: 'workspace',
    keys: [{ key: 'x' }],
    description: 'x',
    group: 'Test',
    action: () => fired.push('workspace'),
  })
  engine.pushScope('workspace')
  press(engine, { key: 'x' })
  assert.deepEqual(fired, ['global'], 'the unknown scope must not shadow global')
})

test('ZEMX still outranks an unknown scope', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true })
  const fired: string[] = []
  registry.register({
    id: 'zemx:l',
    scope: 'zemx',
    keys: [{ key: 'l' }],
    description: 'l',
    group: 'Test',
    action: () => fired.push('zemx'),
  })
  registry.register({
    id: 'workspace:l',
    scope: 'workspace',
    keys: [{ key: 'l' }],
    description: 'l',
    group: 'Test',
    action: () => fired.push('workspace'),
  })
  engine.pushScope('workspace')
  engine.pushScope('zemx')
  press(engine, { key: 'l' })
  assert.deepEqual(fired, ['zemx'])
})
