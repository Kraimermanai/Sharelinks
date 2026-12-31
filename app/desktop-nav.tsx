"use client";

import Link from "next/link";
import { desktopNavLinks, isNavActive } from "@/lib/nav";

export function DesktopNav({
  pathname,
  isAdmin,
}: {
  pathname: string;
  isAdmin: boolean;
}) {
  return (
    <nav className="hidden flex-wrap items-center gap-1 text-sm md:flex" aria-label="Huvudnavigering">
      {desktopNavLinks(isAdmin).map((item) => {
        const active = isNavActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-md px-3 py-2 hover:bg-[var(--bg-muted)] ${
              active
                ? "font-semibold text-[var(--accent)] underline decoration-[var(--accent)] decoration-2 underline-offset-4"
                : ""
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
