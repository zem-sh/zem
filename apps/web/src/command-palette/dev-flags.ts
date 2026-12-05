// ─── Dev-only measurement switches ────────────────────────────────────────────
// Temporary instrumentation: dev builds only, and only when asked for through
// the URL. Production builds evaluate `import.meta.env.DEV` to `false`, so the
// fixtures and the HUD never switch on there.
//
//   ?paletteFixture=2000   add 2000 synthetic rows to the palette
//   ?paletteHud            show the timings overlay (implied by a fixture)

const params =
  import.meta.env.DEV && typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search)
    : null

export const DEV_FIXTURE_COUNT = ((): number => {
  const raw = params?.get('paletteFixture')
  if (raw === null || raw === undefined) return 0
  const count = Number.parseInt(raw, 10)
  return Number.isFinite(count) && count > 0 ? Math.min(count, 5000) : 0
})()

export const DEV_HUD = params !== null && (params.has('paletteHud') || DEV_FIXTURE_COUNT > 0)
