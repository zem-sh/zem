import type { CSSProperties } from "react";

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

interface ZemDotGlyphProps {
  className?: string;
}

/** Static dot-matrix "Z" in muted tone with black side dots and an inset shadow. */
export function ZemDotGlyph({ className }: ZemDotGlyphProps) {
  return (
    <div
      role="img"
      aria-label="Zem"
      className={`grid shrink-0 select-none ${className ?? ""}`}
      style={{ gridTemplateColumns: `repeat(3, ${DOT_SIZE}px)`, gap: DOT_GAP }}
    >
      {Z_DOTS.map((tone, index) => (
        <span
          key={index}
          aria-hidden="true"
          style={tone === "glyph" ? GLYPH_DOT_STYLE : SIDE_DOT_STYLE}
        />
      ))}
    </div>
  );
}
