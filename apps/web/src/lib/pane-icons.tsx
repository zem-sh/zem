import React from 'react'
import { cn } from '@/lib/utils'
import { nerdIconMap, nerdIconCategories } from '@/lib/nerd-icons'
import { devIconMap } from '@/lib/dev-icons'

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

export function renderIconOrEmoji(
  iconText: string | null,
  fallback?: React.ComponentType<{ className?: string }> | React.ReactNode,
  className?: string,
): React.ReactNode {
  const emoji = resolvePaneEmoji(iconText)
  if (emoji) return <span className={cn('size-full flex items-center justify-center text-lg leading-none', className)}>{emoji}</span>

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
  if (typeof fallback === 'function') {
    const FallbackIcon = fallback as React.ComponentType<{ className?: string }>
    return <FallbackIcon className={cn('size-full stroke-2', className)} />
  }
  if (typeof fallback === 'object' && fallback !== null && '$$typeof' in fallback) {
    if ('type' in fallback) return fallback
    const FallbackIcon = fallback as React.ComponentType<{ className?: string }>
    return <FallbackIcon className={cn('size-full stroke-2', className)} />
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
