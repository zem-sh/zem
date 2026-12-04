# @zem-sh/ui

The shared components of zem: buttons, inputs, selects, dialogs, popovers, menus, tabs, tables, the pane shells (`PaneHeader`, `PaneFooter`, `PanePreview`, `PaneWelcome`, `PaneScrollArea`) and the `Icon` wrapper over Hugeicons.

Used by [zem](https://github.com/zem-sh/zem) — the host web/desktop app and every pane extension render the same components from this one package, so a pane looks like the app it lives in.

## Install

```sh
npm install @zem-sh/ui
# or
pnpm add @zem-sh/ui
```

Like the rest of zem's published packages it ships TypeScript source (`src/`) rather than a compiled bundle, so it needs a toolchain that compiles `.ts` files resolved from `node_modules` — [Vite](https://vite.dev), esbuild, webpack + ts-loader, and so on.

`react`, `react-dom`, `@base-ui/react`, `@hugeicons/react`, `@hugeicons/core-free-icons`, `class-variance-authority`, `clsx` and `tailwind-merge` are peer dependencies: the host provides one copy of each and panes reuse it.

## Styling

The components are styled with Tailwind classes that resolve against the app's theme variables (`--background`, `--primary`, `--border`, …). The package does not define colors: the host owns the values and hands them to a pane root as CSS custom properties, and `theme.css` maps those properties into Tailwind's color scale (`@theme inline`). Import it once where the theme is set up:

```ts
import '@zem-sh/ui/theme.css'
```

Your Tailwind build has to scan this package, otherwise none of its classes are emitted:

```css
@import "tailwindcss";
@source "../node_modules/@zem-sh/ui/src";
```

## One instance per host

Extensions externalize this package and import it at runtime, so the app and its panes share one module instance — in zem that goes through the host's import map (`/vendor/zem-ui.js` in prod, source in dev).

## Usage

```tsx
import { Button, Icon, Input, Popover, PopoverContent, PopoverTrigger } from '@zem-sh/ui'
import { Search01Icon } from '@hugeicons/core-free-icons'

<Input startAddon={<Icon icon={Search01Icon} size="lg" />} placeholder="Search" />
```

Everything is exported from the package root. Two conventions worth knowing:

- **`Icon`** takes Hugeicons glyph data (or a component that draws its own) and one of seven sizes (`xs` … `3xl`, default `xl`); use it instead of `HugeiconsIcon` so glyphs match the buttons around them.
- **`cn`** is exported here and is the only class-name helper in the design system; the app re-exports it rather than keeping its own.

## License

[MIT](./LICENSE) © zem-sh
