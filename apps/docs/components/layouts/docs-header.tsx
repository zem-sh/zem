"use client";

import type { ComponentProps, FC } from "react";
import { Header as DefaultHeader } from "fumadocs-ui/layouts/docs/slots/header";
import { cn } from "@/lib/cn";

export const DocsHeader: FC<ComponentProps<"header">> = (props) => {
  return (
    <DefaultHeader
      {...props}
      className={cn(
        "[&_a:not([aria-label])]:rounded-full [&_a:not([aria-label])]:px-3.5",
        "dark:[&_a:not([aria-label])]:bg-[var(--color-nav-pill)]",
        props.className,
      )}
    />
  );
};
