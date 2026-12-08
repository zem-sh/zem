// Ambiguous prefixes — a binding that is also the prefix of a longer one waits
// out the sequence timeout before firing.
//
// Before this, `ScopeTrie.resolve` returned `match` as soon as an eligible
// terminal binding sat at the typed buffer, even when children continued from
// the same node — so `<leader> d` fired instantly and `<leader> d d` was
// unreachable. Such a result is now `ambiguous`: the engine holds the binding,
// and the timeout decides.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ScopeTrie } from '../src/trie'
import { KeybindingRegistry } from '../src/registry'
import { KeybindingEngine } from '../src/engine'
import type { Binding, KeyChord } from '../src/types'

const LEADER: KeyChord = { key: 'a', ctrl: true }
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ── Trie level ───────────────────────────────────────────────────────────────

const binding = (id: string, keys: KeyChord[], extra: Partial<Binding> = {}): Binding => ({
  id,
  scope: 'app',
  keys,
  description: id,
  group: 'Test',
  action: () => {},
  ...extra,
})

const ctx = {
  event: {} as KeyboardEvent,
  scope: 'app' as const,
  focusedPaneId: null,
  activeScopes: ['app'],
}
const eligible = (b: Binding) => b.enabled !== false && (b.when ? b.when(ctx) : true)

test('an exact match with no continuation is a plain match', () => {
  const trie = new ScopeTrie('app')
  trie.register(binding('app:d', [{ key: 'd' }]))
  assert.equal(trie.resolve([{ key: 'd' }], eligible).status, 'match')
})

test('an exact match that also continues is ambiguous', () => {
  const trie = new ScopeTrie('app')
  trie.register(binding('app:d', [{ key: 'd' }]))
  trie.register(binding('app:d-d', [{ key: 'd' }, { key: 'd' }]))
  const r = trie.resolve([{ key: 'd' }], eligible)
  assert.equal(r.status, 'ambiguous')
  assert.equal(r.status === 'ambiguous' ? r.binding.id : '', 'app:d')
})

test('ambiguity reaches through a deeper grandchild', () => {
  const trie = new ScopeTrie('app')
  trie.register(binding('app:d', [{ key: 'd' }]))
  trie.register(binding('app:d-t-p', [{ key: 'd' }, { key: 't' }, { key: 'p' }]))
  assert.equal(trie.resolve([{ key: 'd' }], eligible).status, 'ambiguous')
})

test('a disabled continuation does not make the prefix ambiguous', () => {
  const trie = new ScopeTrie('app')
  trie.register(binding('app:d', [{ key: 'd' }]))
  trie.register(binding('app:d-d', [{ key: 'd' }, { key: 'd' }], { enabled: false }))
  assert.equal(trie.resolve([{ key: 'd' }], eligible).status, 'match')
})

test('a when-false continuation does not make the prefix ambiguous', () => {
  const trie = new ScopeTrie('app')
  trie.register(binding('app:d', [{ key: 'd' }]))
  trie.register(binding('app:d-d', [{ key: 'd' }, { key: 'd' }], { when: () => false }))
  assert.equal(trie.resolve([{ key: 'd' }], eligible).status, 'match')
})

// ── Engine level ─────────────────────────────────────────────────────────────

interface Harness {
  engine: KeybindingEngine
  fired: string[]
  unknown: KeyChord[][]
  press: (chord: KeyChord, target?: unknown) => { defaultPrevented: boolean }
}

function harness(opts: { sequenceTimeoutMs?: number; prefixWhen?: () => boolean } = {}): Harness {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, {
    passive: true,
    leader: { keys: [LEADER] },
    sequenceTimeoutMs: opts.sequenceTimeoutMs ?? 20,
  })
  const fired: string[] = []
  const unknown: KeyChord[][] = []

  registry.register({
    id: 'global:prefix',
    scope: 'global',
    keys: [LEADER, { key: 'd' }],
    description: 'prefix',
    group: 'Test',
    action: () => fired.push('prefix'),
    when: opts.prefixWhen,
  })
  registry.register({
    id: 'global:longer',
    scope: 'global',
    keys: [LEADER, { key: 'd' }, { key: 'd' }],
    description: 'longer',
    group: 'Test',
    action: () => fired.push('longer'),
  })
  registry.register({
    id: 'global:q',
    scope: 'global',
    keys: [{ key: 'q' }],
    description: 'q',
    group: 'Test',
    action: () => fired.push('q'),
  })
  engine.subscribeUnknownSequence((chords) => unknown.push(chords))

  return {
    engine,
    fired,
    unknown,
    press: (chord, target = null) => {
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
    },
  }
}

test('an ambiguous prefix waits instead of firing', () => {
  const h = harness()
  h.press(LEADER)
  const e = h.press({ key: 'd' })
  assert.deepEqual(h.fired, [], 'nothing fires while a continuation is possible')
  assert.equal(h.engine.pendingBuffer().length, 2, 'the buffer stays open')
  assert.equal(e.defaultPrevented, true, 'and the key is swallowed')
})

test('the prefix fires when the timeout runs out', async () => {
  const h = harness()
  h.press(LEADER)
  h.press({ key: 'd' })
  await wait(60)
  assert.deepEqual(h.fired, ['prefix'])
  assert.equal(h.engine.pendingBuffer().length, 0)
  assert.equal(h.unknown.length, 0, 'a held match is not an unknown sequence')
})

test('the longer sequence wins when it is typed', async () => {
  const h = harness()
  h.press(LEADER)
  h.press({ key: 'd' })
  h.press({ key: 'd' })
  assert.deepEqual(h.fired, ['longer'], 'only the longer binding runs')
  await wait(60)
  assert.deepEqual(h.fired, ['longer'], 'and the held prefix never fires afterwards')
})

test('a chord that continues nothing runs the prefix and is then re-dispatched', () => {
  const h = harness()
  h.press(LEADER)
  h.press({ key: 'd' })
  h.press({ key: 'q' })
  assert.deepEqual(h.fired, ['prefix', 'q'], 'no keystroke is lost')
  assert.equal(h.unknown.length, 0)
})

test('escape cancels a held prefix without firing it', async () => {
  const h = harness()
  h.press(LEADER)
  h.press({ key: 'd' })
  h.press({ key: 'Escape' })
  assert.deepEqual(h.fired, [])
  await wait(60)
  assert.deepEqual(h.fired, [], 'cancelling must not run it later either')
})

test('suspending drops a held prefix', async () => {
  const h = harness()
  h.press(LEADER)
  h.press({ key: 'd' })
  h.engine.suspend()
  h.engine.resume()
  await wait(60)
  assert.deepEqual(h.fired, [])
})

test('a when guard that goes false while waiting suppresses the fire', async () => {
  let allowed = true
  const h = harness({ prefixWhen: () => allowed })
  h.press(LEADER)
  h.press({ key: 'd' })
  allowed = false
  await wait(60)
  assert.deepEqual(h.fired, [], 'eligibility is re-checked at fire time')
  assert.equal(h.engine.pendingBuffer().length, 0)
})

test('with the timeout disabled an ambiguous prefix fires immediately', () => {
  const h = harness({ sequenceTimeoutMs: 0 })
  h.press(LEADER)
  h.press({ key: 'd' })
  assert.deepEqual(h.fired, ['prefix'], 'nothing to wait for')
  assert.equal(h.engine.pendingBuffer().length, 0)
})

test('a non-leader ambiguous prefix behaves the same', async () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, {
    passive: true,
    leader: { keys: [LEADER] },
    sequenceTimeoutMs: 20,
  })
  const fired: string[] = []
  registry.register({
    id: 'global:g',
    scope: 'global',
    keys: [{ key: 'g' }],
    description: 'g',
    group: 'Test',
    action: () => fired.push('g'),
  })
  registry.register({
    id: 'global:g-g',
    scope: 'global',
    keys: [{ key: 'g' }, { key: 'g' }],
    description: 'g g',
    group: 'Test',
    action: () => fired.push('g-g'),
  })
  const press = (chord: KeyChord) => {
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
  }

  press({ key: 'g' })
  assert.deepEqual(fired, [])
  press({ key: 'g' })
  assert.deepEqual(fired, ['g-g'])
})

test('an unambiguous prefix still fires immediately', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, {
    passive: true,
    leader: { keys: [LEADER] },
    sequenceTimeoutMs: 20,
  })
  const fired: string[] = []
  registry.register({
    id: 'global:s',
    scope: 'global',
    keys: [LEADER, { key: 's' }],
    description: 's',
    group: 'Test',
    action: () => fired.push('s'),
  })
  const ev = {
    type: 'keydown',
    key: 'a',
    code: '',
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: null,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    stopPropagation() {},
    stopImmediatePropagation() {},
  }
  engine.handle(ev as unknown as KeyboardEvent)
  const ev2 = { ...ev, key: 's', ctrlKey: false, preventDefault() { this.defaultPrevented = true } }
  engine.handle(ev2 as unknown as KeyboardEvent)
  assert.deepEqual(fired, ['s'], 'no waiting when nothing continues')
  assert.equal(engine.pendingBuffer().length, 0)
})
