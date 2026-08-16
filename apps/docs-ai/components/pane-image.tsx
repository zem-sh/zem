import Image from 'next/image';
import { ImageIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Feature screenshot for pane docs.
 *
 * Pass `src` (and `alt`) once real artwork is ready — the component then
 * renders a rounded `<Image>`. Without `src` it renders a dashed placeholder
 * frame that keeps the same aspect ratio, so pages are already laid out.
 */
export function PaneImage({
  label,
  src,
  alt,
  className,
  aspect = 'aspect-[16/10]',
}: {
  label: string;
  src?: string;
  alt?: string;
  className?: string;
  aspect?: string;
}) {
  if (src) {
    return (
      <Image
        src={src}
        alt={alt ?? label}
        width={1600}
        height={1000}
        className={cn('w-full h-auto rounded-xl border', className)}
      />
    );
  }

  return (
    <div
      aria-hidden
      className={cn(
        'relative flex items-center justify-center overflow-hidden rounded-xl border border-dashed border-fd-border bg-fd-secondary/40',
        aspect,
        className,
      )}
    >
      <div className="flex flex-col items-center gap-1.5 text-fd-muted-foreground">
        <ImageIcon className="size-5" />
        <p className="text-xs font-medium tracking-wide uppercase">{label}</p>
        <p className="text-[10px] text-fd-muted-foreground/70">screenshot placeholder</p>
      </div>
    </div>
  );
}
