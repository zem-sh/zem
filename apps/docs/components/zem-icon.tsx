'use client';

import type { SVGProps } from 'react';

const BRAND = 'var(--color-logo-brand, var(--color-brand))';
const MUTED = 'var(--color-logo-muted, hsl(0, 0%, 22%))';

const GRID = 3;
const GAP = 0.5;
const CELL = 1;
const PADDING = 0.5;
const GRID_SIZE = GRID * CELL + (GRID - 1) * GAP;
const VIEWBOX = GRID_SIZE + PADDING * 2;
const OFFSET = PADDING;

// The middle dot of each side row is muted, matching the app icon.
function isMuted(row: number, col: number): boolean {
  return row === 1 && col !== 1;
}

export function ZemIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="24"
      height="24"
      viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      {Array.from({ length: GRID }, (_, row) =>
        Array.from({ length: GRID }, (_, col) => {
          const cx = OFFSET + col * (CELL + GAP) + CELL / 2;
          const cy = OFFSET + row * (CELL + GAP) + CELL / 2;
          const fill = isMuted(row, col) ? MUTED : BRAND;
          return (
            <circle key={`${row}-${col}`} cx={cx} cy={cy} r={CELL / 2} fill={fill} />
          );
        }),
      )}
    </svg>
  );
}
