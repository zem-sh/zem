// P2-3 / P2-4 — chordKey allocation and the editable fast path.
//
// `chordKey` built an array, filtered it and joined it on every trie lookup.
// `handle()` built a chord before the editable pass-through check, i.e. for
// every keystroke typed into a terminal.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { chordKey, canonicalizeChord } from '../src/keystroke'
import { KeybindingRegistry } from '../src/registry'
import { KeybindingEngine } from '../src/engine'
import type { KeyChord } from '../src/types'

// ── chordKey keeps its exact previous output ─────────────────────────────────

/** The implementation this replaced: `[mods…, key].filter(Boolean).join("+")`. */
function previousChordKey(c: KeyChord): string {
  return [c.ctrl ? 'C' : '', c.meta ? 'M' : '', c.alt ? 'A' : '', c.shift ? 'S' : '', c.key]
    .filter(Boolean)
    .join('+')
}

const CHORDS: KeyChord[] = []
for (const key of ['a', 'A', 'escape', ' ', 'arrowup', '{', '?', '']) {
  for (const ctrl of [false, true]) {
    for (const meta of [false, true]) {
      for (const alt of [false, true]) {
        for (const shift of [false, true]) {
          CHORDS.push({ key, ctrl, meta, alt, shift })
        }
      }
    }
  }
}

test('chordKey is byte-identical to the previous implementation', () => {
  for (const chord of CHORDS) {
    assert.equal(chordKey(chord), previousChordKey(chord), JSON.stringify(chord))
  }
})

test('chordKey output for the shapes that actually occur', () => {
  assert.equal(chordKey({ key: 'a' }), 'a')
  assert.equal(chordKey({ key: 'a', ctrl: true }), 'C+a')
  assert.equal(chordKey({ key: 's', ctrl: true, shift: true }), 'C+S+s')
  assert.equal(chordKey({ key: 'o', meta: true }), 'M+o')
  assert.equal(chordKey({ key: '' }), '')
  assert.equal(chordKey({ key: '', ctrl: true }), 'C')
})

test('canonicalized chords still key the trie the same way', () => {
  assert.equal(chordKey(canonicalizeChord({ key: '[', shift: true })), '{')
  assert.equal(chordKey(canonicalizeChord({ key: '?', shift: true })), '?')
  assert.equal(chordKey(canonicalizeChord({ key: 'S', shift: true })), 'S+s')
})

// ── The editable fast path ───────────────────────────────────────────────────

const TEXTAREA = { tagName: 'TEXTAREA' }

function press(engine: KeybindingEngine, init: Partial<KeyChord> & { key: string }, target: unknown = TEXTAREA) {
  const ev = {
    type: 'keydown',
    key: init.key,
    code: '',
    ctrlKey: !!init.ctrl,
    metaKey: !!init.meta,
    altKey: !!init.alt,
    shiftKey: !!init.shift,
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

test('plain typing in a field passes through with a modified leader', () => {
  const engine = new KeybindingEngine(new KeybindingRegistry(), { passive: true })
  const e = press(engine, { key: 'a' })
  assert.equal(e.defaultPrevented, false)
})

test('a modified chord in a field still dispatches', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true })
  const fired: string[] = []
  registry.register({
    id: 'global:save',
    scope: 'global',
    keys: [{ key: 's', meta: true }],
    description: 'save',
    group: 'Test',
    action: () => fired.push('save'),
  })
  press(engine, { key: 's', meta: true })
  assert.deepEqual(fired, ['save'])
})

test('escape in a field still dispatches', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true })
  const fired: string[] = []
  registry.register({
    id: 'global:esc',
    scope: 'global',
    keys: [{ key: 'escape' }],
    description: 'esc',
    group: 'Test',
    action: () => fired.push('esc'),
  })
  press(engine, { key: 'Escape' })
  assert.deepEqual(fired, ['esc'])
})

test('an unmodified leader is not short-circuited by the fast path', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, {
    passive: true,
    leader: { keys: [{ key: 'a' }] },
  })
  registry.register({
    id: 'global:leader-s',
    scope: 'global',
    keys: [{ key: 'a' }, { key: 's' }],
    description: 'x',
    group: 'Test',
    action: () => {},
  })
  const e = press(engine, { key: 'a' })
  assert.equal(e.defaultPrevented, true, 'the leader must still open a sequence')
  assert.equal(engine.pendingBuffer().length, 1)
})

test('setLeader re-evaluates the fast-path flag', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true })
  registry.register({
    id: 'global:leader-s',
    scope: 'global',
    keys: [{ key: 'a' }, { key: 's' }],
    description: 'x',
    group: 'Test',
    action: () => {},
  })
  // Default leader is Ctrl+A, so plain `a` in a field passes through…
  assert.equal(press(engine, { key: 'a' }).defaultPrevented, false)
  // …until the leader itself becomes plain `a`, which must open the sequence.
  engine.setLeader({ keys: [{ key: 'a' }] })
  assert.equal(press(engine, { key: 'a' }).defaultPrevented, true)
  assert.equal(engine.pendingBuffer().length, 1)
})
