// N2 — leader chords are canonicalized.
//
// `resolveLeaderConfig` handed the configured chords through untouched, while
// bindings and KeyboardEvents are canonicalized. A leader declared as
// `{ key: "A", shift: true }` therefore produced a chord key of `S+A`, which no
// real keypress can ever produce — the leader silently never fired.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { resolveLeaderConfig, isLeaderChord, DEFAULT_LEADER } from '../src/leader'
import { eventToChord, chordKey } from '../src/keystroke'
import { KeybindingRegistry } from '../src/registry'
import { KeybindingEngine } from '../src/engine'
import type { KeyChord } from '../src/types'

test('an uppercase letter leader canonicalizes to shift + lower-case', () => {
  const cfg = resolveLeaderConfig({ keys: [{ key: 'A', shift: true }] })
  assert.deepEqual(cfg.keys, [{ key: 'a', shift: true }])
})

test('a shifted-symbol leader drops its redundant shift', () => {
  assert.deepEqual(resolveLeaderConfig({ keys: [{ key: '?', shift: true }] }).keys, [
    { key: '?' },
  ])
  assert.deepEqual(resolveLeaderConfig({ keys: [{ key: '[', shift: true }] }).keys, [
    { key: '{' },
  ])
})

test('an already-canonical leader is unchanged', () => {
  assert.deepEqual(resolveLeaderConfig({ keys: [DEFAULT_LEADER] }).keys, [DEFAULT_LEADER])
  assert.deepEqual(resolveLeaderConfig({ keys: [{ key: ' ', ctrl: true }] }).keys, [
    { key: ' ', ctrl: true },
  ])
})

test('an empty config still falls back to the default leader', () => {
  assert.deepEqual(resolveLeaderConfig().keys, [DEFAULT_LEADER])
  assert.deepEqual(resolveLeaderConfig({ keys: [] }).keys, [DEFAULT_LEADER])
})

test('a non-canonical leader now matches the chord the user types', () => {
  const cfg = resolveLeaderConfig({ keys: [{ key: 'A', shift: true }] })
  const typed = eventToChord({ key: 'A', shiftKey: true } as KeyboardEvent)
  assert.equal(isLeaderChord(typed, cfg), true)
  assert.equal(chordKey(cfg.keys[0]!), chordKey(typed))
})

// ── End to end through the engine ────────────────────────────────────────────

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

test('a sequence declared with a non-canonical leader opens on the real key', () => {
  const registry = new KeybindingRegistry()
  const leader: KeyChord = { key: 'A', shift: true }
  const engine = new KeybindingEngine(registry, { passive: true, leader: { keys: [leader] } })
  const fired: string[] = []
  registry.register({
    id: 'global:leader-s',
    scope: 'global',
    keys: [leader, { key: 's' }],
    description: 'x',
    group: 'Test',
    action: () => fired.push('leader-s'),
  })

  press(engine, { key: 'A', shift: true })
  assert.equal(engine.pendingBuffer().length, 1, 'the leader must open the sequence')
  press(engine, { key: 's' })
  assert.deepEqual(fired, ['leader-s'])
})

test('setLeader canonicalizes too', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true })
  engine.setLeader({ keys: [{ key: 'A', shift: true }] })
  registry.register({
    id: 'global:leader-s',
    scope: 'global',
    keys: [{ key: 'a', shift: true }, { key: 's' }],
    description: 'x',
    group: 'Test',
    action: () => {},
  })
  press(engine, { key: 'A', shift: true })
  assert.equal(engine.pendingBuffer().length, 1)
})
