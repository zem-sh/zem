// Flash labeling for interactive targets — a web port of flash.nvim's labeler.
// Every opted-in element (`data-flash`) in the view is a candidate; candidates
// are ranked spatially (top→bottom, left→right) and the best-ranked ones get the
// shortest labels from a home-row alphabet. Up to one label per letter, a single
// key is enough; beyond that, labels grow to the shortest length that covers
// everyone while keeping as many one-key labels as still fit. Labels are
// prefix-free (no label starts another), so a typed key is never ambiguous and a
// unique prefix can fire immediately.

export const FLASH_ALPHABET = 'fjdkslaghewiourtypnmczqxbv'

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

/**
 * Deterministic index → suffix mapping. Little-endian mixed radix over the
 * alphabet, so the first char cycles fastest and every suffix is unique.
 */
function labelForIndex(index: number, length: number, alphabet: string): string {
  const k = alphabet.length
  let label = ''
  let n = index
  for (let d = 0; d < length; d++) {
    label += alphabet[n % k]!
    n = Math.floor(n / k)
  }
  return label
}

/**
 * Labels for `count` candidates, shortest first. One key per candidate while
 * they fit in the alphabet; beyond that, labels grow to the shortest uniform
 * length that covers everyone, and as many one-key labels as still fit are kept.
 * Every label is prefix-free, so a typed key is never ambiguous.
 */
export function flashLabels(count: number, alphabet: string): string[] {
  const k = alphabet.length
  if (count <= 0) return []
  if (count <= k) return [...alphabet.slice(0, count)]

  // Smallest uniform length that fits, then keep one-key labels while the
  // remaining (k - singles) prefixes can still hold the rest at that length.
  let length = 1
  let capacity = k
  while (capacity < count) {
    capacity *= k
    length += 1
  }
  const perPrefix = capacity / k
  const singles = Math.min(k, Math.floor((capacity - count) / (perPrefix - 1)))

  const labels = [...alphabet.slice(0, singles)]
  for (let p = singles; p < k && labels.length < count; p++) {
    for (let i = 0; i < perPrefix && labels.length < count; i++) {
      labels.push(alphabet[p]! + labelForIndex(i, length - 1, alphabet))
    }
  }
  return labels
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
  // view first, then left-to-right. The first candidates win the shortest keys.
  targets.sort((a, b) => a.y - b.y || a.x - b.x)

  const labels = flashLabels(targets.length, FLASH_ALPHABET)
  targets.forEach((t, i) => { t.label = labels[i]! })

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
