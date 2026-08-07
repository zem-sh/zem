// Flash labeling for interactive targets — a web port of flash.nvim's labeler
// (lua/flash/labeler.lua). Every opted-in element (`data-flash`) in the view is a
// candidate; candidates are ranked spatially (top→bottom, left→right) and each
// gets the first unused label from a home-row alphabet, exactly like flash picks
// `labels[1]` for each match. When there are more candidates than letters the
// labels grow in length (`f`, `j`, … then `ff`, `jf`, …) so every target keeps a
// unique, prefix-unambiguous combination.

export const FLASH_ALPHABET = 'fjdkslaghewourtwnmczyxbv'

export interface FlashTarget {
  el: HTMLElement
  /** The key combination the user must type to trigger this target. */
  label: string
  /** How to activate the target once its label is typed. */
  action: 'click' | 'focus'
  /** Human-readable name for the target (aria-label / text / data-flash-label). */
  desc: string
  x: number
  y: number
  w: number
  h: number
}

/** Minimum label length that can cover `count` candidates with `alphabet`. */
export function labelLengthFor(count: number, alphabet: string): number {
  let len = 1
  let capacity = alphabet.length
  while (count > capacity) {
    capacity *= alphabet.length
    len += 1
  }
  return len
}

/**
 * Deterministic index → label mapping. Little-endian mixed radix over the
 * alphabet, so the first char cycles for consecutive candidates (adjacent
 * targets get distinct first letters) and every label of a given length is
 * unique.
 */
export function labelForIndex(index: number, length: number, alphabet: string): string {
  const k = alphabet.length
  const digits: number[] = []
  let n = index
  for (let d = 0; d < length; d++) {
    digits.push(n % k)
    n = Math.floor(n / k)
  }
  return digits.map((d) => alphabet[d]!).join('')
}

const CLICKABLE_ROLES = new Set([
  'button',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'link',
  'tab',
  'switch',
  'checkbox',
  'radio',
])

function isClickable(el: HTMLElement): boolean {
  const tag = el.tagName
  if (tag === 'BUTTON' || tag === 'A') return true
  return CLICKABLE_ROLES.has(el.getAttribute('role') ?? '')
}

/** Collect every visible element opted into flash via `[data-flash]`. */
export function collectFlashTargets(root: ParentNode = document): FlashTarget[] {
  const els = root.querySelectorAll<HTMLElement>('[data-flash]')
  const targets: FlashTarget[] = []

  for (const el of els) {
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) continue
    if (rect.bottom < 0 || rect.top > window.innerHeight) continue
    if (rect.right < 0 || rect.left > window.innerWidth) continue

    targets.push({
      el,
      action: el.dataset.flashAction === 'focus' ? 'focus' : isClickable(el) ? 'click' : 'focus',
      desc: el.dataset.flashLabel ?? el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.textContent?.trim() ?? '',
      x: rect.left,
      y: rect.top,
      w: rect.width,
      h: rect.height,
      label: '',
    })
  }

  // Rank candidates like flash's labeler filter(): closest to the top of the
  // view first, then left-to-right. The first candidates win the home-row keys.
  targets.sort((a, b) => a.y - b.y || a.x - b.x)

  const length = labelLengthFor(targets.length, FLASH_ALPHABET)
  targets.forEach((t, i) => { t.label = labelForIndex(i, length, FLASH_ALPHABET) })

  return targets
}

/** Perform a candidate's default action: click it, or move focus to it. */
export function activateFlashTarget(target: FlashTarget): void {
  if (target.action === 'focus') {
    target.el.focus({ preventScroll: true })
    return
  }
  target.el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
}
