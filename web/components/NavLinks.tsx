"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { config } from "@/lib/config";

const links = [
  { href: "/try", label: "Try it", match: (p: string) => p === "/try" },
  { href: `/circle/${config.demoCircleId}`, label: "Demo circle", match: (p: string) => p === `/circle/${config.demoCircleId}` },
  { href: "/#how-it-works", label: "How it works", match: () => false },
];

/** The nav's middle links; the current page's link is marked (on phones, only that one shows). */
export function NavLinks() {
  return <NavLinksView path={usePathname()} />;
}

/** The same links before the current path is known (shown inside a Suspense fallback). */
export function NavLinksView({ path }: { path: string }) {
  return (
    <ul className="flex items-center gap-0.5 text-[13px]">
      {links.map((l) => {
        const active = l.match(path);
        return (
          <li key={l.label} className={active ? "" : "hidden sm:block"}>
            <Link
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={`flex h-11 items-center rounded-full px-3 transition-colors duration-200 ${
                active ? "font-medium text-terracotta-ink" : "text-muted hover:text-espresso"
              }`}
            >
              {l.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
