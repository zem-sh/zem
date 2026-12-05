// Fix B — pushScope / popScope are retain-counted.
//
// `popScope` used to remove a scope unconditionally, so two components holding
// the same scope through `useActiveScopes` meant the first unmount deactivated
// it for the other. Transient-mode exits stay forceful.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { KeybindingRegistry } from '../src/registry'
import { KeybindingEngine } from '../src/engine'
import type { KeyChord } from '../src/types'

function engine() {
  return new KeybindingEngine(new KeybindingRegistry(), { passive: true })
}

function press(e: KeybindingEngine, chord: KeyChord) {
  const ev = {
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
  e.handle(ev as unknown as KeyboardEvent)
  return ev
}

test('one holder: push then pop deactivates', () => {
  const e = engine()
  e.pushScope('app')
  assert.equal(e.isScopeActive('app'), true)
  e.popScope('app')
  assert.equal(e.isScopeActive('app'), false)
})

test('two holders: the first pop leaves the scope active', () => {
  const e = engine()
  e.pushScope('app')
  e.pushScope('app')
  e.popScope('app')
  assert.equal(e.isScopeActive('app'), true, 'still held by the second component')
  e.popScope('app')
  assert.equal(e.isScopeActive('app'), false)
})

test('three holders unwind one at a time', () => {
  const e = engine()
  e.pushScope('pane')
  e.pushScope('pane')
  e.pushScope('pane')
  e.popScope('pane')
  e.popScope('pane')
  assert.equal(e.isScopeActive('pane'), true)
  e.popScope('pane')
  assert.equal(e.isScopeActive('pane'), false)
})

test('a pop with no matching push still removes the scope (legacy callers)', () => {
  const e = engine()
  e.pushScope('app')
  e.popScope('app')
  e.popScope('app') // extra pop must not throw or resurrect anything
  assert.equal(e.isScopeActive('app'), false)
})

test('a push re-asserts activation after the scope was dropped elsewhere', () => {
  const e = engine()
  e.pushScope('app') // retained once
  e.setActiveScopes(['global']) // blunt replace drops it
  assert.equal(e.isScopeActive('app'), false)
  e.pushScope('app') // second holder must bring it back, not just bump the count
  assert.equal(e.isScopeActive('app'), true)
})

test('popping global never deactivates it', () => {
  const e = engine()
  e.pushScope('global')
  e.popScope('global')
  assert.equal(e.isScopeActive('global'), true)
})

// ── Mode exits stay forceful ─────────────────────────────────────────────────

test('exitTransientModes exits ZEMX even when two holders retain it', () => {
  const e = engine()
  e.pushScope('zemx')
  e.pushScope('zemx')
  e.exitTransientModes()
  assert.equal(e.isScopeActive('zemx'), false, 'a mode exit must win over holders')
})

test('escape exits ZEMX even when two holders retain it', () => {
  const e = engine()
  e.pushScope('zemx')
  e.pushScope('zemx')
  press(e, { key: 'Escape' })
  assert.equal(e.isScopeActive('zemx'), false)
})

test('a force-exited scope can be pushed again cleanly', () => {
  const e = engine()
  e.pushScope('zemx')
  e.pushScope('zemx')
  e.exitTransientModes()
  e.pushScope('zemx')
  assert.equal(e.isScopeActive('zemx'), true)
  e.popScope('zemx')
  assert.equal(e.isScopeActive('zemx'), false, 'no stale retain count left behind')
})
