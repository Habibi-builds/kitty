import Link from "next/link";
import { KittyMark } from "./KittyMark";
import { WalletButton } from "./WalletButton";
import { Suspense } from "react";
import { NavLinks, NavLinksView } from "./NavLinks";

/** Floating pill navigation, centred at the top of every page. */
export function Nav() {
  return (
    <header className="sticky top-3 z-40 px-3 sm:top-5">
      <nav
        aria-label="Main"
        className="mx-auto flex h-14 max-w-[720px] items-center justify-between gap-2 rounded-full border border-line bg-surface/90 py-1.5 pr-1.5 pl-2 shadow-nav backdrop-blur-md"
      >
        <Link
          href="/"
          className="flex h-11 items-center gap-2 rounded-full px-2 text-espresso"
        >
          <KittyMark />
          <span className="text-[15px] font-medium tracking-[-0.02em]">Kitty</span>
        </Link>

        <Suspense fallback={<NavLinksView path="" />}>
          <NavLinks />
        </Suspense>

        <WalletButton />
      </nav>
    </header>
  );
}
