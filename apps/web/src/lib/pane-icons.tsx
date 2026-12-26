import React from 'react'
import { type PaneIcon } from '@zem-sh/pane'
import { type IconSvgElement } from '@hugeicons/react'
import { cn } from '@/lib/utils'
import { nerdIconMap, nerdIconCategories } from '@/lib/nerd-icons'
import { devIconMap } from '@/lib/dev-icons'
import { getExtensionsBaseUrl } from '@/lib/extensions-bridge'
import { Icon } from '@zem-sh/ui'

/**
 * Agent icons (`agent:<id>`), set dynamically by the terminal addon while a
 * coding agent is detected in a pane. The addon ships its own marks as files
 * (`image:agent-<id>.svg`) for the agents it has one for; what is left here is
 * the generic fallback for the rest — a per-agent glyph where one is known, a
 * robot (nf-cod-robot, U+EE0D, in the bundled SymbolsNerdFontMono) otherwise.
 */
const AGENT_GLYPHS: Record<string, string> = {
  pi: 'π',
  claude: '✳',
  codex: '⌘',
  opencode: '◆',
  gemini: '✦',
  copilot: '✦',
}

export function resolveAgentIcon(iconText: string | null): string | null {
  if (!iconText?.startsWith('agent:')) return null
  const id = iconText.slice('agent:'.length).trim().toLowerCase()
  return AGENT_GLYPHS[id] ?? '\uee0d'
}

export function resolvePaneIcon(iconText: string | null): string | null {
  if (!iconText) return null
  if (iconText.startsWith('agent:')) {
    return resolveAgentIcon(iconText)
  }
  if (iconText.startsWith('dev:')) {
    const key = iconText.slice(4).toLowerCase().trim()
    return devIconMap[key] ?? null
  }
  if (iconText.startsWith('nerd:') || iconText.startsWith('icon:')) {
    const key = iconText.slice(5).toLowerCase().trim()
    return nerdIconMap[key] ?? devIconMap[key] ?? null
  }
  const key = iconText.toLowerCase().trim()
  return nerdIconMap[key] ?? devIconMap[key] ?? null
}

export function resolvePaneEmoji(iconText: string | null): string | null {
  if (!iconText) return null
  if (iconText.startsWith('emoji:')) return iconText.slice(6)
  return null
}

/**
 * An image icon: `image:<url>`, a bare `data:image/…` URL, or a path relative
 * to the pane's own extension — a site's favicon, an agent's mark, anything a
 * pane or an addon hands over as pixels.
 *
 * Only `http(s)`, `data:image/` and extension-relative paths are accepted: an
 * icon is drawn, never executed, and a pane must not be able to point the app
 * at `javascript:` or a file on the user's disk.
 */
export function resolvePaneImage(iconText: string | null, addonId?: string): string | null {
  if (!iconText) return null
  const trimmed = iconText.trim()
  if (trimmed.startsWith('data:image/')) return trimmed
  if (!trimmed.startsWith('image:')) return null
  const value = trimmed.slice('image:'.length).trim()
  if (!value) return null
  if (/^https?:\/\//i.test(value)) return value
  // A bare path is a file the pane's own extension ships, served under the
  // extension's `assets/`. Nothing that climbs out of it.
  if (!addonId || value.includes('..') || !/^[\w.-]+(?:\/[\w.-]+)*$/.test(value)) return null
  return `${getExtensionsBaseUrl()}${addonId}/assets/${value}`
}

/** Hugeicons glyph data (a list of SVG elements), as opposed to a node to render. */
const isIconData = (value: unknown): value is IconSvgElement => Array.isArray(value)

export function renderIconOrEmoji(
  iconText: string | null,
  fallback?: PaneIcon | React.ReactNode,
  className?: string,
  addonId?: string,
): React.ReactNode {
  const image = resolvePaneImage(iconText, addonId)
  if (image) return <img src={image} alt="" aria-hidden className={cn('size-full object-contain', className)} />

  const emoji = resolvePaneEmoji(iconText)
  if (emoji) return <span className={cn('size-full flex items-center justify-center text-sm leading-none', className)}>{emoji}</span>

  const nerdCode = resolvePaneIcon(iconText)
  if (nerdCode) return (
    <span
      data-nerd-font=""
      className={cn('size-full flex items-center justify-center leading-none', className)}
      style={{ fontFamily: "'SymbolsNerdFontMono', monospace" }}
    >
      {nerdCode}
    </span>
  )

  if (!fallback) return null
  if (isIconData(fallback) || typeof fallback === 'function') {
    return <Icon icon={fallback} className={cn('size-full', className)} />
  }
  return fallback
}

export const nerdIconKeys = Object.keys(nerdIconMap)
export const nerdIconCategoriesList = nerdIconCategories

export function NerdIcon({ name, className }: { name: string; className?: string }) {
  const code = resolvePaneIcon(name)
  if (!code) return null
  return (
    <span
      data-nerd-font=""
      className={cn('size-full flex items-center justify-center leading-none', className)}
      style={{ fontFamily: "'SymbolsNerdFontMono', monospace" }}
    >
      {code}
    </span>
  )
}
