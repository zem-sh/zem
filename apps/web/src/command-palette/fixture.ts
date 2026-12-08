// ─── Dev fixture ──────────────────────────────────────────────────────────────
// `?paletteFixture=2000` adds synthetic rows so the palette can be measured at a
// size no real workspace reaches. Dev builds only; the rows do nothing.

import { useMemo } from 'react'
import { ZapIcon } from '@hugeicons/core-free-icons'
import { DEV_FIXTURE_COUNT } from './dev-flags'
import { glyph, type PaletteItem, type PaletteSource } from './types'

/** High cap: the fixture exists to put many rows on screen, not to be tidy. */
const FIXTURE_CAP = 200

export function useFixtureSource(): PaletteSource | null {
  return useMemo(() => {
    if (DEV_FIXTURE_COUNT === 0) return null
    const items: PaletteItem[] = []
    for (let i = 0; i < DEV_FIXTURE_COUNT; i++) {
      items.push({
        id: `fixture:${i}`,
        title: `Fixture command ${i}`,
        description: `Synthetic row ${i} for palette measurements`,
        keywords: [`alias${i}`, 'fixture', 'command'],
        icon: glyph(ZapIcon),
        run: () => {},
      })
    }
    return {
      id: 'fixture',
      label: 'Fixture',
      order: 99,
      scopes: ['actions'],
      cap: FIXTURE_CAP,
      items,
    }
  }, [])
}
