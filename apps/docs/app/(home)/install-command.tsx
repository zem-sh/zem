import type { CSSProperties } from 'react';
import { ServerCodeBlock } from 'fumadocs-ui/components/codeblock.rsc';

/**
 * The one-line install command for the hero.
 *
 * Highlighted on the server so the landing page doesn't ship shiki to the
 * browser; `CodeBlock` supplies the copy button.
 */
export function InstallCommand() {
  return (
    <ServerCodeBlock
      code="curl -fsSL https://zem.sh/install.sh | sh"
      lang="bash"
      codeblock={{
        // `top-3` on the default Actions wrapper sits the copy button too high
        // in a one-line block; centre it against the pill instead. The wrapper
        // is the figure's first child (there is no title).
        className:
          'my-0 max-w-full border-0 shadow-none bg-fd-card text-fd-card-foreground ' +
          '[&>div:first-child]:top-1/2 [&>div:first-child]:-translate-y-1/2',
        viewportProps: {
          className: 'py-2.5 text-[0.75rem] md:text-[0.8125rem]',
          // Shiki pads lines from `--padding-right`, which defaults to 8 spacing
          // steps — exactly the copy button's width plus its offset, so the text
          // ends flush against it. Give the line more room than the button uses.
          style: { '--padding-right': 'calc(var(--spacing) * 13)' } as CSSProperties,
        },
      }}
    />
  );
}