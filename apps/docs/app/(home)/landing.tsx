import { cva } from 'class-variance-authority';
import type { ReactNode } from 'react';
import { ImageIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Lucide glyphs fill their 24-unit viewBox by different amounts, so at one CSS
 * size they read as different optical sizes — `Terminal` inks 16x14 units while
 * `Server` and `Puzzle` ink 20x20, which is 43% more area and leaves 1.35px of
 * padding inside a 16px box instead of 2.65px. That is what makes the gap to a
 * neighbouring title look tighter on some rows than others.
 *
 * These sizes put every glyph's ink at roughly the same ~10.7px, matching
 * `Terminal`. Re-measure if you swap an icon rather than defaulting to `size-4`.
 */
export const iconSize = {
  terminal: 'size-4',
  gitBranch: 'size-[14px]',
  folderTree: 'size-[14px]',
  fileText: 'size-[13px]',
  gauge: 'size-[13px]',
  server: 'size-[13px]',
} as const;

export const headingVariants = cva('font-medium tracking-tight', {
  variants: {
    variant: {
      h2: 'text-3xl lg:text-4xl',
      h3: 'text-xl lg:text-2xl',
    },
  },
});

export const cardVariants = cva('rounded-2xl text-sm p-4 bg-origin-border shadow-lg', {
  variants: {
    variant: {
      secondary: ' text-brand-secondary-foreground',
      default: 'border ',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
});

/** Centered section intro: small eyebrow, heading, one-line lede. */
export function SectionHeader({
  eyebrow,
  title,
  description,
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  className?: string;
}) {
  return (
    <div className={cn('mx-auto max-w-2xl text-center', className)}>
      {eyebrow && (
        <p className="text-xs font-medium uppercase tracking-wider text-fd-muted-foreground">
          {eyebrow}
        </p>
      )}
      <h2 className={cn(headingVariants({ variant: 'h2' }), 'mt-2 text-brand')}>{title}</h2>
      {description && <p className="mt-3 text-fd-muted-foreground">{description}</p>}
    </div>
  );
}

/** A feature card: icon chip, title, one-line summary, supporting points. */
export function Feature({
  icon,
  title,
  description,
  items,
  className,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  items?: string[];
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col rounded-2xl bg-fd-card p-5', className)}>
      <span className="flex size-9 items-center justify-center rounded-lg bg-fd-secondary text-brand">
        {icon}
      </span>
      <h3 className="mt-4 text-lg font-medium tracking-tight">{title}</h3>
      <p className="mt-2 text-sm text-fd-muted-foreground">{description}</p>
      {items && (
        <ul className="mt-4 space-y-2 text-sm text-fd-muted-foreground">
          {items.map((item) => (
            <li key={item} className="flex gap-2">
              <span className="mt-2 size-1 shrink-0 rounded-full bg-fd-muted-foreground/60" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A feature spotlight: copy on one side, a code sample (or any media) on the other.
 *
 * On mobile the copy always comes first; `flip` only swaps the columns from `lg` up.
 * Both columns are `min-w-0` so a wide code block scrolls inside itself instead of
 * stretching the grid.
 */
export function Spotlight({
  icon,
  title,
  description,
  items,
  media,
  flip = false,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  items?: string[];
  media: ReactNode;
  flip?: boolean;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-center lg:gap-8">
      <div className={cn('min-w-0', flip && 'lg:order-2')}>
        <span className="flex size-9 items-center justify-center rounded-lg bg-fd-secondary text-brand">
          {icon}
        </span>
        <h3 className={cn(headingVariants({ variant: 'h3' }), 'mt-4')}>{title}</h3>
        <p className="mt-2 text-fd-muted-foreground">{description}</p>
        {items && (
          <ul className="mt-4 space-y-2 text-sm text-fd-muted-foreground">
            {items.map((item) => (
              <li key={item} className="flex gap-2">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-fd-muted-foreground/60" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={cn('min-w-0', flip && 'lg:order-1')}>{media}</div>
    </div>
  );
}

/**
 * Placeholder for a card image. Swap it for
 * `<Image src={…} alt="…" className="aspect-[16/10] w-full rounded-xl object-cover" />` once the
 * artwork exists — keep 16:10 so the cards in a row stay the same height.
 */
export function ImageSlot({ label }: { label: string }) {
  return (
    <div
      aria-hidden
      className="flex aspect-[16/10] w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-fd-border bg-fd-secondary/40 text-fd-muted-foreground"
    >
      <ImageIcon className="size-5" />
      <p className="text-xs font-medium uppercase tracking-wide">{label}</p>
      <p className="text-[10px] text-fd-muted-foreground/70">screenshot placeholder</p>
    </div>
  );
}

/**
 * Plain feature block — icon beside the title, optional image on top. No card chrome.
 *
 * The icon only shares a row with the title, so the identifier, description and
 * action below all start at the block's left edge instead of sitting in an
 * icon-width gutter.
 */
export function MiniFeature({
  icon,
  title,
  description,
  meta,
  image,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  /** Optional monospace line under the title, e.g. an identifier. */
  meta?: string;
  /** Optional full-width image (or placeholder) above the text. */
  image?: ReactNode;
  /** Optional control under the description, e.g. a link to the reference. */
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col">
      {image}
      <div className="flex min-w-0 justify-between gap-2 pl-2 pt-4">
        <div className='mb-2'>
          <div className='flex items-center gap-2'>
            <span className="shrink-0 text-brand">{icon}</span>
            <h3 className="min-w-0 font-medium">{title}</h3>
          </div>
          {meta && (
            <p className="mt-0.5 truncate font-mono text-xs text-fd-muted-foreground">{meta}</p>
          )}
        </div>
        <div>
          {action && <div>{action}</div>}
        </div>
      </div>
      <p className="mt-2 pl-2 text-sm text-fd-muted-foreground">{description}</p>
    </div>
  );
}
