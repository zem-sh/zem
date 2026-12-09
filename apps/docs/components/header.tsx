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
        "[&_nav_ul_li>a:not([aria-label])]:bg-nav-pill",
        "[&_nav_ul_li>a:not([aria-label]):not([data-active=true])]:text-fd-foreground/80",
        "[&_nav_ul_li>button]:rounded-full [&_nav_ul_li>button]:px-3.5",
        "[&_nav_ul_li>button]:bg-nav-pill",
        "[&_nav_ul_li>button]:text-fd-foreground/80",
        "[&_[data-search-full]]:border-0",
        "[&_[data-search-full]]:bg-nav-pill",
        "[&_[data-theme-toggle]]:border-0",
        "[&_[data-theme-toggle]]:bg-nav-pill",
        "dark:[&_[data-theme-toggle]_.bg-fd-accent]:!bg-[var(--color-fd-background)]",
        props.className,
      )}
    />
  );
};
