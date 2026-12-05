// Fix C — engine-owned pane scopes must not desync.
//
// `setActiveScopes` replaced the whole stack without re-applying the focused
// pane's `local:<paneId>` scope, and `syncPaneScope` early-returns while the
// focused pane is unchanged — so a dropped pane scope never came back.
// `pushScope` warned that pane scopes were "a no-op" and then activated them
// anyway, and `popScope` could deactivate an engine-owned pane scope.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { KeybindingRegistry } from '../src/registry'
import { KeybindingEngine } from '../src/engine'

function engine() {
  return new KeybindingEngine(new KeybindingRegistry(), { passive: true })
}

/** Silence the one-shot pane-scope warning so test output stays readable. */
function withSilencedWarnings<T>(fn: () => T): T {
  const original = console.warn
  console.warn = () => {}
  try {
    return fn()
  } finally {
    console.warn = original
  }
}

// ── setActiveScopes ──────────────────────────────────────────────────────────

test('setActiveScopes keeps the focused pane scope', () => {
  const e = engine()
  e.setFocusedPane(5)
  assert.equal(e.isScopeActive('local:5'), true)
  e.setActiveScopes(['app'])
  assert.equal(e.isScopeActive('local:5'), true, 'engine-owned scope must survive')
  assert.equal(e.isScopeActive('app'), true)
})

test('the pane scope survives a replace and still follows focus changes', () => {
  const e = engine()
  e.setFocusedPane(5)
  e.setActiveScopes(['app'])
  e.setFocusedPane(7)
  assert.equal(e.isScopeActive('local:5'), false)
  assert.equal(e.isScopeActive('local:7'), true)
})

test('setActiveScopes still drops scopes it was asked to drop', () => {
  const e = engine()
  e.pushScope('app')
  e.setActiveScopes(['global'])
  assert.equal(e.isScopeActive('app'), false)
  assert.equal(e.isScopeActive('global'), true)
})

test('setActiveScopes does not resurrect a closed pane scope', () => {
  const e = engine()
  e.setFocusedPane(5)
  e.forgetPane(5)
  e.setActiveScopes(['app'])
  assert.equal(e.isScopeActive('local:5'), false)
})

// ── pushScope / popScope on pane scopes ──────────────────────────────────────

test('pushScope on a pane scope is a real no-op', () => {
  const e = engine()
  withSilencedWarnings(() => e.pushScope('local:5'))
  assert.equal(e.isScopeActive('local:5'), false, 'activation is engine-owned')
})

test('pushScope on a pane scope cannot fight setFocusedPane', () => {
  const e = engine()
  withSilencedWarnings(() => e.pushScope('local:5'))
  e.setFocusedPane(7)
  assert.equal(e.isScopeActive('local:5'), false, 'a stale push must not linger')
  assert.equal(e.isScopeActive('local:7'), true)
})

test('popScope cannot deactivate an engine-owned pane scope', () => {
  const e = engine()
  e.setFocusedPane(5)
  e.popScope('local:5')
  assert.equal(e.isScopeActive('local:5'), true, 'the focused pane still owns it')
})

test('popScope on an inactive pane scope stays inert', () => {
  const e = engine()
  e.setFocusedPane(7)
  e.popScope('local:5')
  assert.equal(e.isScopeActive('local:5'), false)
  assert.equal(e.isScopeActive('local:7'), true)
})

test('the pane-scope warning fires once per scope', () => {
  const e = engine()
  const warnings: string[] = []
  const original = console.warn
  console.warn = (msg: string) => warnings.push(msg)
  try {
    e.pushScope('local:5')
    e.pushScope('local:5')
    e.pushScope('local:6')
  } finally {
    console.warn = original
  }
  assert.equal(warnings.length, 2, 'once per distinct scope')
  assert.ok(warnings[0]!.includes('local:5'))
  assert.ok(warnings[1]!.includes('local:6'))
})
