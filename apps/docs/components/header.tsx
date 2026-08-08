"use client";

import type { ComponentProps, FC } from "react";
import { Header as DefaultHeader } from "fumadocs-ui/layouts/home/slots/header";
import { cn } from "@/lib/cn";

export const Header: FC<ComponentProps<"header">> = (props) => {
  return (
    <DefaultHeader
      {...props}
      className={cn(
        "[&>div]:border-b-0",
        "[&_nav_ul_li>a:not([aria-label])]:rounded-full [&_nav_ul_li>a:not([aria-label])]:px-3.5",
        "dark:[&_nav_ul_li>a:not([aria-label])]:bg-[var(--color-nav-pill)]",
        "[&_nav_ul_li>button]:rounded-full [&_nav_ul_li>button]:px-3.5",
        "dark:[&_nav_ul_li>button]:bg-[var(--color-nav-pill)]",
        "[&_[data-search-full]]:border-0",
        "[&_[data-theme-toggle]]:border-0",
        "dark:[&_[data-theme-toggle]]:bg-[var(--color-nav-pill)]",
        "dark:[&_[data-theme-toggle]_.bg-fd-accent]:!bg-[var(--color-fd-background)]",
        props.className,
      )}
    />
  );
};
