import { test } from 'node:test'
import assert from 'node:assert/strict'

import { KeybindingRegistry } from '../src/registry'
import { KeybindingEngine } from '../src/engine'
import type { Binding, KeyChord } from '../src/types'

// ── Fakes ────────────────────────────────────────────────────────────────────
// The engine only reads a handful of KeyboardEvent fields and calls
// preventDefault / stopPropagation / stopImmediatePropagation, so a plain
// object models it faithfully — no DOM needed.

interface EventInit {
  key: string
  code?: string
  type?: 'keydown' | 'keyup'
  ctrl?: boolean
  meta?: boolean
  alt?: boolean
  shift?: boolean
  target?: { tagName: string; isContentEditable?: boolean } | null
  defaultPrevented?: boolean
}

class FakeKeyboardEvent {
  type: string
  key: string
  code: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
  target: { tagName: string; isContentEditable?: boolean } | null
  defaultPrevented: boolean
  propagationStopped = false
  immediateStopped = false

  constructor(init: EventInit) {
    this.type = init.type ?? 'keydown'
    this.key = init.key
    this.code = init.code ?? ''
    this.ctrlKey = !!init.ctrl
    this.metaKey = !!init.meta
    this.altKey = !!init.alt
    this.shiftKey = !!init.shift
    this.target = init.target ?? null
    this.defaultPrevented = !!init.defaultPrevented
  }

  preventDefault() {
    this.defaultPrevented = true
  }
  stopPropagation() {
    this.propagationStopped = true
  }
  stopImmediatePropagation() {
    this.propagationStopped = true
    this.immediateStopped = true
  }

  get swallowed() {
    return this.defaultPrevented && this.immediateStopped
  }
}

function key(init: EventInit): FakeKeyboardEvent {
  return new FakeKeyboardEvent(init)
}

/** Minimal event target: capture listeners run first, and an event whose
 *  stopImmediatePropagation() fired must not reach the remaining listeners. */
class FakeWindow {
  private listeners = new Map<string, Array<{ fn: (e: any) => void; capture: boolean }>>()

  addEventListener(type: string, fn: (e: any) => void, capture?: boolean) {
    const list = this.listeners.get(type) ?? []
    list.push({ fn, capture: !!capture })
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, fn: (e: any) => void, capture?: boolean) {
    const list = this.listeners.get(type) ?? []
    this.listeners.set(
      type,
      list.filter((l) => l.fn !== fn || l.capture !== !!capture),
    )
  }

  dispatch(e: FakeKeyboardEvent): FakeKeyboardEvent {
    const list = [...(this.listeners.get(e.type) ?? [])].sort(
      (a, b) => Number(b.capture) - Number(a.capture),
    )
    for (const l of list) {
      if (e.immediateStopped) break
      l.fn(e)
    }
    return e
  }
}

const asEvent = (e: FakeKeyboardEvent) => e as unknown as KeyboardEvent

// ── Fixture ──────────────────────────────────────────────────────────────────

const LEADER: KeyChord = { key: 'a', ctrl: true }
const TEXTAREA = { tagName: 'TEXTAREA' }

interface Harness {
  engine: KeybindingEngine
  registry: KeybindingRegistry
  fired: string[]
  unknown: KeyChord[][]
  press: (init: EventInit) => FakeKeyboardEvent
}

function harness(opts: { sequenceTimeoutMs?: number } = {}): Harness {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, {
    leader: { keys: [LEADER] },
    passive: true,
    sequenceTimeoutMs: opts.sequenceTimeoutMs,
  })
  const fired: string[] = []
  const unknown: KeyChord[][] = []

  const binding = (b: Omit<Binding, 'description' | 'group'>) => {
    registry.register({ description: b.id, group: 'Test', ...b })
  }
  const register = (id: string, scope: string, keys: KeyChord[]) =>
    binding({ id, scope, keys, action: () => fired.push(id) })

  // ZEM: <leader> s, plus a deeper <leader> d d sequence.
  register('global:leader-s', 'global', [LEADER, { key: 's' }])
  register('global:leader-d-d', 'global', [LEADER, { key: 'd' }, { key: 'd' }])
  // ZEMX twin of the single-chord binding.
  register('zemx:focus-right', 'zemx', [{ key: 'l' }])
  // A pane-private single-key binding, the kind that used to leak.
  register('local:5:delete', 'local:5', [{ key: 'd' }])

  engine.subscribeUnknownSequence((chords) => unknown.push(chords))

  return {
    engine,
    registry,
    fired,
    unknown,
    press: (init) => {
      const e = key(init)
      engine.handle(asEvent(e))
      return e
    },
  }
}

const leaderKey = (): EventInit => ({ key: 'a', code: 'KeyA', ctrl: true })

// ── Consumption: a taken key must not reach a pane ───────────────────────────

test('a matched binding swallows the key', () => {
  const h = harness()
  h.press(leaderKey())
  const e = h.press({ key: 's', code: 'KeyS' })
  assert.deepEqual(h.fired, ['global:leader-s'])
  assert.ok(e.swallowed, 'match must preventDefault + stopImmediatePropagation')
})

test('opening a sequence swallows the leader', () => {
  const h = harness()
  const e = h.press(leaderKey())
  assert.deepEqual(h.engine.pendingBuffer(), [LEADER])
  assert.ok(e.swallowed, 'the leader must not reach the terminal')
})

test('an unbound key inside a pending sequence is swallowed, not leaked', () => {
  const h = harness()
  h.press(leaderKey())
  const e = h.press({ key: 'q', code: 'KeyQ' })
  assert.equal(h.fired.length, 0)
  assert.deepEqual(h.engine.pendingBuffer(), [])
  assert.equal(h.unknown.length, 1, 'unknown-sequence flash still fires')
  assert.ok(e.swallowed, 'ZEM owns the keyboard, so q must not be typed')
})

test('escape cancels a pending sequence and swallows', () => {
  const h = harness()
  h.press(leaderKey())
  const e = h.press({ key: 'Escape', code: 'Escape' })
  assert.deepEqual(h.engine.pendingBuffer(), [])
  assert.equal(h.unknown.length, 0, 'cancelling must not flash as unknown')
  assert.ok(e.swallowed)
})

test('a deeper sequence resolves and swallows every chord', () => {
  const h = harness()
  const a = h.press(leaderKey())
  const b = h.press({ key: 'd', code: 'KeyD' })
  const c = h.press({ key: 'd', code: 'KeyD' })
  assert.deepEqual(h.fired, ['global:leader-d-d'])
  assert.ok(a.swallowed && b.swallowed && c.swallowed)
})

// ── No over-swallowing: ordinary typing must still pass through ──────────────

test('plain typing in an editable target passes through untouched', () => {
  const h = harness()
  const e = h.press({ key: 'x', code: 'KeyX', target: TEXTAREA })
  assert.equal(h.fired.length, 0)
  assert.equal(e.defaultPrevented, false)
  assert.equal(e.immediateStopped, false)
})

test('an unbound key outside a mode passes through untouched', () => {
  const h = harness()
  const e = h.press({ key: 'x', code: 'KeyX' })
  assert.equal(h.fired.length, 0)
  assert.equal(e.defaultPrevented, false)
  assert.equal(e.immediateStopped, false)
})

test('a suspended engine touches nothing', () => {
  const h = harness()
  h.engine.suspend()
  const e = h.press(leaderKey())
  assert.equal(e.defaultPrevented, false)
  assert.equal(e.immediateStopped, false)
  h.engine.resume()
})

// ── ZEMX is modal ────────────────────────────────────────────────────────────

test('ZEMX fires its own bindings and swallows', () => {
  const h = harness()
  h.engine.pushScope('zemx')
  const e = h.press({ key: 'l', code: 'KeyL' })
  assert.deepEqual(h.fired, ['zemx:focus-right'])
  assert.ok(e.swallowed)
})

test('ZEMX does not fall through to a pane-private binding', () => {
  const h = harness()
  h.engine.setFocusedPane(5)
  // Sanity: without ZEMX the pane binding owns `d`.
  h.press({ key: 'd', code: 'KeyD' })
  assert.deepEqual(h.fired, ['local:5:delete'])

  h.engine.pushScope('zemx')
  const e = h.press({ key: 'd', code: 'KeyD' })
  assert.deepEqual(h.fired, ['local:5:delete'], 'the pane action must not fire again')
  assert.ok(e.swallowed, 'ZEMX swallows the unbound key')
  assert.equal(h.unknown.length, 1, 'an unbound ZEMX key flashes as unknown')
  assert.deepEqual(h.unknown[0], [{ key: 'd' }])
})

test('ZEMX swallows unbound keys inside editable targets too', () => {
  const h = harness()
  h.engine.pushScope('zemx')
  const e = h.press({ key: 'x', code: 'KeyX', target: TEXTAREA })
  assert.ok(e.swallowed)
})

test('escape exits ZEMX and swallows', () => {
  const h = harness()
  h.engine.pushScope('zemx')
  const e = h.press({ key: 'Escape', code: 'Escape' })
  assert.equal(h.engine.isScopeActive('zemx'), false)
  assert.ok(e.swallowed)
  // Back to normal: an unbound key passes through again.
  const after = h.press({ key: 'x', code: 'KeyX' })
  assert.equal(after.immediateStopped, false)
})

test('a mode ignores an earlier listener that already prevented the key', () => {
  const h = harness()
  h.engine.pushScope('zemx')
  const e = h.press({ key: 'l', code: 'KeyL', defaultPrevented: true })
  assert.deepEqual(h.fired, ['zemx:focus-right'], 'ZEMX owns the keyboard')
  assert.ok(e.immediateStopped)
})

test('outside a mode the engine yields to an earlier capture listener', () => {
  const h = harness()
  const e = h.press({ key: 'x', code: 'KeyX', defaultPrevented: true })
  assert.equal(h.fired.length, 0)
  assert.equal(e.immediateStopped, false)
})

// ── keyup: a consumed keydown must not have its keyup reach a pane ───────────

test('the keyup of a consumed key is swallowed, others are not', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { leader: { keys: [LEADER] } })
  registry.register({
    id: 'global:leader-s',
    scope: 'global',
    keys: [LEADER, { key: 's' }],
    description: 'x',
    group: 'Test',
    action: () => {},
  })
  const win = new FakeWindow()
  engine.attach(win as unknown as Window & typeof globalThis)

  const down = win.dispatch(key({ ...leaderKey(), type: 'keydown' }))
  assert.ok(down.swallowed)

  const up = win.dispatch(key({ key: 'a', code: 'KeyA', ctrl: true, type: 'keyup' }))
  assert.ok(up.swallowed, 'the matching keyup must be withheld from the pane')

  const other = win.dispatch(key({ key: 'b', code: 'KeyB', type: 'keyup' }))
  assert.equal(other.immediateStopped, false, 'unrelated keyups pass through')
})

test('detach removes both listeners', () => {
  const registry = new KeybindingRegistry()
  const engine = new KeybindingEngine(registry, { leader: { keys: [LEADER] } })
  const win = new FakeWindow()
  const detach = engine.attach(win as unknown as Window & typeof globalThis)
  detach()
  const e = win.dispatch(key({ ...leaderKey(), type: 'keydown' }))
  assert.equal(e.immediateStopped, false)
})

// ── Pending-sequence timeout ─────────────────────────────────────────────────

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('a pending sequence aborts after the timeout and flashes as unknown', async () => {
  const h = harness({ sequenceTimeoutMs: 30 })
  h.press(leaderKey())
  assert.equal(h.engine.pendingBuffer().length, 1)
  await wait(60)
  assert.deepEqual(h.engine.pendingBuffer(), [])
  assert.equal(h.unknown.length, 1)
  assert.deepEqual(h.unknown[0], [LEADER])
})

test('the timeout is idle-based: each chord that keeps the sequence alive re-arms it', async () => {
  const h = harness({ sequenceTimeoutMs: 80 })
  h.press(leaderKey())
  await wait(40)
  h.press({ key: 'd', code: 'KeyD' }) // partial, buffer grows
  await wait(50) // 90ms after the leader, 50ms after the last chord
  assert.equal(h.engine.pendingBuffer().length, 2, 'still pending')
  await wait(120)
  assert.deepEqual(h.engine.pendingBuffer(), [])
})

test('a match clears the timer instead of flashing later', async () => {
  const h = harness({ sequenceTimeoutMs: 20 })
  h.press(leaderKey())
  h.press({ key: 's', code: 'KeyS' })
  assert.deepEqual(h.fired, ['global:leader-s'])
  await wait(50)
  assert.equal(h.unknown.length, 0, 'no stale unknown flash')
})

test('a timeout of 0 disables the timer', async () => {
  const h = harness({ sequenceTimeoutMs: 0 })
  h.press(leaderKey())
  await wait(40)
  assert.equal(h.engine.pendingBuffer().length, 1, 'sequence stays open')
})

test('cancelling with escape clears the timer', async () => {
  const h = harness({ sequenceTimeoutMs: 20 })
  h.press(leaderKey())
  h.press({ key: 'Escape', code: 'Escape' })
  await wait(50)
  assert.equal(h.unknown.length, 0)
})

test('setSequenceTimeout(0) removes the limit for an in-flight sequence', async () => {
  const h = harness({ sequenceTimeoutMs: 20 })
  h.engine.setSequenceTimeout(0)
  h.press(leaderKey())
  await wait(50)
  assert.equal(h.engine.pendingBuffer().length, 1, 'sequence stays open')
})

test('setSequenceTimeout applies a limit to an in-flight sequence', async () => {
  const h = harness({ sequenceTimeoutMs: 0 })
  h.press(leaderKey())
  await wait(30)
  assert.equal(h.engine.pendingBuffer().length, 1)
  h.engine.setSequenceTimeout(20)
  await wait(50)
  assert.deepEqual(h.engine.pendingBuffer(), [])
})
