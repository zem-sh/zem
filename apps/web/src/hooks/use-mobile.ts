import * as React from "react"

// Below the compact desktop width, the docked sidebar leaves too little room
// for the workspace. Switch to the drawer layout at tablet and phone widths.
export const MOBILE_BREAKPOINT = 1024

/**
 * True while the viewport is narrower than the mobile breakpoint. The initial
 * value is read synchronously so the shell never renders the desktop layout
 * for a frame on a phone (which would flash the sidebar before collapsing it).
 */
export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`).matches
  })

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
    const onChange = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT)
    }
    mql.addEventListener("change", onChange)
    onChange()
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return isMobile
}
