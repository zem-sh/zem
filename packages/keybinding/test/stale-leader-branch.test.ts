// N1 — the stale-leader guard was unreachable, so it is gone.
//
// `handle()` used to refuse to open a sequence buffer for a non-leader partial
// unless some binding under that chord started with a non-leader key
// (`hasNonLeaderPartial`). That guard could never fail: a `partial` from
// `ScopeTrie.resolve` means the node for that chord exists and holds at least
// one binding in its subtree, and every binding in that subtree starts with the
// chord itself. So for a non-leader chord the predicate was always true.
//
// The invariant is asserted here directly against the trie's public API.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ScopeTrie } from '../src/trie'
import { KeybindingRegistry } from '../src/registry'
import { KeybindingEngine } from '../src/engine'
import { chordKey, canonicalizeSeq } from '../src/keystroke'
import type { Binding, KeyChord } from '../src/types'

const LEADER: KeyChord = { key: 'a', ctrl: true }

/** Deterministic PRNG so a failure is reproducible. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const ALPHABET = ['a', 'b', 'c', 'g', '1']

function randomChord(rand: () => number): KeyChord {
  const chord: KeyChord = { key: ALPHABET[Math.floor(rand() * ALPHABET.length)]! }
  if (rand() < 0.25) chord.ctrl = true
  if (rand() < 0.2) chord.meta = true
  if (rand() < 0.2) chord.alt = true
  if (rand() < 0.25) chord.shift = true
  return chord
}

function randomBinding(rand: () => number, i: number): Binding {
  const len = 1 + Math.floor(rand() * 3)
  const keys: KeyChord[] = []
  for (let k = 0; k < len; k++) keys.push(randomChord(rand))
  return {
    id: `rand:${i}`,
    scope: 'app',
    keys: canonicalizeSeq(keys),
    description: `random ${i}`,
    group: 'Test',
    action: () => {},
    // Cover the "terminal exists but is not eligible" partial path too.
    enabled: rand() < 0.8 ? undefined : false,
    when: rand() < 0.8 ? undefined : () => false,
  }
}

test('a non-leader partial always has a binding starting with that chord', () => {
  const rand = mulberry32(0x5eed)
  const allChords: KeyChord[] = []
  for (const key of ALPHABET) {
    for (const ctrl of [false, true]) {
      for (const meta of [false, true]) {
        for (const alt of [false, true]) {
          for (const shift of [false, true]) {
            allChords.push({ key, ctrl, meta, alt, shift })
          }
        }
      }
    }
  }

  for (let round = 0; round < 60; round++) {
    const trie = new ScopeTrie('app')
    const count = 1 + Math.floor(rand() * 8)
    for (let i = 0; i < count; i++) trie.register(randomBinding(rand, i))
    const bindings = [...trie.entries()]

    for (const eligible of [() => true, (b: Binding) => b.enabled !== false]) {
      for (const chord of allChords) {
        const r = trie.resolve([chord], eligible)
        if (r.status !== 'partial') continue
        if (chordKey(chord) === chordKey(LEADER)) continue // the leader is exempt
        const supported = bindings.some(
          (b) => b.keys.length > 0 && chordKey(b.keys[0]!) === chordKey(chord),
        )
        assert.ok(
          supported,
          `partial for ${chordKey(chord)} with no binding starting there (round ${round})`,
        )
      }
    }
  }
})

// ── Behaviour: every partial now opens the buffer ────────────────────────────

function press(engine: KeybindingEngine, chord: KeyChord) {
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
  engine.handle(ev as unknown as KeyboardEvent)
  return ev
}

test('a vim-style non-leader sequence still buffers and fires', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true, leader: { keys: [LEADER] } })
  const fired: string[] = []
  registry.register({
    id: 'global:go-top',
    scope: 'global',
    keys: [{ key: 'g' }, { key: 'g' }],
    description: 'Go to top',
    group: 'Test',
    action: () => fired.push('go-top'),
  })

  const first = press(engine, { key: 'g' })
  assert.equal(engine.pendingBuffer().length, 1, 'g opens the sequence')
  assert.ok(first.defaultPrevented, 'and is swallowed')

  press(engine, { key: 'g' })
  assert.deepEqual(fired, ['go-top'])
  assert.equal(engine.pendingBuffer().length, 0)
})

test('a leader sequence still buffers and fires', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true, leader: { keys: [LEADER] } })
  const fired: string[] = []
  registry.register({
    id: 'global:leader-s',
    scope: 'global',
    keys: [LEADER, { key: 's' }],
    description: 'x',
    group: 'Test',
    action: () => fired.push('leader-s'),
  })
  press(engine, LEADER)
  assert.equal(engine.pendingBuffer().length, 1)
  press(engine, { key: 's' })
  assert.deepEqual(fired, ['leader-s'])
})

test('a single-key binding is not treated as a prefix', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { passive: true, leader: { keys: [LEADER] } })
  const fired: string[] = []
  registry.register({
    id: 'global:plain-x',
    scope: 'global',
    keys: [{ key: 'x' }],
    description: 'x',
    group: 'Test',
    action: () => fired.push('plain-x'),
  })
  press(engine, { key: 'x' })
  assert.deepEqual(fired, ['plain-x'], 'fires immediately, no buffer')
  assert.equal(engine.pendingBuffer().length, 0)
})
