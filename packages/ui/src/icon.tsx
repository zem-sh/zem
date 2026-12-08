import type { ComponentPropsWithoutRef, ComponentType } from 'react'
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react'

import { cn } from './cn'

/** A Hugeicons glyph, or a component that draws its own glyph. */
export type PaneIcon = IconSvgElement | ComponentType<{ className?: string }>

/**
 * A non-interactive glyph at one of the app's standard sizes.
 *
 * The steps mirror the glyph sizes `Button` draws its icons at (see
 * `buttonVariants.size`), so an icon sitting in static UI matches the icons in
 * the buttons around it. `xl` (size-4.5) is the default because that is what
 * `Button`'s own default size uses. Anything outside the scale — or a one-off
 * override — goes through `className`, which wins over the step.
 */
const ICON_SIZES = {
  xs: 'size-2.5',
  sm: 'size-3',
  md: 'size-3.5',
  lg: 'size-4',
  xl: 'size-4.5',
  '2xl': 'size-5',
  '3xl': 'size-6',
} as const

function isIconData(icon: PaneIcon): icon is IconSvgElement {
  return Array.isArray(icon)
}

export interface IconProps extends Omit<ComponentPropsWithoutRef<'svg'>, 'width' | 'height' | 'strokeWidth'> {
  /** A Hugeicons glyph (`import { Search01Icon } from '@hugeicons/core-free-icons'`),
   *  or a component that draws its own glyph. */
  icon: PaneIcon
  /** xs 10 · sm 12 · md 14 · lg 16 · xl 18 (default) · 2xl 20 · 3xl 24 */
  size?: keyof typeof ICON_SIZES
  strokeWidth?: number
}

export function Icon({ icon, size = 'xl', className, ...rest }: IconProps) {
  const classes = cn(ICON_SIZES[size], className)
  // Pane extensions may ship a component instead of Hugeicons glyph data.
  if (isIconData(icon)) {
    return <HugeiconsIcon icon={icon} strokeWidth={2.5} className={classes} {...rest} />
  }
  const IconComponent = icon
  return <IconComponent className={classes} />
}
