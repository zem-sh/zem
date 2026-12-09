import type { ReactNode } from 'react';
import { readFile } from 'node:fs/promises';
import type { ImageResponseOptions } from 'takumi-js/response';

export interface GenerateProps {
  title: ReactNode;
  description?: ReactNode;
}

const font = readFile('./lib/og/JetBrainsMono-Regular.ttf').then((data) => ({
  name: 'JetBrainsMono',
  data,
  weight: 400,
}));
const fontBold = readFile('./lib/og/JetBrainsMono-Bold.ttf').then((data) => ({
  name: 'JetBrainsMono',
  data,
  weight: 600,
}));

export async function getImageResponseOptions(): Promise<ImageResponseOptions> {
  return {
    width: 1200,
    height: 630,
    format: 'png',
    fonts: await Promise.all([font, fontBold]),
  };
}

function ZemLogo() {
  const dots = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const muted = row === 1 && col !== 1;
      dots.push(
        <circle
          key={`${row}-${col}`}
          cx={0.5 + col * 1.5 + 0.5}
          cy={0.5 + row * 1.5 + 0.5}
          r={0.5}
          fill={muted ? '#52525b' : '#f4f4f5'}
        />,
      );
    }
  }

  return (
    <svg width="52" height="52" viewBox="0 0 5 5" fill="none">
      {dots}
    </svg>
  );
}

export function generate({ title, description }: GenerateProps) {
  const siteName = 'Zem';
  const primaryTextColor = 'rgb(240,240,240)';

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        color: 'white',
        backgroundColor: '#09090b',
        backgroundImage:
          'radial-gradient(circle at 88% 14%, rgba(2, 114, 227, 0.24), transparent 52%)',
        fontFamily: 'JetBrainsMono',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          height: '100%',
          padding: '4rem',
        }}
      >
        <span
          style={{
            fontWeight: 600,
            fontSize: '68px',
            lineHeight: 1.12,
            letterSpacing: '-0.02em',
          }}
        >
          {title}
        </span>
        {description && (
          <p
            style={{
              fontSize: '34px',
              lineHeight: 1.4,
              marginTop: '24px',
              color: 'rgba(240,240,240,0.72)',
            }}
          >
            {description}
          </p>
        )}
        <div
          style={{
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 'auto',
            borderTop: '1px solid rgba(255,255,255,0.1)',
            paddingTop: '24px',
            color: primaryTextColor,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: '20px',
            }}
          >
            <ZemLogo />
            <span
              style={{
                fontSize: '40px',
                fontWeight: 600,
              }}
            >
              {siteName}
            </span>
          </div>
          <span
            style={{
              fontSize: '24px',
              color: '#60a5fa',
            }}
          >
            zem.sh/docs
          </span>
        </div>
      </div>
    </div>
  );
}
