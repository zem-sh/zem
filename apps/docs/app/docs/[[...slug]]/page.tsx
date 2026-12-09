import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { type ComponentProps, type FC, type ReactNode } from 'react';
import * as Twoslash from 'fumadocs-twoslash/ui';
import { Callout } from 'fumadocs-ui/components/callout';
import { TypeTable } from 'fumadocs-ui/components/type-table';
import * as Preview from '@/components/preview';
import { createMetadata, DEFAULT_DESCRIPTION, getPageImageUrl } from '@/lib/metadata';
import { docsPageSchemas, JsonLd } from '@/lib/structured-data';
import { source, type Page } from '@/lib/source';
import { Wrapper } from '@/components/preview/wrapper';
import { Mermaid } from '@/components/mdx/mermaid';
import { Feedback, FeedbackText } from '@/components/feedback/client';
import { onBlockFeedbackAction, onPageFeedbackAction, owner, repo } from '@/lib/github';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import Link from 'fumadocs-core/link';
import { findSiblings } from 'fumadocs-core/page-tree';
import { Card, Cards } from 'fumadocs-ui/components/card';
import { getMDXComponents } from '@/components/mdx';
import { Banner } from 'fumadocs-ui/components/banner';
import { Installation } from '@/components/preview/installation';
import { Customization } from '@/components/preview/customization';
import {
  DocsBody,
  DocsPage,
  PageLastUpdate,
  MarkdownCopyButton,
  ViewOptionsPopover,
  DocsPageProps,
} from 'fumadocs-ui/layouts/docs/page';
import { PathUtils } from 'fumadocs-core/source';
import { OpenAPIPageLazy } from './lazy';

function PreviewRenderer({ preview }: { preview: string }): ReactNode {
  if (preview && preview in Preview) {
    const Comp = Preview[preview as keyof typeof Preview];
    return <Comp />;
  }

  return null;
}

function PageSchemas({
  page,
  dateModified,
}: {
  page: Page;
  dateModified?: Date;
}) {
  return docsPageSchemas(
    source.getPageTree(),
    {
      url: page.url,
      title: page.data.title,
      description: page.data.description ?? DEFAULT_DESCRIPTION,
    },
    dateModified,
  ).map((data, index) => <JsonLd key={index} data={data} />);
}

export const revalidate = false;

export default async function Page(props: PageProps<'/docs/[[...slug]]'>) {
  const params = await props.params;
  const page = source.getPage(params.slug);

  if (!page) notFound();

  const pageProps = {
    // tableOfContent: {
    //   footer: <SponsorsMarquee />,
    // },
  } satisfies Partial<DocsPageProps>;

  if (page.type === 'openapi') {
    return (
      <DocsPage full {...pageProps}>
        <PageSchemas page={page} />

        <h1 className="text-[1.75em] font-semibold">{page.data.title}</h1>

        <DocsBody>
          <OpenAPIPageLazy {...page.data.getOpenAPIPageProps()} />
        </DocsBody>
      </DocsPage>
    );
  }

  const { body: Mdx, toc, lastModified } = await page.data.load();

  return (
    <DocsPage toc={toc} {...pageProps}>
      <PageSchemas page={page} dateModified={lastModified ? new Date(lastModified) : undefined} />

      <h1 className="text-[1.75em] font-semibold">{page.data.title}</h1>
      <p className="text-lg text-fd-muted-foreground mb-2">{page.data.description}</p>
      <div className="flex flex-row flex-wrap gap-2 items-center border-b pb-6 mb-4">
        <MarkdownCopyButton markdownUrl={`${page.url}.mdx`} />
        <ViewOptionsPopover
          markdownUrl={`${page.url}.mdx`}
          githubUrl={`https://github.com/${owner}/${repo}/blob/dev/apps/docs/content/docs/${page.path}`}
        />
      </div>
      <div className="prose flex-1 text-fd-foreground/90">
        {page.data.preview && <PreviewRenderer preview={page.data.preview} />}
        <FeedbackText onSendAction={onBlockFeedbackAction}>
          <Mdx
            components={getMDXComponents({
              ...Twoslash,
              a({ href, ...props }) {
                const found = source.getPageByHref(href ?? '', {
                  dir: PathUtils.dirname(page.path),
                });

                if (!found) return <Link href={href} {...props} />;

                return (
                  <HoverCard>
                    <HoverCardTrigger
                      href={found.hash ? `${found.page.url}#${found.hash}` : found.page.url}
                      {...props}
                    >
                      {props.children}
                    </HoverCardTrigger>
                    <HoverCardContent className="text-sm">
                      <p className="font-medium">{found.page.data.title}</p>
                      <p className="text-fd-muted-foreground">{found.page.data.description}</p>
                    </HoverCardContent>
                  </HoverCard>
                );
              },
              Banner,
              Mermaid,
              TypeTable,
              Wrapper,
              blockquote: Callout as unknown as FC<ComponentProps<'blockquote'>>,
              DocsCategory: ({ url }) => {
                return <DocsCategory url={url ?? page.url} />;
              },
              Installation,
              Customization,
            })}
          />
        </FeedbackText>
        {page.data.index ? <DocsCategory url={page.url} /> : null}
      </div>
      <Feedback onSendAction={onPageFeedbackAction} />
      {lastModified && <PageLastUpdate date={lastModified} />}
    </DocsPage>
  );
}

function DocsCategory({ url }: { url: string }) {
  return (
    <Cards>
      {findSiblings(source.getPageTree(), url).map((item) => {
        if (item.type === 'separator') return;
        if (item.type === 'folder') {
          if (!item.index) return;
          item = item.index;
        }

        return (
          <Card key={item.url} title={item.name} href={item.url}>
            {item.description}
          </Card>
        );
      })}
    </Cards>
  );
}

export async function generateMetadata(props: PageProps<'/docs/[[...slug]]'>): Promise<Metadata> {
  const { slug = [] } = await props.params;
  const page = source.getPage(slug);
  // Mirrors the `notFound()` in the page below. Next discards a route's
  // metadata once `notFound()` is thrown, so this branch cannot supply
  // metadata of its own — the 404 status is what triggers the injected noindex.
  if (!page) notFound();

  const description = page.data.description ?? DEFAULT_DESCRIPTION;

  const image = {
    url: getPageImageUrl(page).url,
    width: 1200,
    height: 630,
    alt: page.data.title,
  };

  return createMetadata({
    title: page.data.title,
    description,
    alternates: {
      canonical: page.url,
    },
    openGraph: {
      url: page.url,
      images: [image],
    },
    twitter: {
      images: [image],
    },
  });
}

export function generateStaticParams() {
  return source.generateParams();
}
