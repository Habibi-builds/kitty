import Link from "next/link";
import { WifiOff } from "lucide-react";
import { KittyMark } from "@/components/KittyMark";
import { Card } from "@/components/ui";
import { config } from "@/lib/config";

/** Mirrors the real layout so nothing jumps when data arrives. */
export function CircleSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading circle" className="mx-auto w-full max-w-[1080px] px-4 pt-10 pb-16 sm:px-6 sm:pt-16">
      <div className="flex flex-col items-center">
        <div className="skeleton h-6 w-40 rounded-full" />
        <div className="skeleton mt-4 h-11 w-56 rounded-full sm:h-14 sm:w-72" />
        <div className="mt-4 flex gap-2">
          <div className="skeleton h-7 w-20 rounded-full" />
          <div className="skeleton h-7 w-28 rounded-full" />
        </div>
      </div>
      <div className="mt-10 grid items-start gap-5 lg:grid-cols-12">
        <Card className="p-5 sm:p-8 lg:col-span-7">
          <div className="skeleton h-4 w-24 rounded-full" />
          <svg viewBox="0 0 400 400" className="mx-auto mt-6 w-full max-w-[420px]" aria-hidden="true">
            <circle cx="200" cy="200" r="150" fill="none" stroke="var(--color-line-strong)" strokeWidth="1.25" />
            <circle cx="200" cy="200" r="104" fill="none" stroke="var(--color-line)" strokeWidth="1" />
          </svg>
          <div className="mt-4 flex justify-center gap-1.5">
            <div className="skeleton h-7 w-28 rounded-full" />
            <div className="skeleton h-7 w-32 rounded-full" />
          </div>
        </Card>
        <div className="flex flex-col gap-5 lg:col-span-5">
          {[5, 4].map((rows, c) => (
            <Card key={c} className="p-6">
              <div className="skeleton h-4 w-24 rounded-full" />
              <div className="mt-5 space-y-3.5">
                {Array.from({ length: rows }, (_, i) => (
                  <div key={i} className="skeleton h-3.5 rounded-full" style={{ width: `${92 - i * 9}%` }} />
                ))}
              </div>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CircleNotFound({ id }: { id: string }) {
  const looksLikeNumber = /^\d+$/.test(id);
  return (
    <Message
      icon={<KittyMark size={44} />}
      title={looksLikeNumber ? `There’s no Circle #${id}` : "That isn’t a circle link"}
      body={
        looksLikeNumber
          ? "It may not have been started yet, or the link has a typo. Ask the person who shared it to check the number."
          : "Circle links end in a number, like /circle/2. Check the link you were sent."
      }
      action={
        <Link
          href={`/circle/${config.demoCircleId}`}
          className="inline-flex h-11 items-center rounded-full bg-cocoa px-5 text-[14px] font-medium text-white transition-colors duration-200 hover:bg-cocoa-hover"
        >
          Open Circle #{config.demoCircleId}
        </Link>
      }
    />
  );
}

export function CircleOffline({ onRetry }: { onRetry: () => void }) {
  return (
    <Message
      icon={<WifiOff className="size-7 text-muted" strokeWidth={1.4} />}
      title="We can’t reach Stellar right now"
      body="The circle and its money are safe; this only affects what this page can show. We’ll keep trying every 10 seconds."
      action={
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-11 items-center rounded-full bg-cocoa px-5 text-[14px] font-medium text-white transition-colors duration-200 hover:bg-cocoa-hover"
        >
          Try again now
        </button>
      }
    />
  );
}

function Message({
  icon,
  title,
  body,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  action: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[1080px] justify-center px-4 pt-16 pb-16 sm:pt-24">
      <Card className="flex w-full max-w-[440px] flex-col items-center px-6 py-10 text-center sm:px-10">
        <div className="text-muted">{icon}</div>
        <h1 className="mt-5 text-[26px] leading-tight font-medium tracking-[var(--tracking-display)] text-espresso">
          {title}
        </h1>
        <p className="mt-3 max-w-[36ch] text-[14px] leading-relaxed text-muted">{body}</p>
        <div className="mt-7">{action}</div>
      </Card>
    </div>
  );
}
