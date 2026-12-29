import { setLocalFonts } from '@zem-sh/pane'

const HOST_FONTS_URL = '/host/fonts'

let initPromise: Promise<void> | null = null

/**
 * The app owns the machine's local fonts: fetch the host's installed family
 * list once and publish it through `@zem-sh/pane` for every pane to consume
 * (terminal font picker, editor font-family options, …).
 */
export function initLocalFonts(): Promise<void> {
  if (initPromise) return initPromise
  initPromise = (async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(HOST_FONTS_URL, { cache: 'no-store' })
        if (response.ok) {
          const payload = (await response.json().catch(() => null)) as { families?: unknown } | null
          if (Array.isArray(payload?.families)) {
            const families = payload.families
              .filter((family): family is string => typeof family === 'string')
              .map((family) => family.trim())
              .filter(Boolean)
              .sort((a, b) => a.localeCompare(b))
            setLocalFonts({ families, access: 'host' })
            return
          }
          return
        }
        // The host answers 403 to peers that cannot read this machine's fonts;
        // retrying cannot change that.
        if (response.status === 403) return
      } catch {
        // Host not reachable yet — retry briefly below.
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)))
    }
  })()
  return initPromise
}
