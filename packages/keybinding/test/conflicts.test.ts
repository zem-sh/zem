// `findSequenceConflicts` / `describeConflicts` — what a rebind would collide
// with, including the prefix clashes the engine resolves by waiting.
//
// Moved here from apps/web so it is covered permanently: apps/web has no test
// runner. `useRebind` imports both from `@zem-sh/keybinding`.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { findSequenceConflicts, describeConflicts } from '../src/conflicts'
import { KeybindingRegistry } from '../src/registry'
import type { Binding, KeyChord, KeySeq } from '../src/types'

const LEADER: KeyChord = { key: 'a', ctrl: true }

/** A leader-prefixed sequence — the shape every binding here uses. */
const seq = (...rest: KeyChord[]): KeySeq => [LEADER, ...rest]

const b = (
  id: string,
  keys: KeySeq,
  scope = 'app',
  extra: Partial<Binding> = {},
): Binding => ({
  id,
  scope,
  keys,
  description: id,
  group: 'Test',
  action: () => {},
  ...extra,
})

const target = (id: string, keys: KeySeq, scope = 'app') => ({ id, scope, keys })

// ── Exact ────────────────────────────────────────────────────────────────────

test('an exact clash is reported', () => {
  const out = findSequenceConflicts([b('app:other', seq({ key: 's' }))], target('app:mine', seq({ key: 's' })))
  assert.equal(out.length, 1)
  assert.equal(out[0]!.kind, 'exact')
  assert.equal(out[0]!.binding.id, 'app:other')
})

// ── Prefixes, both directions ────────────────────────────────────────────────

test('recorded shorter than an existing binding', () => {
  const out = findSequenceConflicts(
    [b('app:longer', seq({ key: 'd' }, { key: 'd' }))],
    target('app:mine', seq({ key: 'd' })),
  )
  assert.equal(out.length, 1)
  assert.equal(out[0]!.kind, 'recorded-is-prefix')
})

test('existing binding shorter than recorded', () => {
  const out = findSequenceConflicts(
    [b('app:shorter', seq({ key: 'd' }))],
    target('app:mine', seq({ key: 'd' }, { key: 'd' })),
  )
  assert.equal(out.length, 1)
  assert.equal(out[0]!.kind, 'existing-is-prefix')
})

test('a prefix clash is found through a deeper sequence', () => {
  const out = findSequenceConflicts(
    [b('app:deep', seq({ key: 'g' }, { key: '1' }))],
    target('app:mine', seq({ key: 'g' })),
  )
  assert.equal(out[0]!.kind, 'recorded-is-prefix')
})

test('a clash is found on a non-leader sequence too', () => {
  const out = findSequenceConflicts(
    [b('app:gg', [{ key: 'g' }, { key: 'g' }])],
    target('app:mine', [{ key: 'g' }]),
  )
  assert.equal(out[0]!.kind, 'recorded-is-prefix')
})

// ── Not clashes ──────────────────────────────────────────────────────────────

test('unrelated sequences do not clash', () => {
  const out = findSequenceConflicts(
    [b('app:x', seq({ key: 'x' })), b('app:deep', seq({ key: 'q' }, { key: 'q' }))],
    target('app:mine', seq({ key: 's' })),
  )
  assert.deepEqual(out, [])
})

test('the same prefix in another scope does not clash', () => {
  const out = findSequenceConflicts(
    [b('global:other', seq({ key: 'd' }, { key: 'd' }), 'global')],
    target('app:mine', seq({ key: 'd' })),
  )
  assert.deepEqual(out, [])
})

test('the binding being rebound never clashes with itself', () => {
  const out = findSequenceConflicts(
    [b('app:mine', seq({ key: 's' }))],
    target('app:mine', seq({ key: 's' })),
  )
  assert.deepEqual(out, [])
})

test('a disabled binding cannot clash', () => {
  const out = findSequenceConflicts(
    [b('app:off', seq({ key: 'd' }, { key: 'd' }), 'app', { enabled: false })],
    target('app:mine', seq({ key: 'd' })),
  )
  assert.deepEqual(out, [])
})

test('a differing chord at the same depth is not a prefix clash', () => {
  const out = findSequenceConflicts(
    [b('app:other', seq({ key: 'd' }, { key: 't' }))],
    target('app:mine', seq({ key: 'd' }, { key: 'p' })),
  )
  assert.deepEqual(out, [])
})

test('modifiers must match for a prefix', () => {
  const out = findSequenceConflicts(
    [b('app:other', seq({ key: 'd', shift: true }))],
    target('app:mine', seq({ key: 'd' })),
  )
  assert.deepEqual(out, [])
})

test('a leader mismatch is not a prefix', () => {
  const out = findSequenceConflicts(
    [b('app:other', [{ key: 'a' }, { key: 'd' }])],
    target('app:mine', seq({ key: 'd' })),
  )
  assert.deepEqual(out, [])
})

test('every clash is reported, not just the first', () => {
  const out = findSequenceConflicts(
    [
      b('app:exact', seq({ key: 'd' })),
      b('app:longer', seq({ key: 'd' }, { key: 'd' })),
      b('app:other-scope', seq({ key: 'd' }), 'global'),
    ],
    target('app:mine', seq({ key: 'd' })),
  )
  assert.deepEqual(
    out.map((c) => [c.binding.id, c.kind]),
    [
      ['app:exact', 'exact'],
      ['app:longer', 'recorded-is-prefix'],
    ],
  )
})

// ── Against a real registry ──────────────────────────────────────────────────

test('works on registry.all() the way useRebind calls it', () => {
  const registry = new KeybindingRegistry()
  registry.register(b('app:switch-tab', seq({ key: '1' })))
  registry.register(b('app:close-pane', seq({ key: 'd' }, { key: 'd' })))
  registry.register(b('global:overview', seq({ key: 'o' }), 'global'))

  // Rebinding switch-tab onto a prefix of close-pane.
  const out = findSequenceConflicts(registry.all(), target('app:switch-tab', seq({ key: 'd' })))
  assert.deepEqual(
    out.map((c) => [c.binding.id, c.kind]),
    [['app:close-pane', 'recorded-is-prefix']],
  )
})

test('a registry lookup sees canonicalized keys', () => {
  const registry = new KeybindingRegistry()
  // Declared as shift+[ — the registry canonicalizes it to `{`.
  registry.register(b('app:brace', [{ key: '[', shift: true }]))
  const out = findSequenceConflicts(registry.all(), target('app:mine', [{ key: '{' }]))
  assert.equal(out[0]!.kind, 'exact')
})

// ── Descriptions ─────────────────────────────────────────────────────────────

test('descriptions read correctly for each kind', () => {
  const lines = describeConflicts(
    [
      { binding: b('app:a', seq(), 'app', { description: 'Alpha' }), kind: 'exact' },
      {
        binding: b('app:b', seq(), 'app', { description: 'Beta' }),
        kind: 'recorded-is-prefix',
      },
      {
        binding: b('app:c', seq(), 'app', { description: 'Gamma' }),
        kind: 'existing-is-prefix',
      },
    ],
    '⌃A D',
  )
  assert.match(lines[0]!, /already bound to "Alpha"/)
  assert.match(lines[1]!, /is a prefix of "Beta"/)
  assert.match(lines[2]!, /"Gamma" is a prefix of/)
  assert.equal(lines.length, 3)
})

test('no conflicts means no lines', () => {
  assert.deepEqual(describeConflicts([], '⌃A D'), [])
})
