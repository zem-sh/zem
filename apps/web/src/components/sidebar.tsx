import { Button, Icon, Input, Separator, Skeleton, Tooltip, TooltipContent, TooltipTrigger } from '@zem-sh/ui'
"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { SidebarLeftIcon } from '@hugeicons/core-free-icons'
import { Slot } from "@/lib/slot"

import { cn } from "@/lib/utils"
import { useIsMobile } from "@/hooks/use-mobile"
import { getConfig, updateConfig } from "@/lib/config"
import { useBinding } from "@zem-sh/keybinding"
import { getKeybindingEngine } from "@/lib/keybinding-init"
const SIDEBAR_WIDTH_ICON = "3.5rem"
const SIDEBAR_MAX_WIDTH = 40
const SIDEBAR_MIN_WIDTH = 1
const SIDEBAR_COLLAPSE_THRESHOLD = 10
const SIDEBAR_BLUR_START = 18

type SidebarMode = "normal" | "icon" | "floating"

type SidebarSide = "left" | "right"

type SidebarContextProps = {
  state: "expanded" | "collapsed"
  open: boolean
  setOpen: (open: boolean) => void
  toggleSidebar: () => void
  sidebarWidth: string
  setSidebarWidth: (width: string) => void
  sidebarMode: SidebarMode
  setSidebarMode: (mode: SidebarMode) => void
  toggleFloatMode: () => void
  modeChanged: boolean
  sidebarSide: SidebarSide
  setSidebarSide: (side: SidebarSide) => void
  /** True below the mobile breakpoint, where the sidebar becomes a drawer. */
  isMobile: boolean
}

const SidebarContext = React.createContext<SidebarContextProps | null>(null)

function useSidebar() {
  const context = React.useContext(SidebarContext)
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider.")
  }

  return context
}

function SidebarProvider({
  defaultOpen = true,
  open: openProp,
  onOpenChange: setOpenProp,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {

  const [_open, _setOpen] = React.useState(defaultOpen)
  const isMobile = useIsMobile()
  const open = openProp ?? _open
  const setOpen = React.useCallback(
    (value: boolean | ((value: boolean) => boolean)) => {
      const openState = typeof value === "function" ? value(open) : value
      if (setOpenProp) {
        setOpenProp(openState)
      } else {
        _setOpen(openState)
      }
    },
    [setOpenProp, open]
  )

  const toggleSidebar = React.useCallback(() => {
    return setOpen((open) => !open)
  }, [setOpen])

  // Width, side and mode live in zem-config with the rest of the app settings,
  // so they survive reloads and follow the user across hosts.
  const [sidebarWidth, setSidebarWidthState] = React.useState(() => getConfig().sidebar.width)
  const setSidebarWidth = React.useCallback((width: string) => {
    setSidebarWidthState(width)
    updateConfig('sidebar', 'width', width)
  }, [])

  const [sidebarSide, setSidebarSideState] = React.useState<SidebarSide>(() => getConfig().sidebar.side)
  const setSidebarSide = React.useCallback((side: SidebarSide) => {
    setSidebarSideState(side)
    updateConfig('sidebar', 'side', side)
  }, [])

  const [sidebarMode, setSidebarModeState] = React.useState<SidebarMode>(() => getConfig().sidebar.mode)
  const [modeChanged, setModeChanged] = React.useState(false)

  const setSidebarMode = React.useCallback((mode: SidebarMode | ((prev: SidebarMode) => SidebarMode)) => {
    const next = typeof mode === 'function' ? mode(sidebarMode) : mode
    if (next === 'icon') return
    if (next !== sidebarMode) {
      setModeChanged(true)
      requestAnimationFrame(() => setModeChanged(false))
    }
    setSidebarModeState(next)
    updateConfig('sidebar', 'mode', next)
  }, [sidebarMode])

  const toggleFloatMode = React.useCallback(() => {
    setModeChanged(true)
    requestAnimationFrame(() => setModeChanged(false))
    const next = sidebarMode === 'floating' ? 'normal' : 'floating'
    setSidebarModeState(next)
    updateConfig('sidebar', 'mode', next)
  }, [sidebarMode])

  // ⌘B toggles float mode. Registered in the shared registry (rather than a
  // local keydown listener) so it shows up in the help dialog and can be
  // rebound like any other binding.
  useBinding(
    getKeybindingEngine(),
    {
      id: 'sidebar:toggle-float',
      scope: 'global',
      keys: [{ key: 'b', meta: true }],
      description: 'Toggle sidebar',
      group: 'Global',
      action: () => toggleFloatMode(),
    },
    [toggleFloatMode],
  )

  // Derive state directly from mode (no flash)
  const state = sidebarMode === 'normal' ? 'expanded' : 'collapsed'

  // Sync open/closed with mode (useLayoutEffect to avoid flash). On mobile the
  // sidebar is always a drawer and starts closed; `open` then means "drawer
  // visible" rather than "the docked sidebar is expanded".
  React.useLayoutEffect(() => {
    if (isMobile) {
      setOpen(false)
    } else {
      setOpen(sidebarMode === 'normal')
    }
  }, [sidebarMode, isMobile])

  const contextValue = React.useMemo<SidebarContextProps>(
    () => ({
      state,
      open,
      setOpen,
      toggleSidebar,
      sidebarWidth,
      setSidebarWidth,
      sidebarMode,
      setSidebarMode,
      toggleFloatMode,
      modeChanged,
      sidebarSide,
      setSidebarSide,
      isMobile,
    }),
    [state, open, setOpen, toggleSidebar, sidebarWidth, setSidebarWidth, sidebarMode, setSidebarMode, toggleFloatMode, modeChanged, sidebarSide, setSidebarSide, isMobile]
  )

  return (
    <SidebarContext.Provider value={contextValue}>
      <div
        data-slot="sidebar-wrapper"
        style={
          {
            "--sidebar-width": sidebarWidth,
            "--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
            ...style,
          } as React.CSSProperties
        }
        className={cn(
          "group/sidebar-wrapper flex w-full",
          className
        )}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  )
}

function Sidebar({
  side = "left",
  collapsible = "icon",

  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  side?: "left" | "right"
  collapsible?: "offcanvas" | "icon" | "none" | "floating"
}) {
  const { state, sidebarMode } = useSidebar()
  const sidebarStyle = {} as React.CSSProperties

  if (collapsible === "floating") {
    return (
      <div className="w-0 h-full shrink-0  overflow-visible">
        <FloatingSidebar side={side} className={className} sidebarStyle={sidebarStyle} {...props}>{children}</FloatingSidebar>
      </div>
    )
  }
  return (
    <div
      className={cn("group text-foreground"
      )}
      data-state={state}
      data-collapsible={state === "collapsed" ? collapsible : ""}
      data-side={side}
      data-slot="sidebar"
      style={{
        opacity: sidebarMode === 'normal' ? 1 : 0,
        transform: sidebarMode === 'normal' ? 'none' : 'translateX(-2rem)',
        pointerEvents: sidebarMode === 'normal' ? 'auto' : 'none',
        transition: 'opacity 200ms ease, transform 200ms ease',
        order: side === 'right' ? 999 : 0,
      } as React.CSSProperties}
      {...props}
    >
      <div
        data-slot="sidebar-gap"
        className={cn(
          "relative w-(--sidebar-width) max-w-160 bg-transparent",
          "group-data-[collapsible=offcanvas]:w-0",
          "group-data-[side=right]:rotate-180",
          "group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))] group-data-[collapsible=icon]:max-w-none"
        )}
      />
      <div
        data-slot="sidebar-container"
        data-side={side}
        className={cn(
          "relative border-none h-full w-(--sidebar-width) min-w-0 max-w-[40rem] overflow-visible data-[side=left]:left-0 data-[side=left]:group-data-[collapsible=offcanvas]:left-[calc(var(--sidebar-width)*-1)] data-[side=right]:right-0 data-[side=right]:group-data-[collapsible=offcanvas]:right-[calc(var(--sidebar-width)*-1)] md:flex",
          "group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)] group-data-[collapsible=icon]:min-w-0 group-data-[collapsible=icon]:max-w-none",
          className
        )}
      >
        <div
          data-sidebar="sidebar"
          data-slot="sidebar-inner"
          className={cn(
            "sidebar-surface relative flex size-full flex-col select-none bg-sidebar group-data-[variant=floating]:rounded-lg group-data-[variant=floating]:shadow-sm group-data-[variant=floating]:ring-1 group-data-[variant=floating]:ring-border",
            // The docked sidebar owns the divider to the workspace so the
            // workspace content box stays symmetric (its outer gutter is the
            // same on both edges).
            side === "right" ? "border-l border-border/70" : "border-r border-border/70"
          )}
        >
          <div className="relative flex size-full flex-col">
            {children}
            <SidebarRail />
          </div>
        </div>
      </div>
    </div>
  )
}

function FloatingSidebar({
  side,
  className,
  sidebarStyle,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  side?: "left" | "right"
  sidebarStyle?: React.CSSProperties
}) {
  const { open, setOpen, modeChanged, sidebarSide, isMobile } = useSidebar()
  const effectiveSide = side ?? sidebarSide
  const [visible, setVisible] = React.useState(false)
  const isResizing = React.useRef(false)

  // Edge hover detection only makes sense with a mouse. On mobile the drawer
  // is opened from the tab bar trigger and dismissed with the backdrop.
  React.useEffect(() => {
    if (isMobile) return
    const onMove = (e: MouseEvent) => {
      const isAtEdge = effectiveSide === 'right'
        ? e.clientX > window.innerWidth - 10
        : e.clientX < 10
      if (isAtEdge && !visible) {
        setVisible(true)
        setOpen(true)
      }
    }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [visible, setOpen, effectiveSide, isMobile])

  // Escape closes the mobile drawer, matching any other overlay.
  React.useEffect(() => {
    if (!isMobile || !open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isMobile, open, setOpen])

  const handleMouseLeave = () => {
    if (isMobile || isResizing.current) return
    setVisible(false)
    setOpen(false)
  }

  const handleMouseEnter = () => { }

  React.useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('[data-sidebar-resize-handle]')) {
        isResizing.current = true
      }
    }
    const onPointerUp = () => {
      isResizing.current = false
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [])

  return (
    <>
      {/* Mobile: dim the content behind the drawer and close on tap. */}
      {isMobile && (
        <div
          aria-hidden
          onClick={() => setOpen(false)}
          className={cn(
            "fixed inset-0 z-40 bg-black/50 backdrop-blur-sm transition-opacity duration-300",
            open ? "opacity-100" : "pointer-events-none opacity-0"
          )}
        />
      )}
      {/* Hover zone at the window edge (desktop only). */}
      {!isMobile && (
        <div className={cn(
          "fixed top-0 bottom-0 w-6 z-40",
          effectiveSide === 'right' ? 'right-0' : 'left-0'
        )} />
      )}
      {/* Floating sidebar */}
      <div
        data-slot="sidebar-container"
        data-side={effectiveSide}
        className={cn(
          "fixed top-0 bottom-0 z-50",
          "flex flex-col",
          "will-change-transform",
          isMobile
            ? "w-[min(var(--sidebar-width),calc(85vw/var(--app-zoom)))] min-w-0 max-w-[calc(85vw/var(--app-zoom))]"
            : "w-(--sidebar-width) min-w-56",
          effectiveSide === 'right' ? 'right-0' : 'left-0',
          className
        )}
        style={{
          transform: effectiveSide === 'right'
            ? open ? 'translate3d(0,0,0)' : 'translate3d(110%,0,0)'
            : open ? 'translate3d(0,0,0)' : 'translate3d(-110%,0,0)',
          transformOrigin: effectiveSide === 'right' ? '100% 50%' : '0 50%',
          transition: modeChanged ? 'none' : 'transform 500ms cubic-bezier(0.16,1,0.3,1)',
        }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <div
          data-floating
          className={cn(
            "sidebar-surface relative z-40 bg-sidebar text-foreground",
            effectiveSide === 'right' ? 'border-l border-border' : 'border-r border-border',
            "shadow-2xl flex flex-col w-full h-full overflow-hidden",
            isMobile && "pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]",
            className
          )}
          {...props}
          style={{
            ...sidebarStyle,
            ...props.style,
          }}
        >
          <div data-sidebar="sidebar" data-slot="sidebar-inner" className="relative flex size-full flex-col select-none">
            {children}
          </div>
        </div>
        <SidebarResizeHandle side={effectiveSide} />
      </div>
    </>
  )
}

interface SidebarDragVisual {
  apply: (widthRem: number) => void
  restore: () => void
}

/**
 * Keep the workspace layout width frozen for the duration of a sidebar drag.
 * The resizing sidebar paints above it while `--sidebar-width` changes, so
 * tiled panes and terminals never relayout per pointer frame. Releasing the
 * drag restores normal flow and commits the final width once.
 */
function beginSidebarDragVisual(
  side: SidebarSide,
  wrapper: HTMLElement | null,
  startWidthRem: number,
): SidebarDragVisual | null {
  const sidebarRoot = wrapper?.querySelector<HTMLElement>('[data-slot="sidebar"]')
  if (!wrapper || !sidebarRoot) return null
  const container = wrapper.querySelector<HTMLElement>('[data-slot="sidebar-container"]')
  const main = sidebarRoot.nextElementSibling as HTMLElement | null
  const startWidthPx = sidebarRoot.getBoundingClientRect().width
  const startMainWidth = main?.getBoundingClientRect().width ?? 0
  const pxPerRem = startWidthRem > 0 ? startWidthPx / startWidthRem : 16
  const previousMainTransform = main?.style.transform ?? ''
  const previousMainTransformOrigin = main?.style.transformOrigin ?? ''
  const previousMainWillChange = main?.style.willChange ?? ''

  sidebarRoot.style.position = 'relative'
  sidebarRoot.style.zIndex = '50'
  sidebarRoot.style.width = `${startWidthPx}px`
  sidebarRoot.style.minWidth = `${startWidthPx}px`
  sidebarRoot.style.flexShrink = '0'
  if (main) {
    main.style.transformOrigin = '0 0'
    main.style.willChange = 'transform'
  }

  return {
    apply(widthRem) {
      const delta = widthRem * pxPerRem - startWidthPx
      if (container) {
        if (side === 'right') {
          container.style.transform = Math.abs(delta) > 0.01
            ? `translateX(${-delta}px)`
            : ''
        } else {
          container.style.removeProperty('transform')
        }
      }
      if (main && startMainWidth > 0) {
        const scaleX = Math.max(0.01, (startMainWidth - delta) / startMainWidth)
        const translateX = side === 'left' ? delta : 0
        main.style.transform = `translateX(${translateX}px) scaleX(${scaleX})`
      }
    },
    restore() {
      sidebarRoot.style.removeProperty('position')
      sidebarRoot.style.removeProperty('z-index')
      sidebarRoot.style.removeProperty('width')
      sidebarRoot.style.removeProperty('min-width')
      sidebarRoot.style.removeProperty('flex-shrink')
      container?.style.removeProperty('transform')
      if (main) {
        if (previousMainTransform) main.style.transform = previousMainTransform
        else main.style.removeProperty('transform')
        if (previousMainTransformOrigin) main.style.transformOrigin = previousMainTransformOrigin
        else main.style.removeProperty('transform-origin')
        if (previousMainWillChange) main.style.willChange = previousMainWillChange
        else main.style.removeProperty('will-change')
      }
    },
  }
}

function SidebarResizeHandle({ side }: { side?: SidebarSide } = {}) {
  const { setSidebarWidth, sidebarWidth, sidebarSide, isMobile } = useSidebar()
  const effectiveSide = side ?? sidebarSide
  const dragging = React.useRef(false)
  const wasDrag = React.useRef(false)
  const ref = React.useRef<HTMLDivElement>(null)
  const widthRef = React.useRef(sidebarWidth)
  const startX = React.useRef(0)
  const startWidthRef = React.useRef(0)

  React.useEffect(() => { widthRef.current = sidebarWidth }, [sidebarWidth])

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    let wrapper: HTMLElement | null = null
    let gap: HTMLElement | null = null
    let container: HTMLElement | null = null
    let dragVisual: SidebarDragVisual | null = null
    let frame = 0
    let pendingWidth: string | null = null
    let pendingNewWidth = 0

    const flush = () => {
      frame = 0
      if (!pendingWidth) return
      wrapper?.style.setProperty('--sidebar-width', pendingWidth)
      dragVisual?.apply(pendingNewWidth)
      pendingWidth = null
    }

    const onDown = (e: MouseEvent) => {
      e.preventDefault()
      dragging.current = true
      wasDrag.current = false
      startX.current = e.clientX
      startWidthRef.current = parseFloat(widthRef.current)
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
      wrapper = document.querySelector('[data-slot="sidebar-wrapper"]') as HTMLElement | null
      gap = wrapper?.querySelector('[data-slot="sidebar-gap"]') as HTMLElement | null
      container = wrapper?.querySelector('[data-slot="sidebar-container"]') as HTMLElement | null
      // The pointer is authoritative during a drag: no width easing may sit
      // between the handle and the edge it is moving.
      gap?.style.setProperty('transition', 'none')
      container?.style.setProperty('transition', 'none')
      dragVisual = beginSidebarDragVisual(effectiveSide, wrapper, startWidthRef.current)
    }

    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return
      wasDrag.current = true
      const delta = effectiveSide === 'right'
        ? (startX.current - e.clientX) / 16
        : (e.clientX - startX.current) / 16
      const newWidth = Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, startWidthRef.current + delta))
      widthRef.current = `${newWidth}rem`
      pendingWidth = widthRef.current
      pendingNewWidth = newWidth
      if (!frame) frame = requestAnimationFrame(flush)
    }

    const onUp = () => {
      if (!dragging.current) return
      if (frame) {
        cancelAnimationFrame(frame)
        flush()
      }
      dragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      dragVisual?.restore()
      dragVisual = null
      if (wasDrag.current) {
        setSidebarWidth(widthRef.current)
      }
      gap?.style.removeProperty('transition')
      container?.style.removeProperty('transition')
      wrapper = null
      gap = null
      container = null
    }

    el.addEventListener('mousedown', onDown)
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)

    return () => {
      if (frame) cancelAnimationFrame(frame)
      dragVisual?.restore()
      el.removeEventListener('mousedown', onDown)
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      gap?.style.removeProperty('transition')
      container?.style.removeProperty('transition')
    }
  }, [setSidebarWidth, effectiveSide])

  if (isMobile) return null

  return (
    <div
      ref={ref}
      data-sidebar-resize-handle
      className={cn(
        "absolute inset-y-0 w-2 cursor-col-resize hover:bg-border/50 active:bg-border transition-colors z-50",
        effectiveSide === 'right' ? '-left-1' : '-right-1'
      )}
    />
  )
}

function SidebarTrigger({
  className,
  onClick,
  ...props
}: React.ComponentProps<typeof Button>) {
  const { toggleFloatMode, sidebarSide, isMobile, open, setOpen } = useSidebar()

  return (
    <Button
      data-sidebar="trigger"
      data-slot="sidebar-trigger"
      variant="ghost"
      size={"icon-lg"}
      className={cn("text-muted-foreground p-2 hover:text-foreground", className)}
      onClick={(event) => {
        onClick?.(event)
        // Mobile has no room for a docked sidebar: the trigger opens the
        // drawer instead of switching between docked and floating modes.
        if (isMobile) setOpen(!open)
        else toggleFloatMode()
      }}
      {...props}
    >
      <Icon icon={SidebarLeftIcon} className={cn(sidebarSide === 'right' && 'scale-x-[-1]')} />
      <span className="sr-only">Toggle Sidebar</span>
    </Button>
  )
}

function SidebarRail({ className, ...props }: React.ComponentProps<"button">) {
  const { setSidebarWidth, sidebarWidth, setSidebarMode, sidebarSide } = useSidebar()
  const dragging = React.useRef(false)
  const startX = React.useRef(0)
  const wasDrag = React.useRef(false)
  const railRef = React.useRef<HTMLButtonElement>(null)
  const widthRef = React.useRef(sidebarWidth)
  const startWidthRef = React.useRef(0)
  const preDragWidthRef = React.useRef(sidebarWidth)

  React.useEffect(() => { widthRef.current = sidebarWidth }, [sidebarWidth])

  React.useEffect(() => {
    const el = railRef.current
    if (!el) return
    let wrapper: HTMLElement | null = null
    let sidebarInner: HTMLElement | null = null
    let gap: HTMLElement | null = null
    let container: HTMLElement | null = null
    let dragVisual: SidebarDragVisual | null = null
    let frame = 0
    let pendingWidth: string | null = null
    let pendingNewWidth = 0

    const flush = () => {
      frame = 0
      if (!pendingWidth) return
      wrapper?.style.setProperty('--sidebar-width', pendingWidth)
      dragVisual?.apply(pendingNewWidth)
      pendingWidth = null
      if (sidebarInner) {
        const progress = pendingNewWidth < SIDEBAR_BLUR_START
          ? Math.max(0, (SIDEBAR_BLUR_START - pendingNewWidth) / (SIDEBAR_BLUR_START - SIDEBAR_COLLAPSE_THRESHOLD))
          : 0
        const blurAmount = progress * 4
        sidebarInner.style.filter = blurAmount > 0 ? `blur(${blurAmount}px)` : ''
      }
    }

    const onDown = (e: MouseEvent) => {
      startX.current = e.clientX
      startWidthRef.current = parseFloat(widthRef.current)
      preDragWidthRef.current = widthRef.current
      dragging.current = true
      wasDrag.current = false
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
      wrapper = document.querySelector('[data-slot="sidebar-wrapper"]') as HTMLElement | null
      gap = wrapper?.querySelector('[data-slot="sidebar-gap"]') as HTMLElement | null
      container = wrapper?.querySelector('[data-slot="sidebar-container"]') as HTMLElement | null
      sidebarInner = wrapper?.querySelector('[data-slot="sidebar-inner"]') as HTMLElement | null
      gap?.style.setProperty('transition', 'none')
      container?.style.setProperty('transition', 'none')
      dragVisual = beginSidebarDragVisual(sidebarSide, wrapper, startWidthRef.current)
    }

    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return
      wasDrag.current = true
      const deltaRem = sidebarSide === 'right'
        ? (startX.current - e.clientX) / 16
        : (e.clientX - startX.current) / 16
      const newWidth = Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, startWidthRef.current + deltaRem))
      widthRef.current = `${newWidth}rem`
      pendingWidth = widthRef.current
      pendingNewWidth = newWidth
      // Coalesce high-rate pointer events to one layout write per frame.
      if (!frame) frame = requestAnimationFrame(flush)
    }

    const onUp = () => {
      if (!dragging.current) return
      if (frame) {
        cancelAnimationFrame(frame)
        flush()
      }
      dragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      dragVisual?.restore()
      dragVisual = null

      const currentWidth = parseFloat(widthRef.current)

      if (wasDrag.current) {
        if (currentWidth < SIDEBAR_BLUR_START) {
          // Save the pre-drag width so floating sidebar opens with it
          setSidebarWidth(preDragWidthRef.current)
          // Also set the CSS variable so FloatingSidebar reads it
          wrapper?.style.setProperty('--sidebar-width', preDragWidthRef.current)
          setSidebarMode('floating')
        } else {
          // Persist normal width
          setSidebarWidth(widthRef.current)
        }
      }

      if (sidebarInner) {
        sidebarInner.style.filter = ''
        sidebarInner.style.opacity = ''
        sidebarInner.style.transition = ''
      }
      gap?.style.removeProperty('transition')
      container?.style.removeProperty('transition')
      wrapper = null
      sidebarInner = null
      gap = null
      container = null
    }

    el.addEventListener('mousedown', onDown)
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      dragVisual?.restore()
      el.removeEventListener('mousedown', onDown)
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      if (sidebarInner) {
        sidebarInner.style.filter = ''
        sidebarInner.style.opacity = ''
        sidebarInner.style.transition = ''
      }
      gap?.style.removeProperty('transition')
      container?.style.removeProperty('transition')
    }
  }, [setSidebarWidth, setSidebarMode, sidebarSide])

  return (
    <button
      ref={railRef}
      data-sidebar="rail"
      data-slot="sidebar-rail"
      aria-label="Resize Sidebar"
      tabIndex={-1}
      title="Resize Sidebar"
      className={cn(
        "absolute inset-y-0 z-40 flex w-3 transition-all ease-linear group-data-[side=left]:-right-2 group-data-[side=right]:left-0 after:inset-y-0 ltr:-translate-x-1/2 rtl:-translate-x-1/2",
        "cursor-col-resize group-data-[side=left]:cursor-w-resize group-data-[side=right]:cursor-e-resize",
        "[[data-side=left][data-state=collapsed]_&]:cursor-e-resize [[data-side=right][data-state=collapsed]_&]:cursor-w-resize",
        "group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:after:left-full hover:group-data-[collapsible=offcanvas]:bg-background",
        "[[data-side=left][data-collapsible=offcanvas]_&]:-right-2",
        "[[data-side=right][data-collapsible=offcanvas]_&]:-left-2",
        className
      )}
      {...props}
    />
  )
}

function SidebarInset({ className, ...props }: React.ComponentProps<"main">) {
  return (
    <main
      data-slot="sidebar-inset"
      className={cn(
        "relative flex w-full flex-1 flex-col bg-background md:peer-data-[variant=inset]:m-2 md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:rounded-xl md:peer-data-[variant=inset]:shadow-sm md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-2",
        className
      )}
      {...props}
    />
  )
}

function SidebarInput({
  className,
  ...props
}: React.ComponentProps<typeof Input>) {
  return (
    <Input
      data-slot="sidebar-input"
      data-sidebar="input"
      className={cn("h-8 w-full bg-background shadow-none", className)}
      {...props}
    />
  )
}

function SidebarHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-header"
      data-sidebar="header"
      className={cn("flex flex-col", className)}
      {...props}
    />
  )
}

function SidebarFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-footer"
      data-sidebar="footer"
      className={cn("flex p-1 flex-col gap-2", className)}
      {...props}
    />
  )
}

function SidebarSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="sidebar-separator"
      data-sidebar="separator"
      className={cn("w-auto bg-border", className)}
      {...props}
    />
  )
}

function SidebarContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-content"
      data-sidebar="content"
      className={cn(
        "no-scrollbar p-2 flex min-h-0 flex-1 flex-col gap-0 overflow-hidden min-w-50 shrink-0 group-data-[collapsible=icon]:overflow-hidden",
        className
      )}
      {...props}
    />
  )
}

function SidebarGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-group"
      data-sidebar="group"
      className={cn("relative flex w-full  min-w-0 flex-col", className)}
      {...props}
    />
  )
}

function SidebarGroupLabel({
  className,
  asChild = false,
  items,
  children,
  ...props
}: React.ComponentProps<"div"> & { asChild?: boolean, items?: number }) {
  const Comp = asChild ? Slot : "div"

  return (
    <Comp
      data-slot="sidebar-group-label"
      data-sidebar="group-label"
      className={cn(
        "flex shrink-0 items-center justify-between text-sm text-muted-foreground",
        className
      )}
      {...props}
    >
      {children}
      {items && <span className="shrink-0 text-xs text-muted-foreground">{items}</span>}
    </Comp>
  )
}

function SidebarGroupAction({
  className,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="sidebar-group-action"
      data-sidebar="group-action"
      className={cn(
        "absolute top-1.5 right-3 flex  aspect-square w-5 items-center justify-center rounded-md p-0 text-muted-foreground ring-ring outline-hidden transition-transform group-data-[collapsible=icon]:hidden after:absolute after:-inset-2 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 md:after:hidden [&>svg]:size-5 [&>svg]:shrink-0",
        className
      )}
      {...props}
    />
  )
}

function SidebarGroupContent({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-group-content"
      data-sidebar="group-content"
      className={cn("w-full", className)}
      {...props}
    />
  )
}

function SidebarMenu({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="sidebar-menu"
      data-sidebar="menu"
      className={cn("flex w-full min-w-0 flex-col gap-2", className)}
      {...props}
    />
  )
}

function SidebarMenuItem({ className, ...props }: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="sidebar-menu-item"
      data-sidebar="menu-item"
      className={cn("group/menu-item relative", className)}
      {...props}
    />
  )
}

const sidebarMenuButtonVariants = cva(
  "peer/menu-button group/menu-button flex  items-center gap-2 overflow-hidden rounded-xl p-1 text-left text-sm ring-ring outline-hidden transition-[width,height,padding] group-has-data-[sidebar=menu-action]/menu-item:pr-8 group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2!  hover:text-accent-foreground focus-visible:ring-2 active:text-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50  data-open:hover:text-accent-foreground  data-active:font-medium data-active:text-accent-foreground [&_svg]:size-5 [&_svg]:shrink-0 [&>span:last-child]:truncate",
  {
    variants: {
      variant: {
        default: "hover:text-accent-foreground",
        outline:
          "bg-background shadow-[0_0_0_1px_var(--border)] hover:bg-accent hover:text-accent-foreground hover:shadow-[0_0_0_1px_var(--accent)]",
      },
      size: {
        default: "h-8 text-sm",
        sm: "h-7 text-xs",
        lg: "h-12 text-sm group-data-[collapsible=icon]:p-0!",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function SidebarMenuButton({
  asChild = false,
  isActive = false,
  variant = "default",
  size = "default",
  tooltip,
  className,
  ...props
}: React.ComponentProps<"button"> & {
  asChild?: boolean
  isActive?: boolean
  tooltip?: string | React.ComponentProps<typeof TooltipContent>
} & VariantProps<typeof sidebarMenuButtonVariants>) {
  const Comp = asChild ? Slot : "button"
  const { state } = useSidebar()

  const button = (
    <Comp
      data-slot="sidebar-menu-button"
      data-sidebar="menu-button"
      data-size={size}
      data-active={isActive}
      className={cn(sidebarMenuButtonVariants({ variant, size }), className)}
      {...props}
    />
  )

  if (!tooltip) {
    return button
  }

  if (typeof tooltip === "string") {
    tooltip = {
      children: tooltip,
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent
        side="right"
        align="center"
        hidden={state !== "collapsed"}
        {...tooltip}
      />
    </Tooltip>
  )
}

function SidebarMenuAction({
  className,
  asChild = false,
  showOnHover = false,
  ...props
}: React.ComponentProps<"button"> & {
  asChild?: boolean
  showOnHover?: boolean
}) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="sidebar-menu-action"
      data-sidebar="menu-action"
      className={cn(
        "absolute top-1.5 right-1 flex aspect-square w-5 items-center justify-center rounded-2xl p-0 text-foreground ring-ring outline-hidden transition-transform group-data-[collapsible=icon]:hidden peer-hover/menu-button:text-accent-foreground peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-2.5 peer-data-[size=sm]/menu-button:top-1 after:absolute after:-inset-2 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 md:after:hidden [&>svg]:size-4 [&>svg]:shrink-0",
        showOnHover &&
        "group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 peer-data-active/menu-button:text-accent-foreground aria-expanded:opacity-100 md:opacity-0",
        className
      )}
      {...props}
    />
  )
}

function SidebarMenuBadge({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-menu-badge"
      data-sidebar="menu-badge"
      className={cn(
        "pointer-events-none absolute right-1 flex h-5 min-w-5 items-center justify-center rounded-md text-xs font-medium text-foreground tabular-nums select-none group-data-[collapsible=icon]:hidden peer-hover/menu-button:text-accent-foreground peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-2.5 peer-data-[size=sm]/menu-button:top-1 peer-data-active/menu-button:text-accent-foreground",
        className
      )}
      {...props}
    />
  )
}

function SidebarMenuSkeleton({
  className,
  showIcon = false,
  ...props
}: React.ComponentProps<"div"> & {
  showIcon?: boolean
}) {
  // Random width between 50 to 90%.
  const [width] = React.useState(() => {
    return `${Math.floor(Math.random() * 40) + 50}%`
  })

  return (
    <div
      data-slot="sidebar-menu-skeleton"
      data-sidebar="menu-skeleton"
      className={cn("flex h-8 items-center gap-2 rounded-md px-2", className)}
      {...props}
    >
      {showIcon && (
        <Skeleton
          className="size-4 rounded-md"
          data-sidebar="menu-skeleton-icon"
        />
      )}
      <Skeleton
        className="h-4 max-w-(--skeleton-width) flex-1"
        data-sidebar="menu-skeleton-text"
        style={
          {
            "--skeleton-width": width,
          } as React.CSSProperties
        }
      />
    </div>
  )
}

function SidebarMenuSub({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="sidebar-menu-sub"
      data-sidebar="menu-sub"
      className={cn(
        "mx-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-l border-border px-2.5 py-0.5 group-data-[collapsible=icon]:hidden",
        className
      )}
      {...props}
    />
  )
}

function SidebarMenuSubItem({
  className,
  ...props
}: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="sidebar-menu-sub-item"
      data-sidebar="menu-sub-item"
      className={cn("group/menu-sub-item relative", className)}
      {...props}
    />
  )
}

function SidebarMenuSubButton({
  asChild = false,
  size = "md",
  isActive = false,
  className,
  ...props
}: React.ComponentProps<"a"> & {
  asChild?: boolean
  size?: "sm" | "md"
  isActive?: boolean
}) {
  const Comp = asChild ? Slot : "a"

  return (
    <Comp
      data-slot="sidebar-menu-sub-button"
      data-sidebar="menu-sub-button"
      data-size={size}
      data-active={isActive}
      className={cn(
        "flex h-7 min-w-0 -translate-x-px items-center gap-2 overflow-hidden rounded-md text-foreground ring-ring outline-hidden group-data-[collapsible=icon]:hidden hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 active:bg-accent active:text-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[size=md]:text-sm data-[size=sm]:text-xs data-active:bg-accent data-active:text-accent-foreground [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-accent-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarResizeHandle,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
}

