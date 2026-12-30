import { useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import "./zem-loader.css";

/**
 * 3×3 dot layout, row-major. The seven "glyph" dots form the Z; the two "side"
 * dots sit either side of its centre in the theme background colour.
 */
const Z_DOTS = [
  "glyph", "glyph", "glyph",
  "side", "glyph", "side",
  "glyph", "glyph", "glyph"
] as const;

const DOT_SIZE = 32;
const DOT_GAP = 4;

const INNER_SHADOW =
  "inset 0 3px 6px rgba(0, 0, 0, 0.85), inset 0 -2px 3px rgba(255, 255, 255, 0.16)";

const SIDE_DOT_STYLE: CSSProperties = {
  width: DOT_SIZE,
  height: DOT_SIZE,
  borderRadius: "9999px",
  background: "var(--background)",
  boxShadow: INNER_SHADOW
};

const GLYPH_DOT_STYLE: CSSProperties = {
  ...SIDE_DOT_STYLE,
  background: "var(--muted)"
};

const ACTIVE_DOT_STYLE: CSSProperties = {
  ...SIDE_DOT_STYLE,
  background: "var(--foreground)"
};

interface ZemDotGlyphProps {
  className?: string;
  /** Diameter of one dot in px. The gap scales with it. */
  size?: number;
}

/** Static dot-matrix "Z" in muted tone with black side dots and an inset shadow. */
export function ZemDotGlyph({ className, size = DOT_SIZE }: ZemDotGlyphProps) {
  const [activeDot, setActiveDot] = useState<number | null>(null);
  const gap = Math.max(1, Math.round(size * (DOT_GAP / DOT_SIZE)));

  return (
    <div
      role="group"
      aria-label="Zem"
      className={`grid shrink-0 select-none ${className ?? ""}`}
      style={{ gridTemplateColumns: `repeat(3, ${size}px)`, gap }}
    >
      {Z_DOTS.map((tone, index) => (
        <button
          key={index}
          type="button"
          aria-label={`Dot ${index + 1}`}
          aria-pressed={activeDot === index}
          onPointerDown={() => setActiveDot(index)}
          onPointerUp={() => setActiveDot(prev => (prev === index ? null : prev))}
          onPointerLeave={() => setActiveDot(prev => (prev === index ? null : prev))}
          onPointerCancel={() => setActiveDot(prev => (prev === index ? null : prev))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setActiveDot(index)
          }}
          onKeyUp={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setActiveDot(prev => (prev === index ? null : prev))
          }}
          onBlur={() => setActiveDot(prev => (prev === index ? null : prev))}
          className="border-0 p-0 transition-[background-color] duration-100 ease-out"
          style={{
            ...(activeDot === index
              ? ACTIVE_DOT_STYLE
              : tone === "glyph" ? GLYPH_DOT_STYLE : SIDE_DOT_STYLE),
            width: size,
            height: size,
          }}
        />
      ))}
    </div>
  );
}

const LOADER_DURATION_MS = 800;

interface ZemLoaderProps {
  /** Total width and height of the 3×3 grid, in pixels. */
  size?: number;
  className?: string;
  label?: string;
}

/**
 * Animated version of the Z mark, matching the boot loader painted in
 * index.html: a pulse travels across the seven glyph dots and the two side
 * dots stay faint.
 */
export function ZemLoader({ size = 24, className, label = "Loading" }: ZemLoaderProps) {
  const dotSize = size / 4;
  const gap = size / 8;
  return (
    <span
      role="status"
      aria-label={label}
      className={cn("inline-grid shrink-0 select-none", className)}
      style={{ gridTemplateColumns: `repeat(3, ${dotSize}px)`, gap }}
    >
      {Z_DOTS.map((tone, index) => {
        const row = Math.floor(index / 3);
        const col = index % 3;
        const delay = ((row + col) * 0.1 - 1) * (LOADER_DURATION_MS / 1000);
        return (
          <span
            key={index}
            aria-hidden="true"
            className={tone === "glyph" ? "zem-loader-glyph" : undefined}
            style={{
              display: "block",
              width: dotSize,
              height: dotSize,
              borderRadius: "9999px",
              background: "currentColor",
              opacity: tone === "side" ? 0.1 : undefined,
              animationDelay: tone === "glyph" ? `${delay}s` : undefined,
            }}
          />
        );
      })}
    </span>
  );
}
