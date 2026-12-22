import { test } from 'node:test'
import assert from 'node:assert/strict'

import { KeybindingRegistry } from '../src/registry'
import { KeybindingEngine } from '../src/engine'
import { chordToSpec, eventToChord, formatChord, parseSpec } from '../src/keystroke'
import type { KeyChord } from '../src/types'

function press(
  engine: KeybindingEngine,
  event: { key: string; ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean; target?: unknown },
) {
  const ev = {
    type: 'keydown',
    key: event.key,
    code: '',
    ctrlKey: !!event.ctrl,
    metaKey: !!event.meta,
    altKey: !!event.alt,
    shiftKey: !!event.shift,
    target: event.target ?? null,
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

test('standalone modifier key events normalize to a key chord', () => {
  assert.deepEqual(eventToChord({ key: 'Control', ctrlKey: true } as KeyboardEvent), { key: 'control' })
  assert.deepEqual(eventToChord({ key: 'Meta', metaKey: true } as KeyboardEvent), { key: 'meta' })
  assert.deepEqual(eventToChord({ key: 'Alt', altKey: true } as KeyboardEvent), { key: 'alt' })
  assert.deepEqual(eventToChord({ key: 'Shift', shiftKey: true } as KeyboardEvent), { key: 'shift' })
  assert.deepEqual(eventToChord({ key: 'CapsLock' } as KeyboardEvent), { key: 'capslock' })
})

test('standalone modifier keys survive the spec round-trip', () => {
  for (const key of ['control', 'meta', 'alt', 'shift', 'capslock', 'fn']) {
    const chord: KeyChord = { key }
    assert.deepEqual(parseSpec(chordToSpec(chord)), [chord])
  }
})

test('standalone modifier leaders display as their modifier glyph/label', () => {
  assert.deepEqual(formatChord({ key: 'control' }, { mac: false }), ['Ctrl'])
  assert.deepEqual(formatChord({ key: 'meta' }, { mac: true }), ['⌘'])
  assert.deepEqual(formatChord({ key: 'alt' }, { mac: false }), ['Alt'])
  assert.deepEqual(formatChord({ key: 'shift' }, { mac: true }), ['⇧'])
})

test('a standalone modifier leader opens a sequence and fires the binding', () => {
  const registry = new KeybindingRegistry()
  const leader: KeyChord = { key: 'control' }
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

  press(engine, { key: 'Control', ctrl: true })
  assert.equal(engine.pendingBuffer().length, 1)
  press(engine, { key: 's' })
  assert.deepEqual(fired, ['leader-s'])
})

test('a held standalone modifier leader matches the sequence without an extra release', () => {
  const registry = new KeybindingRegistry()
  const leader: KeyChord = { key: 'meta' }
  const engine = new KeybindingEngine(registry, { passive: true, leader: { keys: [leader] } })
  const fired: string[] = []
  registry.register({
    id: 'global:leader-p',
    scope: 'global',
    keys: [leader, { key: 'p' }],
    description: 'x',
    group: 'Test',
    action: () => fired.push('leader-p'),
  })

  press(engine, { key: 'Meta', meta: true })
  assert.equal(engine.pendingBuffer().length, 1)
  press(engine, { key: 'p', meta: true })
  assert.deepEqual(fired, ['leader-p'])
})

test('a held standalone modifier leader stays stripped across a longer sequence', () => {
  const registry = new KeybindingRegistry()
  const leader: KeyChord = { key: 'control' }
  const engine = new KeybindingEngine(registry, { passive: true, leader: { keys: [leader] } })
  const fired: string[] = []
  registry.register({
    id: 'global:leader-g-1',
    scope: 'global',
    keys: [leader, { key: 'g' }, { key: '1' }],
    description: 'x',
    group: 'Test',
    action: () => fired.push('leader-g-1'),
  })

  press(engine, { key: 'Control', ctrl: true })
  press(engine, { key: 'g', ctrl: true })
  assert.equal(engine.pendingBuffer().length, 2)
  press(engine, { key: '1', ctrl: true })
  assert.deepEqual(fired, ['leader-g-1'])
})

test('a combination leader is not stripped from the next chord', () => {
  const registry = new KeybindingRegistry()
  const leader: KeyChord = { key: 'b', ctrl: true }
  const engine = new KeybindingEngine(registry, { passive: true, leader: { keys: [leader] } })
  const fired: string[] = []
  registry.register({
    id: 'global:leader-p',
    scope: 'global',
    keys: [leader, { key: 'p' }],
    description: 'x',
    group: 'Test',
    action: () => fired.push('leader-p'),
  })

  press(engine, { key: 'b', ctrl: true })
  assert.equal(engine.pendingBuffer().length, 1)
  // Ctrl+P after the combination leader does not become plain p.
  press(engine, { key: 'p', ctrl: true })
  assert.deepEqual(fired, [])
})

test('a held standalone modifier leader stays active across repeated keys', () => {
  const registry = new KeybindingRegistry()
  const leader: KeyChord = { key: 'meta' }
  const engine = new KeybindingEngine(registry, { passive: true, leader: { keys: [leader] } })
  const fired: string[] = []
  for (const key of ['h', 'l', 'j', 'k']) {
    registry.register({
      id: `global:pane-${key}`,
      scope: 'global',
      keys: [leader, { key }],
      description: 'x',
      group: 'Test',
      action: () => fired.push(key),
    })
  }

  press(engine, { key: 'Meta', meta: true })
  // Cmd never comes up between navigation keys.
  press(engine, { key: 'h', meta: true })
  press(engine, { key: 'l', meta: true })
  press(engine, { key: 'j', meta: true })
  press(engine, { key: 'k', meta: true })
  assert.deepEqual(fired, ['h', 'l', 'j', 'k'])
})

test('a held standalone modifier leader still works inside an editable target', () => {
  const registry = new KeybindingRegistry()
  const leader: KeyChord = { key: 'alt' }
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

  press(engine, { key: 'Alt', alt: true, target: { tagName: 'TEXTAREA' } })
  assert.equal(engine.pendingBuffer().length, 1)
  press(engine, { key: 's', target: { tagName: 'TEXTAREA' } })
  assert.deepEqual(fired, ['leader-s'])
})
