'use client';

import { useTheme } from 'next-themes';
import { AsciiEffect } from '@/components/ui/ascii-effect';
import AsciiBg from './hero-portrait.jpg';

export function HeroBackground() {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  return (
    <div className="absolute -z-1 inset-0 overflow-hidden">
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
        colors={isDark ? ['#a5a5a533', '#dcdcdc33'] : ['#000000', '#55555583']}
        backgroundColor={isDark ? '#0a0a0a' : '#eee'}
      />
    </div>
  );
}
