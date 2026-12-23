import Link from "next/link";
import { KittyMark } from "./KittyMark";
import { config } from "@/lib/config";

const links = [
  { href: `/circle/${config.demoCircleId}`, label: "Circles", active: true },
  { href: "/how-it-works", label: "How it works", active: false },
  { href: "/safety", label: "Safety", active: false },
];

/** Floating pill navigation, centred at the top of every page. */
export function Nav() {
  return (
    <header className="sticky top-3 z-40 px-3 sm:top-5">
      <nav
        aria-label="Main"
        className="mx-auto flex h-14 max-w-[720px] items-center justify-between gap-2 rounded-full border border-line bg-surface/90 py-1.5 pr-1.5 pl-2 shadow-nav backdrop-blur-md"
      >
        <Link
          href={`/circle/${config.demoCircleId}`}
          className="flex h-11 items-center gap-2 rounded-full px-2 text-espresso"
        >
          <KittyMark />
          <span className="text-[15px] font-medium tracking-[-0.02em]">Kitty</span>
        </Link>

        <ul className="flex items-center gap-0.5 text-[13px]">
          {links.map((l) => (
            <li key={l.label} className={l.active ? "" : "hidden sm:block"}>
              <Link
                href={l.href}
                aria-current={l.active ? "page" : undefined}
                className={`flex h-11 items-center rounded-full px-3 transition-colors duration-200 ${
                  l.active
                    ? "font-medium text-terracotta-ink"
                    : "text-muted hover:text-espresso"
                }`}
              >
                {l.label}
              </Link>
            </li>
          ))}
        </ul>

        <button
          type="button"
          aria-disabled="true"
          title="Wallet connection is coming soon"
          className="h-11 shrink-0 cursor-not-allowed rounded-full border border-line bg-card px-4 text-[13px] font-medium text-espresso shadow-[0_1px_2px_rgb(90_60_40/0.05)] transition-colors hover:border-line-strong"
        >
          Connect wallet
        </button>
      </nav>
    </header>
  );
}
