import Image, { type StaticImageData } from 'next/image';
import Link from 'fumadocs-core/link';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/cn';
import { buttonVariants } from '@/components/ui/button';
import { createMetadata } from '@/lib/metadata';
import WorkspaceImg from '../main.png';
import NotesImg from '../notebook.png';
import OpenAPIImg from '../openapi.png';
import CliImg from '../cli.png';
import HeroImage from '../hero-preview.jpeg';

export const metadata = createMetadata({
  title: 'Gallery',
  description: 'Screens from the Zem workspace — panes, notes, the OpenAPI reference and the headless CLI.',
  openGraph: {
    url: 'https://zem.sh/gallery',
  },
});

interface GalleryCardProps {
  image: StaticImageData | string;
  title: string;
  description: string;
  href: string;
  className?: string;
}

function GalleryCard({ image, title, description, href, className }: GalleryCardProps) {
  return (
    <Link
      href={href}
      className={cn(
        'group relative flex flex-col overflow-hidden border bg-fd-card transition-colors hover:bg-fd-accent/50',
        className,
      )}
    >
      <div className="relative aspect-[16/10] overflow-hidden border-b">
        <Image
          src={image}
          alt={title}
          fill
          sizes="100vw, (min-width: 750px) 500px"
          className="object-cover transition-transform duration-500 group-hover:scale-105"
        />
      </div>
      <div className="flex items-center justify-between gap-2 p-4">
        <div>
          <p className="font-medium">{title}</p>
          <p className="text-sm text-fd-muted-foreground">{description}</p>
        </div>
        <ArrowRight className="size-4 shrink-0 text-fd-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}

export default function Gallery() {
  return (
    <main className="px-4 py-12 z-2 w-full max-w-350 mx-auto">
      <div className="relative overflow-hidden border p-6 md:p-10">
        <p className="inline-flex items-center text-xs font-medium rounded-full px-3 py-1 bg-fd-card border text-fd-muted-foreground">
          Gallery
        </p>
        <h1 className="mt-4 text-3xl leading-tight font-medium tracking-tight xl:text-4xl">
          The workspace, <span className="text-brand">everywhere</span>.
        </h1>
        <p className="mt-4 max-w-[600px] text-fd-muted-foreground">
          A remote workspace management system — terminal, explorer, version control, notes and
          stats in one tiled interface, served headlessly from a single Rust server that any client
          can connect to.
        </p>
        <div className="mt-6 flex flex-row gap-3 flex-wrap">
          <Link href="/docs" className={cn(buttonVariants(), 'max-sm:text-sm')}>
            Read the docs
          </Link>
          <Link
            href="/panes"
            className={cn(buttonVariants({ variant: 'secondary' }), 'max-sm:text-sm')}
          >
            Browse the panes
          </Link>
        </div>
      </div>

      <div className="mt-6">
        <div className="relative overflow-hidden border">
          <Image
            src={HeroImage}
            alt="The Zem workspace"
            priority
            className="w-full object-cover"
          />
          <span className="absolute text-xs left-4 bottom-4 text-fd-muted-foreground font-mono">
            workspace · panes · live sync
          </span>
        </div>
      </div>

      <h2 className="text-xl font-medium mt-12 px-1">Inside the workspace</h2>
      <div className="mt-4 grid gap-4 grid-cols-1 sm:grid-cols-2">
        <GalleryCard
          image={WorkspaceImg}
          title="Tiling layout"
          description="Columns and rows — terminal, explorer and version control side by side."
          href="/docs/server/panes"
        />
        <GalleryCard
          image={NotesImg}
          title="Notes"
          description="Markdown notes stored in the database, with Vim editing."
          href="/docs/server/panes"
        />
        <GalleryCard
          image={OpenAPIImg}
          title="OpenAPI reference"
          description="Every endpoint documented — generated from the server itself."
          href="/docs/api/openapi"
        />
        <GalleryCard
          image={CliImg}
          title="Headless CLI"
          description="The same feature set from your terminal, with --json output."
          href="/docs/cli"
        />
      </div>

      <h2 className="text-xl font-medium mt-12 px-1">One server. Any client.</h2>
      <div className="mt-4 flex flex-col gap-6 border p-6 md:flex-row md:items-center">
        <div className="md:w-1/2">
          <h3 className="text-lg font-medium">Every feature is an API call away.</h3>
          <p className="mt-2 text-sm text-fd-muted-foreground">
            The desktop app, the web client and the CLI all talk to the same headless server. Addons
            declare panes, collections, actions and events — and third-party clients plug in the
            exact same way.
          </p>
          <div className="mt-4">
            <Link
              href="/docs/api/openapi"
              className={cn(buttonVariants({ variant: 'link', className: 'text-brand px-0' }))}
            >
              Explore the API <ArrowRight className="ms-1 size-4" />
            </Link>
          </div>
        </div>
        <div className="relative overflow-hidden border md:w-1/2">
          <Image src={CliImg} alt="The zem CLI" className="w-full object-cover" />
        </div>
      </div>
    </main>
  );
}
