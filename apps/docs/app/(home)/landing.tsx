import { cva } from 'class-variance-authority';
import type { ReactNode } from 'react';
import { ImageIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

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

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2
      className={cn(
        headingVariants({
          variant: 'h2',
          className: 'mt-8 text-brand text-center mb-4 col-span-full',
        }),
      )}
    >
      {children}
    </h2>
  );
}

export function FeatureList({ items }: { items: string[] }) {
  return (
    <ul className="text-xs list-disc list-inside space-y-1.5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export function FeatureCard({
  icon,
  title,
  children,
  variant,
  image,
  flip = false,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  variant?: 'default' | 'secondary';
  /** Screenshot slot — replace the placeholder with a real feature image. */
  image?: ReactNode;
  /** When set, the image sits on the right (desktop) — alternate cards for a zig-zag layout. */
  flip?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex gap-4 flex-col p-4 md:flex-row',
        flip && 'md:flex-row-reverse',
      )}
    >
      <div className='flex-1'>
        {image}
      </div>
      <div className='flex-1'>
        <div className="text-brand mb-4">{icon}</div>
        <h3 className={cn(headingVariants({ variant: 'h3' }))}>{title}</h3>
        <div className="flex flex-col gap-2">{children}</div>
      </div>
    </div>
  );
}

/**
 * Placeholder frame for a feature screenshot. Swap the dashed box for a real
 * `<Image src={...} />` when the artwork is ready — keep the same aspect ratio.
 */
export function FeatureImage({ label }: { label: string }) {
  return (
    <div
      aria-hidden
      className="relative flex aspect-[16/10] items-center justify-center overflow-hidden rounded-xl border border-dashed border-fd-border bg-fd-secondary/40"
    >
      <div className="flex flex-col items-center gap-1.5 text-fd-muted-foreground">
        <ImageIcon className="size-5" />
        <p className="text-xs font-medium tracking-wide uppercase">{label}</p>
        <p className="text-[10px] text-fd-muted-foreground/70">screenshot placeholder</p>
      </div>
    </div>
  );
}
