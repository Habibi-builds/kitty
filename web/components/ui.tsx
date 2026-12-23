import type { ComponentPropsWithoutRef, ReactNode } from "react";
import type { MemberTone } from "@/lib/circle-state";
import type { CircleStatus } from "@/lib/kitty";

/** Floating card: very rounded, hairline border, wide soft shadow. */
export function Card({ className = "", ...props }: ComponentPropsWithoutRef<"section">) {
  return (
    <section
      {...props}
      className={`rounded-card border border-line bg-card shadow-float ${className}`}
    />
  );
}

const toneClasses: Record<MemberTone | "neutral" | "accent", string> = {
  paid: "bg-paid-tint text-paid-ink border-paid/25",
  pending: "bg-pending-tint text-pending-ink border-pending/30",
  missed: "bg-missed-tint text-missed-ink border-missed/25",
  idle: "bg-surface text-muted border-line",
  neutral: "bg-surface text-espresso border-line",
  accent: "bg-terracotta-tint text-terracotta-ink border-terracotta/25",
};

const dotClasses: Record<MemberTone | "neutral" | "accent", string> = {
  paid: "bg-paid",
  pending: "bg-pending-mark",
  missed: "bg-missed",
  idle: "bg-line-strong",
  neutral: "bg-muted",
  accent: "bg-terracotta",
};

/** Small rounded-full pill with a hairline border. */
export function Chip({
  tone = "neutral",
  dot = false,
  icon,
  children,
  className = "",
  ...rest
}: {
  tone?: MemberTone | "neutral" | "accent";
  dot?: boolean;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
} & Omit<ComponentPropsWithoutRef<"span">, "children">) {
  return (
    <span
      {...rest}
      className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] leading-none font-medium whitespace-nowrap ${toneClasses[tone]} ${className}`}
    >
      {dot && <span aria-hidden="true" className={`size-1.5 rounded-full ${dotClasses[tone]}`} />}
      {icon}
      {children}
    </span>
  );
}

const statusMeta: Record<CircleStatus, { label: string; tone: MemberTone | "neutral" }> = {
  Forming: { label: "Forming", tone: "pending" },
  Active: { label: "Active", tone: "paid" },
  Completed: { label: "Completed", tone: "neutral" },
  WoundDown: { label: "Wound down", tone: "missed" },
};

export function StatusPill({ status }: { status: CircleStatus }) {
  const m = statusMeta[status];
  return (
    <Chip tone={m.tone} dot>
      {m.label}
    </Chip>
  );
}

/** Tiny sage badge above a main heading: a live status, not a label. */
export function LiveBadge({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-badge pr-2.5 pl-2 text-[11px] font-medium tracking-[0.01em] text-badge-ink">
      <span aria-hidden="true" className="live-dot size-1.5 rounded-full bg-paid" />
      {children}
    </span>
  );
}

/**
 * The two button looks (DESIGN.md "Buttons"): cocoa primary for the one thing
 * to press, paper secondary for everything else. Both 44px tall and fully round.
 */
export const button = {
  primary:
    "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-cocoa px-5 text-[14px] font-medium whitespace-nowrap text-white transition-colors duration-200 hover:bg-cocoa-hover disabled:cursor-not-allowed disabled:bg-line-strong disabled:text-muted",
  secondary:
    "inline-flex h-11 items-center justify-center gap-2 rounded-full border border-line bg-card px-4 text-[13px] font-medium whitespace-nowrap text-espresso shadow-[0_1px_2px_rgb(90_60_40/0.05)] transition-colors duration-200 hover:border-line-strong disabled:cursor-not-allowed disabled:text-muted",
} as const;

/** Label/value row used in the money card. */
export function Row({ label, value, hint }: { label: ReactNode; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-[13px] text-muted">
        {label}
        {hint && <span className="mt-0.5 block text-[12px] text-muted">{hint}</span>}
      </dt>
      <dd className="tabular text-[14px] font-medium text-espresso">{value}</dd>
    </div>
  );
}
