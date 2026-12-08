import React from 'react'
import { type PaneIcon } from '@zem-sh/pane'
import { type IconSvgElement } from '@hugeicons/react'
import { cn } from '@/lib/utils'
import { nerdIconMap, nerdIconCategories } from '@/lib/nerd-icons'
import { devIconMap } from '@/lib/dev-icons'
import { Icon } from '@zem-sh/ui'

/**
 * Agent icons (`agent:<id>`), set dynamically by the terminal addon while a
 * coding agent is detected in a pane. A few agents get a signature glyph
 * (Pi's π, Claude's ✳, ...); everything else falls back to a generic robot
 * (nf-cod-robot, U+EE0D, in the bundled SymbolsNerdFontMono).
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

/** Hugeicons glyph data (a list of SVG elements), as opposed to a node to render. */
const isIconData = (value: unknown): value is IconSvgElement => Array.isArray(value)

export function renderIconOrEmoji(
  iconText: string | null,
  fallback?: PaneIcon | React.ReactNode,
  className?: string,
): React.ReactNode {
  const emoji = resolvePaneEmoji(iconText)
  if (emoji) return <span className={cn('size-full flex items-center justify-center text-sm leading-none', className)}>{emoji}</span>

  const nerdCode = resolvePaneIcon(iconText)
  if (nerdCode) return (
    <span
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
      className={cn('size-full flex items-center justify-center leading-none', className)}
      style={{ fontFamily: "'SymbolsNerdFontMono', monospace" }}
    >
      {code}
    </span>
  )
}
