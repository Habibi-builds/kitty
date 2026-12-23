import Link from "next/link";
import { KittyMark } from "@/components/KittyMark";
import { Card } from "@/components/ui";
import { config } from "@/lib/config";

export default function NotFound() {
  return (
    <main className="flex flex-1 justify-center px-4 pt-16 pb-16 sm:pt-24">
      <Card className="flex h-fit w-full max-w-[440px] flex-col items-center px-6 py-10 text-center sm:px-10">
        <span className="text-muted">
          <KittyMark size={44} />
        </span>
        <h1 className="mt-5 text-[26px] leading-tight font-medium tracking-[var(--tracking-display)] text-espresso">
          This page isn&rsquo;t here yet
        </h1>
        <p className="mt-3 max-w-[34ch] text-[14px] leading-relaxed text-muted">
          We&rsquo;re still building it. In the meantime, you can look at a real circle running on Stellar.
        </p>
        <Link
          href={`/circle/${config.demoCircleId}`}
          className="mt-7 inline-flex h-11 items-center rounded-full bg-cocoa px-5 text-[14px] font-medium text-white transition-colors duration-200 hover:bg-cocoa-hover"
        >
          Open Circle #{config.demoCircleId}
        </Link>
      </Card>
    </main>
  );
}
