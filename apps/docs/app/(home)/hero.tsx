'use client';

import { useTheme } from 'next-themes';
import { AsciiEffect } from '@/components/ui/ascii-effect';
import AsciiBg from './ascii-bg.avif';

export function HeroBackground() {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  return (
    <div className="absolute inset-0 overflow-hidden">
      <AsciiEffect
        variant="flow"
        imageSrc={AsciiBg.src}
        fontSize={5}
        scale={1.15}
        brightnessBoost={3.5}
        contrast={1.5}
        threshold={0.03}
        flowSpeed={0.22}
        flowStrength={12}
        mouseRadius={150}
        mouseStrength={22}
        colors={isDark ? ['#a5a5a533', '#dcdcdc33'] : ['#00000033', '#55555533']}
        backgroundColor={isDark ? '#0a0a0a' : '#ffffff'}
      />
    </div>
  );
}
