'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Copies a SHA-256 digest to the clipboard, with a short "copied" confirmation. */
export function CopyHash({ value, className }: { value: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      aria-label="Copy SHA-256 checksum"
      title="Copy SHA-256 checksum"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard unavailable (insecure context) — the digest stays selectable.
        }
      }}
      className={cn(
        'text-fd-muted-foreground hover:text-fd-foreground shrink-0 transition-colors',
        className,
      )}
    >
      {copied ? <Check className="size-3.5 text-brand" /> : <Copy className="size-3.5" />}
    </button>
  );
}
