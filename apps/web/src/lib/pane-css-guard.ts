// Runtime CSS isolation guard.
//
// Pane bundles inject a <style> into document.head tagged with `data-pane-css`.
// This guard strips any global-scope rules from those sheets (Tailwind preflight
// element resets, :root/:host theme vars, universal selectors) so a pane — even
// a third-party one we don't control — can never override host-app styles.
//
// It also wraps what survives in `@layer pane`, the layer index.css declares
// between `base` and `components`. Without that, a pane's utilities land in a
// layer that comes after the app's `utilities`, and its copy of `.flex`,
// `.hidden`, … silently beats the app's for equal specificity.
//
// It is a defense-in-depth layer: our own panes already ship utilities-only CSS
// at build time. This catches anything a future or third-party pane injects at runtime.

const AT_RULE_NAMES: Record<string, string> = {
  Media: 'media',
  Supports: 'supports',
  LayerBlock: 'layer',
  LayerStatement: 'layer',
  Container: 'container',
  Scope: 'scope',
  Document: 'document',
}

function atRuleName(rule: CSSRule): string {
  const ctor = (rule.constructor?.name || '').replace(/^CSS/, '').replace(/Rule$/, '')
  return AT_RULE_NAMES[ctor] ?? ctor.toLowerCase()
}

// True for selectors that can match elements outside the pane subtree.
function isGlobalSelector(selector: string): boolean {
  const s = selector.trim()
  if (!s) return true
  // universal / bare-element resets: `*`, `*::before`, `h1, h2, …`
  if (/^\s*\*/.test(s)) return true
  if (/^\s*[a-zA-Z][a-zA-Z0-9-]*/.test(s)) return true
  // bare pseudo-element resets: `::file-selector-button`, `::backdrop`
  if (/^\s*::/.test(s)) return true
  // document-scoped targets: `:root`, `:host`, `html`, `body` (and variants
  // like `html,:host`, `:is(:root)`). Class/id/special-chars prefix = safe.
  if (/(^|[^.#\w-])(:root|:host|html|body)(?=$|[^\w-])/.test(s)) return true
  return false
}

function sanitizeRules(rules: CSSRuleList | readonly CSSRule[]): string {
  let out = ''
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i]
    if (rule.type === CSSRule.STYLE_RULE) {
      const styleRule = rule as CSSStyleRule
      if (!isGlobalSelector(styleRule.selectorText)) {
        out += styleRule.cssText
      }
      continue
    }
    const anyRule = rule as unknown as { cssRules?: CSSRuleList }
    if (Array.isArray(anyRule.cssRules)) {
      if (rule.type === CSSRule.KEYFRAMES_RULE) {
        out += rule.cssText
        continue
      }
      const inner = sanitizeRules(anyRule.cssRules)
      if (inner) {
        const name = atRuleName(rule)
        const prelude = (rule as unknown as { conditionText?: string }).conditionText
        out += prelude ? `@${name} ${prelude}{${inner}}` : `@${name}{${inner}}`
      }
      continue
    }
    // @property, @font-face, keyframe steps, etc. — non-painting metadata or
    // scoped-by-our-own-rules; keep as-is.
    out += rule.cssText
  }
  return out
}

function sanitizeCss(css: string): string {
  const probe = document.createElement('style')
  probe.textContent = css
  document.head.appendChild(probe)
  const sheet = probe.sheet
  const out = sheet ? sanitizeRules(sheet.cssRules) : css
  probe.remove()
  return out
}

function sanitizePaneStyle(style: HTMLStyleElement): void {
  if (style.dataset.paneCssSanitized) return
  style.dataset.paneCssSanitized = '1'
  const css = style.textContent
  if (!css) return
  style.textContent = `@layer pane{${sanitizeCss(css)}}`
}

// Install once. Must run BEFORE registerPanes() so pane styles injected during
// registration are caught. Returns the observer for teardown if needed.
export function installPaneCssGuard(): MutationObserver | null {
  if (typeof MutationObserver === 'undefined') return null
  document.querySelectorAll<HTMLStyleElement>('style[data-pane-css]').forEach(sanitizePaneStyle)

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node instanceof HTMLStyleElement && node.hasAttribute('data-pane-css')) {
          sanitizePaneStyle(node)
        }
      }
    }
  })
  observer.observe(document.head, { childList: true })
  return observer
}
