import { HomeLayout } from 'fumadocs-ui/layouts/home';
import { baseOptions, linkItems } from '@/components/layouts/shared';
import {
  NavbarMenu,
  NavbarMenuContent,
  NavbarMenuLink,
  NavbarMenuTrigger,
} from 'fumadocs-ui/layouts/home/navbar';
import Link from 'fumadocs-core/link';
import Image from 'next/image';
import Preview from '@/public/banner.png';
import { Braces, Globe, LayoutGrid, Monitor, Server, Terminal } from 'lucide-react';
import { Header } from '@/components/header';

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <HomeLayout

      {...baseOptions()}
      slots={{
        header: Header
      }}
      links={[
        {
          text: 'Panes',
          url: '/panes',
          icon: <LayoutGrid />,
        },
        {
          type: 'menu',
          on: 'menu',
          text: 'Documentation',
          items: [
            {
              text: 'Zem Server',
              url: '/docs/server',
              icon: <Server />,
            },
            {
              text: 'Zem CLI',
              url: '/docs/cli',
              icon: <Terminal />,
            },
            {
              text: 'Zem Web',
              url: '/docs/web',
              icon: <Globe />,
            },
            {
              text: 'Zem Desktop',
              url: '/docs/desktop',
              icon: <Monitor />,
            },
            {
              text: 'API & Reference',
              url: '/docs/api',
              icon: <Braces />,
            },
          ],
        },
        {
          type: 'custom',
          on: 'nav',
          children: (
            <NavbarMenu>
              <NavbarMenuTrigger>
                <Link href="/docs">Documentation</Link>
              </NavbarMenuTrigger>
              <NavbarMenuContent>
                <NavbarMenuLink href="/docs" className="md:row-span-2">
                  <div className="-mx-3 -mt-3">
                    <Image
                      src={Preview}
                      alt="Preview"
                      className="rounded-t-lg object-cover"
                      style={{
                        maskImage: 'linear-gradient(to bottom,white 60%,transparent)',
                      }}
                    />
                  </div>
                  <p className="font-medium">Getting Started</p>
                  <p className="text-fd-muted-foreground text-sm">
                    Set up your server and connect your first workspace.
                  </p>
                </NavbarMenuLink>

                <NavbarMenuLink href="/docs/server/panes" className="lg:col-start-2">
                  <LayoutGrid className="bg-fd-primary text-fd-primary-foreground p-1 mb-2 rounded-md" />
                  <p className="font-medium">Panes &amp; Addons</p>
                  <p className="text-fd-muted-foreground text-sm">
                    Terminal, explorer, version control, notes and stats.
                  </p>
                </NavbarMenuLink>

                <NavbarMenuLink href="/docs/api/openapi" className="lg:col-start-2">
                  <Braces className="bg-fd-primary text-fd-primary-foreground p-1 mb-2 rounded-md" />
                  <p className="font-medium">API Reference</p>
                  <p className="text-fd-muted-foreground text-sm">
                    Interactive reference for the Zem REST + WebSocket API.
                  </p>
                </NavbarMenuLink>

                <NavbarMenuLink href="/docs/web" className="lg:col-start-3 lg:row-start-1">
                  <Globe className="bg-fd-primary text-fd-primary-foreground p-1 mb-2 rounded-md" />
                  <p className="font-medium">Zem Web &amp; Desktop</p>
                  <p className="text-fd-muted-foreground text-sm">
                    The browser and desktop clients, built on the same server.
                  </p>
                </NavbarMenuLink>

                <NavbarMenuLink
                  href="/docs/cli"
                  className="lg:col-start-3 lg:row-start-2"
                >
                  <Terminal className="bg-fd-primary text-fd-primary-foreground p-1 mb-2 rounded-md" />
                  <p className="font-medium">CLI</p>
                  <p className="text-fd-muted-foreground text-sm">
                    Every command with --json output for scripting.
                  </p>
                </NavbarMenuLink>
              </NavbarMenuContent>
            </NavbarMenu>
          ),
        },
        ...linkItems,
      ]}
      className="dark:bg-[hsl(0,0%,5%)] dark:[--color-fd-background:hsl(0,0%,5%)] [--color-fd-primary:var(--color-brand)]"
    >
      {children}
    </HomeLayout>
  );
}
