import { source } from '@/lib/source';
import { exportEpub } from 'fumadocs-epub';

export const revalidate = false;

export async function GET(): Promise<Response> {
  const buffer = await exportEpub({
    source,
    getMarkdown(page) {
      if (page.type === 'docs') return page.data.getText('raw');
    },
    title: 'Zem Documentation',
    author: 'Zem',
    description: 'Documentation for Zem - the remote workspace management system',
    cover: '/og.png',
  });
  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/epub+zip',
      'Content-Disposition': 'attachment; filename="zem-docs.epub"',
    },
  });
}
