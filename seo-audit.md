# Zem docs — SEO audit

Audited `apps/docs` (Next 16.3.0 + fumadocs) against the working tree on `dev`, including the
uncommitted SEO work already in progress.

**Method:** served HTML from the running dev server on `:3000`, `/robots.txt`, `/sitemap.xml`,
`/manifest.webmanifest`, `/llms.txt`, OG image routes, and source reads. Every finding below is
tagged `VERIFIED` (observed in a response or a file) or `UNVERIFIED` (inferred, needs a check).

---

## What's already done (in the work tree, uncommitted)

| Area | State |
| --- | --- |
| `lib/metadata.ts` | `SITE_NAME`, `DEFAULT_TITLE`, `DEFAULT_DESCRIPTION`, `DEFAULT_OG_IMAGE`, `DEFAULT_TWITTER_IMAGE`, `baseUrl` from `NEXT_PUBLIC_SITE_URL` → `VERCEL_PROJECT_PRODUCTION_URL` → env fallback. `createMetadata()` now emits both OG and Twitter. |
| `app/layout.tsx` | `applicationName`, `keywords`, `authors`, `creator`, `publisher`, `category`, `robots` + `googlebot` directives, `alternates.types` for `/llms.txt`. |
| `app/robots.ts` | New. `allow: /`, `disallow: /api/, /static.json, /export/`, sitemap + host. |
| `app/sitemap.ts` | Dedupes via a `seen` set, splits docs vs non-docs priorities, adds `/panes`. |
| `app/manifest.ts` | New. Name, description, theme colours, icons. |
| `app/apple-icon.png` | New, 180×180. |
| `public/banner.png` | Replaced with a 1200×630 **placeholder** ("OPEN GRAPH PLACEHOLDER · 1200×630"). |
| `public/twitter-banner.png` | New 1200×600 **placeholder** ("TWITTER CARD PLACEHOLDER · 1200×600"). |
| `lib/og/mono.tsx` | `site` default changed to `'Zem'`. |

Verified working in served HTML: title/description, `og:*`, `twitter:*` including
`summary_large_image`, `theme-color`, `manifest`, favicon + apple-touch-icon, `llms.txt` (200),
`/manifest.webmanifest` (200), both OG image routes (200, `image/png`, ~46 KB), sitemap (143 URLs).

---

## Status after the fix pass

Findings 1 and 2 were fixed first, then the rest. Verified against a production build
(`next build`, 439 pages, served by `next start`) and against the dev server on `:3000`.

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | `/robots.txt` 500 / fumadocs.dev leftover | **Fixed.** `public/robots.txt` deleted (recycle bin). `/robots.txt` → 200, `Host` and `Sitemap` resolve to the real origin. |
| 2 | Soft 404s | **Fixed.** `notFound()` in `app/docs/[[...slug]]/page.tsx`. `/docs/does-not-exist` → 404 with `noindex`. |
| 3 | No canonicals | **Fixed.** `alternates.canonical` on root, `/panes`, `/download` and every docs page (from `page.url`). |
| 4 | Header logo has no accessible name | **Fixed.** `components/layouts/shared.tsx` adds an `sr-only` "Zem" span and `aria-hidden` on the SVG. |
| 5 | Nav preview shows the OG placeholder | **Fixed.** New `public/nav-preview.png` placeholder; `app/(home)/layout.tsx` imports it instead of `banner.png`. |
| 6 | No structured data | **Fixed.** New `lib/structured-data.tsx`: `WebSite` + `Organization` on every page, `BreadcrumbList` + `TechArticle` on docs pages. |
| 7 | `/docs` `og:url` trailing slash | **Fixed.** Now uses `page.url`. |
| 8 | Home page has no `og:url` | **Fixed.** Root layout sets `openGraph.url: '/'`. |
| 9 | `/panes`, `/download` hardcode `https://zem.sh` | **Fixed.** Relative paths, resolved by `metadataBase`. |
| 10 | Docs OG images lack `og:image:alt` | **Fixed.** `alt: page.data.title`. |
| 11 | No `twitter:site` / `twitter:creator` | **Not fixed — needs your input.** No Zem X account verified. A wrong handle is worse than none. |
| 12 | Duplicate `Overview` title | **Fixed.** `content/docs/server/panes/index.mdx` is now `Addon system`. |
| 13 | Sitemap `lastmod` missing on 121/143 | **Resolved / partly by design.** `addons.mdx` was dev cache staleness — it has `lastmod` in production. The 117 OpenAPI pages have no `lastModified` because they are generated from `openapi.json`; omitted deliberately, see below. |
| 14 | OpenAPI pages at priority 0.7 | **No change needed — the audit was wrong.** See correction below. |
| 15 | `lib/og/mono.tsx` dead code | **Fixed.** Deleted (recycle bin). Unreferenced; `app/og/[...slug]/generate.tsx` is the live generator. |
| 16 | `next-env.d.ts` churn | **Left alone.** Generator output; flips between `.next/types` and `.next/dev/types` on every `next dev` / `next typegen`. Reverting is churn with no effect. |
| 17 | `text: 'Api'` | **Fixed.** Now `API`. |
| 18 | Nav preview `alt="Preview"` | **Fixed.** Now `alt="Zem documentation preview"`. |
| 19 | `keywords` meta | No action, as before. |
| 20 | 404 has no `noindex` | **Fixed** by finding 2 — Next injects it for 404 responses. |

### Correction to finding 14

The audit claimed all 118 OpenAPI operation pages sat at `priority: 0.7`, the same as
hand-written docs. That was wrong — it asserted a priority without reading the sitemap.
Measured from the served sitemap, they are already at `changeFrequency: monthly`,
`priority: 0.5`, below the hand-written docs at `weekly` / `0.7`:

```
 22 ('docs',      'weekly',  '0.7')
  1 ('docs',      'weekly',  '0.8')
117 ('openapi-op','monthly', '0.5')
  1 ('static',    'monthly', '0.8')
  1 ('static',    'weekly',  '0.8')
  1 ('static',    'weekly',  '1')
```

No change was needed.

### Why the 117 OpenAPI pages keep no `lastmod`

The obvious fix — `fs.stat` on `openapi.json` — would be actively harmful. On a fresh checkout
or CI clone, mtime is the checkout time, so every deploy would report every generated page as
modified "now". Google treats an always-current `lastmod` as noise. A missing `lastmod` is
read as "unknown" rather than as a wrong claim, so it is omitted.

### Two known limitations of the 404 fix

1. **The 404 body is client-rendered.** Next's not-found boundary is a client boundary: the
   markup arrives in the RSC payload and renders after hydration, so the served HTML body has
   no `<h1>`. This is Next behaviour for `notFound()`, not something the app controls. It does
   not affect SEO because the page is `noindex`.
2. **The root layout's `index, follow` still ships on the 404**, next to the injected `noindex`.
   A regular `not-found.js` cannot export metadata — the Next docs only document a `metadata`
   export for `global-not-found.js` — so the root `robots` cannot be overridden here. Crawlers
   apply the most restrictive directive, so `noindex` wins. Making it clean would mean switching
   to `experimental.globalNotFound`, which is a larger change than this audit covers.

### Pre-existing blocker — now fixed

`next build` for `apps/docs` used to fail on a type error in `lib/orama/client.ts`
(`TS2353: 'sessionId' does not exist in type 'ProjectManagerConfig'`). `ProjectManagerConfig` in
`@orama/core@1.2.19` requires `projectId` and `apiKey`; it has no `sessionId`.

Git history shows commit `86806304` renamed `projectId` to `sessionId`. Reverting that one field
fixes the build. It also fixes a runtime bug the type error was hiding: with `sessionId`, the
client was constructed with `projectId: undefined`, so every search request went to
`/v1/collections/undefined/search` and failed with
`Bad Request: {"error":"Collection undefined not found"}`. That affected the MCP `search` tool
(`app/api/mcp/route.ts`) and the 404 suggestions (`app/docs/[[...slug]]/suggestions.ts`).

Verified against the real client with the app's `.env`:

```
projectId (fixed): OK — hits=0
sessionId (old)  : FAILED — Bad Request: {"error":"Collection undefined not found"}
   (path: https://collections.orama.com/v1/collections/undefined/search?api-key=…)
```

`hits=0` is expected locally: the index is populated by `scripts/update-orama-index.ts`, which
returns early unless `ORAMA_PRIVATE_API_KEY` is set, and that key is not in `.env`. The point is
that the request now resolves a real collection instead of `undefined`.

`npx tsc --noEmit` is now clean — no errors at all. `npx next build` exits 0 with no
`typescript.ignoreBuildErrors` bypass, generating 439 static pages.

---

## Original audit

Audited `apps/docs` (Next 16.3.0 + fumadocs) against the working tree on `dev`, including the
uncommitted SEO work already in progress.

### 1. `/robots.txt` is broken — and the leftover file points at fumadocs.dev

`VERIFIED` — `GET /robots.txt` returns **HTTP 500** in dev:

```
A conflicting public file and page file was found for path /robots.txt
```

Two sources define it: `public/robots.txt` and `app/robots.ts`. The 500 is raised by
`next/dist/server/lib/router-server.js:420`, which is gated on `opts.dev`.

`public/robots.txt` is a fumadocs starter leftover:

```
User-agent: *
Allow: /

Host: https://fumadocs.dev
Sitemap: https://fumadocs.dev/sitemap.xml
```

`UNVERIFIED` — which of the two wins under `next start`. The conflict check only exists on the
`opts.dev` path, so production raises no error and one file silently wins. Either outcome is bad:
a 500 means crawlers get no directives and no sitemap pointer at all; the leftover means the
production site advertises `fumadocs.dev` as its host and sitemap.

**Fix:** delete `public/robots.txt`, keep `app/robots.ts`. Resolves both the dev 500 and the
production ambiguity.

### 2. Soft 404s — every nonexistent docs URL returns 200 and is indexable

`VERIFIED` — `GET /docs/does-not-exist` returns **HTTP 200** with:

```html
<title>Not Found | Zem</title>
<meta name="robots" content="index, follow">
```

Cause: `app/docs/[[...slug]]/page.tsx:49-54` returns the `<NotFound />` component as a normal
render instead of calling `notFound()`. Returning a component does not set the response status, so
the 404 page is served as a 200 with `index, follow`.

Consequence: any crawled or linked bad URL becomes an indexable "Not Found | Zem" page. Enough of
them and the site accumulates thin duplicate content. `generateMetadata` already returns
`title: 'Not Found'` for this branch (`page.tsx:159-162`), so the branch is intentional — only the
status code is wrong.

**Fix:** call `notFound()` instead of returning the component, and add `robots: { index: false,
follow: false }` to the not-found metadata.

---

## High

### 3. No canonical URLs anywhere

`VERIFIED` — zero `rel="canonical"` tags on `/`, `/panes`, `/download`, `/docs`, `/docs/server/panes`.

Combined with the trailing-slash `og:url` (finding 7), the hardcoded production URLs (finding 9),
and any preview/staging deployment, this is an open duplicate-content risk.

**Fix:** set `alternates.canonical` in `createMetadata()` from the resolved page URL, and have the
docs route derive it from `page.url` rather than rebuilding the path.

### 4. Header logo link has no accessible name

`VERIFIED` — the home link in the served header is:

```html
<a class="inline-flex items-center gap-2.5 font-semibold" href="/">
  <svg width="24" height="24" viewBox="0 0 5 5" ...>…</svg>
</a>
```

It contains only an SVG — no text, no `aria-label`, no `title`. `components/layouts/shared.tsx:29-34`
sets `nav.title` to `<ZemIcon />` alone.

This is the most important internal link on every page and it carries no anchor text for crawlers
or screen readers.

**Fix:** add a visually-hidden "Zem" label or `aria-label="Zem"` to the nav title, and mark the
SVG `aria-hidden`.

### 5. Header dropdown preview shows the OG placeholder

`VERIFIED` in source — `app/(home)/layout.tsx:11`:

```tsx
import Preview from '@/public/banner.png';
```

That file is now the placeholder carrying the text "OPEN GRAPH PLACEHOLDER · 1200×630" and
"Replace public/banner.png". The Documentation nav dropdown renders it as the "Getting Started"
card image, so users see the placeholder instructions in the header.

**Fix:** give the nav preview its own asset (e.g. `public/nav-preview.png`), or point it at
`hero-preview.jpeg`. Don't share the OG image with in-page UI.

### 6. No structured data

`VERIFIED` — zero `application/ld+json` blocks on any audited page.

Missing: `WebSite` (with `SearchAction` for the docs search), `Organization`, `SoftwareApplication`
for Zem, `TechArticle` per docs page, `BreadcrumbList` for the docs hierarchy.

**Fix:** add a JSON-LD component in the root layout for `WebSite` + `Organization`, and a per-page
`TechArticle` + `BreadcrumbList` in the docs route.

---

## Medium

### 7. `og:url` on `/docs` has a trailing slash

`VERIFIED` — `/docs` emits `og:url = http://localhost:3000/docs/` while the sitemap lists
`/docs` without one.

Cause: `app/docs/[[...slug]]/page.tsx:176` builds the URL as `` `/docs/${page.slugs.join('/')}` ``,
which yields `/docs/` when `slugs` is empty. `/docs/server/panes` is correct.

**Fix:** use `page.url` directly.

### 8. Home page has no `og:url`

`VERIFIED` — `/` emits no `og:url` tag. `app/(home)/page.tsx` exports no `metadata`, so only the
root default applies and `createMetadata` only sets `openGraph.url` when a caller overrides it.

**Fix:** give the landing page an explicit `metadata` export with `openGraph.url: '/'`.

### 9. `/panes` and `/download` hardcode the production domain

`VERIFIED` in source — both set `openGraph.url` to a literal `https://zem.sh/...` while every other
URL derives from `baseUrl`. On a preview or staging deployment these emit the production URL.

**Fix:** use relative paths (`'/panes'`, `'/download'`) and let `metadataBase` resolve them.

### 10. Docs OG images have no `og:image:alt`

`VERIFIED` — `/docs` and `/docs/server/panes` emit `og:image`, `og:image:width`,
`og:image:height` but no `og:image:alt`.

Cause: `app/docs/[[...slug]]/page.tsx:166-170` builds the image object with url/width/height only.
The root default image does have alt text, so this is a docs-only gap.

**Fix:** add `alt: page.data.title` (or a title-derived sentence) to that object.

### 11. No `twitter:site` or `twitter:creator`

`VERIFIED` — absent on all audited pages. `createMetadata` sets `card`, `title`, `description` and
`images` only.

**Fix:** if a Zem X account exists, add `site` and `creator`. If not, leave it out — a wrong handle
is worse than none. `UNVERIFIED` whether such an account exists.

### 12. Duplicate `<title>` on two pages

`VERIFIED` — both `/docs` and `/docs/server/panes` render `Overview | Zem`. Two `title: Overview`
frontmatter entries exist under `content/docs`.

**Fix:** rename the `/docs/server/panes` frontmatter title (e.g. "Panes and addons") so titles are
unique.

### 13. Sitemap `lastmod` missing on 121 of 143 URLs

`VERIFIED` — 143 `<url>` entries, 121 with no `<lastmod>`:

- 118 OpenAPI-generated operation pages. Expected — they are generated from `openapi.json`, not
  MDX, so `lastModified` does not exist for them.
- `/`, `/panes`, `/download` — hardcoded entries in `sitemap.ts` with no `lastModified`.
- `/docs/server/panes/addons` — a tracked MDX file committed in `afa77723` (2026-12-09) that
  returns no `lastModified`. `UNVERIFIED` whether this is dev-server source staleness or a real
  gap; re-check after a clean build.

**Fix:** give the three static entries a `lastModified`, and re-check `addons.mdx` on a clean build.

### 14. OpenAPI operation pages outrank hand-written docs

`VERIFIED` — 118 of 143 sitemap URLs are `/docs/api/openapi/...` operation pages, all at
`priority: 0.7`, the same as hand-written docs pages. The sitemap is dominated by thin generated
reference pages.

**Fix:** drop generated operation pages to `0.3`–`0.4`, or exclude them from the sitemap and let
Google discover them through `/docs/api/openapi`.

---

## Low

15. `VERIFIED` — `lib/og/mono.tsx` is dead code. Nothing imports it; `app/og/[...slug]/generate.tsx`
    is the live generator. The `site = 'Zem'` change in the diff is on an unused file. Either
    delete `mono.tsx` or stop editing it.

16. `VERIFIED` — `next-env.d.ts` changed `.next/dev/types/…` → `.next/types/…`. This is `next typegen`
    churn, not SEO work. Revert unless intended.

17. `VERIFIED` — `components/layouts/shared.tsx:7` has `text: 'Api'`; should be `API`.

18. `VERIFIED` — the nav preview image has `alt="Preview"`. Non-descriptive; see finding 5.

19. `VERIFIED` — `keywords` meta is present but ignored by Google. Harmless, no action needed.

20. `VERIFIED` — `/docs/does-not-exist` has no `noindex`. Follows from finding 2.

---

## Suggested order

1. Delete `public/robots.txt` (finding 1) — one file, unblocks crawl directives and the sitemap
   pointer.
2. Fix the soft 404 (finding 2) — one call site, stops indexable junk URLs.
3. Canonicals + `og:url` corrections (3, 7, 8, 9) — all in `lib/metadata.ts` and two page files.
4. Header fixes (4, 5) — accessible logo name, separate nav preview asset.
5. Docs OG alt + unique titles (10, 12).
6. Structured data (6) — larger, do it as its own pass.
7. Sitemap tuning (13, 14).
8. Cleanup (15–18).

## Not verified

- Production `next start` behavior for `/robots.txt` (finding 1).
- Whether a Zem X/Twitter account exists (finding 11).
- `/docs/server/panes/addons` `lastModified` on a clean build (finding 13).
- Any ranking or Search Console data — this is a static and served-HTML audit only.
- No build was run. The dev server on `:3000` was already up and was only read from, never
  restarted.
