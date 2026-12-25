import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Scale, ShieldCheck, Users } from "lucide-react";
import { button, Card, LiveBadge } from "@/components/ui";
import { config } from "@/lib/config";

export const metadata: Metadata = {
  title: "Kitty: save together, nobody holds the pot",
};

const points = [
  {
    icon: Users,
    title: "No one holds the money.",
    text: "Shared rules on Stellar hold it and pay each turn, in order, to the member whose turn it is.",
  },
  {
    icon: ShieldCheck,
    title: "Missed payments are covered.",
    text: "First from that member's own deposit, then from a protection pool built from small turn fees.",
  },
  {
    icon: Scale,
    title: "If a circle fails, the loss is shared by rule.",
    text: "Whatever is left goes back to the members by the same rule for everyone. Nobody decides who loses.",
  },
];

/** Home: one headline, one card with the three ways in, and how it works in three lines. */
export default function Home() {
  return (
    <main className="mx-auto w-full max-w-[1080px] px-4 pt-14 pb-16 sm:px-6 sm:pt-24">
      <header className="flex flex-col items-center text-center">
        <LiveBadge>Live on Stellar testnet</LiveBadge>
        <h1 className="mt-5 text-[44px] leading-[1.02] font-light tracking-[var(--tracking-display)] text-balance text-espresso sm:text-[72px]">
          <span className="block">Save together.</span>
          <span className="block">Nobody holds the pot.</span>
        </h1>
        <p className="mt-5 max-w-[46ch] text-[15px] leading-relaxed text-pretty text-muted">
          Kitty is a rotating savings circle (an ajo, susu or tanda). Everyone pays in each round, one member takes
          the pot, and shared rules on Stellar keep the money instead of a person.
        </p>
      </header>

      <Card aria-label="Ways to start" className="mx-auto mt-12 max-w-[760px] p-6 sm:mt-14 sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-[40ch]">
            <h2 className="text-[18px] font-medium tracking-[-0.02em] text-espresso">Start with a practice circle</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              You and two helpers, 100 test KUSD a round. You only pay your own share. Nothing real is at stake.
            </p>
          </div>
          <Link href="/try" className={`${button.primary} self-start sm:self-auto`}>
            Try a 3-minute circle
            <ArrowRight className="size-4" strokeWidth={1.8} aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-6 grid gap-5 border-t border-line pt-6 sm:grid-cols-2 sm:gap-8">
          <div>
            <Link href={`/circle/${config.demoCircleId}`} className={button.secondary}>
              Watch a real circle
              <ArrowUpRight className="size-3.5 text-muted" strokeWidth={1.8} aria-hidden="true" />
            </Link>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">
              Circle #{config.demoCircleId} closed early when a member stopped paying. See where every coin went.
            </p>
          </div>
          <div>
            <Link href="/new" className={button.secondary}>
              Start your own circle
              <ArrowRight className="size-3.5 text-muted" strokeWidth={1.8} aria-hidden="true" />
            </Link>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">
              Pick your members, the amount and how often everyone pays.
            </p>
          </div>
        </div>
      </Card>

      <section id="how-it-works" aria-labelledby="how-title" className="mx-auto mt-16 max-w-[900px] scroll-mt-28 sm:mt-20">
        <h2 id="how-title" className="text-center text-[14px] font-medium tracking-[-0.01em] text-espresso">
          How Kitty works
        </h2>
        <ul className="mt-6 grid gap-7 sm:grid-cols-3 sm:gap-8">
          {points.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-3 sm:flex-col sm:gap-3">
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-full border border-line bg-card text-cocoa"
              >
                <Icon className="size-[18px]" strokeWidth={1.6} />
              </span>
              <div>
                <h3 className="text-[14px] font-medium text-espresso">{title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-muted">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
