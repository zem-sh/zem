'use client';

import { Fragment, type ReactNode, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/cn';
import Image from 'next/image';
import HeroImage from './hero-preview.jpeg';
import { buttonVariants } from '@/components/ui/button';
import Link from 'next/link';

export function Hero({ install }: { install?: ReactNode }) {
  return (
    <div className="relative isolate mx-auto w-full max-w-[1400px] overflow-hidden bg-origin-border px-4 md:rounded-2xl md:px-8">
      <div className="flex flex-col">
        <p className="mt-6 text-xs font-medium text-fd-muted-foreground">
          headless remote dev environment
        </p>
        <h1 className="mt-4 text-3xl leading-tighter font-medium xl:text-5xl">
          Your remote dev environment
          <br />
          Connect to it <span className="text-brand">everywhere</span>.
        </h1>
        <div className="mt-6 flex w-fit flex-row flex-wrap items-center gap-3">
          <Link href="/download" className={cn(buttonVariants(), 'max-sm:text-sm')}>
            Downloads
          </Link>
          <span className="text-sm font-medium text-fd-muted-foreground">or</span>
          {install}
        </div>
      </div>
      <div className="mt-6 overflow-hidden rounded-xl border-2">
        <Image
          src={HeroImage}
          alt="The Zem remote dev environment — terminal, explorer and version control panes tiled side by side"
          priority
          sizes="(max-width: 1400px) 100vw, 1400px"
          className="h-auto w-full"
        />
      </div>
    </div>
  );
}

const WritingTabs = [
  {
    name: 'Clients',
    value: 'clients',
  },
  {
    name: 'Server',
    value: 'server',
  },
  {
    name: 'Remote',
    value: 'remote',
  },
] as const;

export function Writing({
  title,
  description,
  eyebrow,
  tabs: tabContents,
}: {
  title: string;
  description: string;
  /** Optional eyebrow above the heading, styled like the other sections'. */
  eyebrow?: string;
  tabs: Record<(typeof WritingTabs)[number]['value'], ReactNode>;
}) {
  const [tab, setTab] = useState<(typeof WritingTabs)[number]['value']>('clients');

  return (
    <div className="mt-20">
      {eyebrow && (
        <p className="text-center text-xs font-medium uppercase tracking-wider text-fd-muted-foreground">
          {eyebrow}
        </p>
      )}
      <h2
        className={cn(
          'text-center text-4xl font-medium tracking-tight text-brand',
          eyebrow && 'mt-2',
        )}
      >
        {title}
      </h2>
      <p className="mx-auto mt-3 w-full max-w-[800px] text-center text-fd-muted-foreground">
        {description}
      </p>
      <div className="mt-8 flex items-center justify-center gap-4 text-fd-muted-foreground">
        {WritingTabs.map((item) => (
          <Fragment key={item.value}>
            <ArrowRight className="size-4 first:hidden" />
            <button
              type="button"
              aria-pressed={item.value === tab}
              className={cn(
                'text-lg font-medium transition-colors',
                item.value === tab && 'text-brand',
              )}
              onClick={() => setTab(item.value)}
            >
              {item.name}
            </button>
          </Fragment>
        ))}
      </div>
      <div className="mt-6">
        {Object.entries(tabContents).map(([key, value]) => (
          <div
            key={key}
            aria-hidden={key !== tab}
            className={cn('animate-fd-fade-in', key !== tab && 'hidden')}
          >
            {value}
          </div>
        ))}
      </div>
    </div>
  );
}
