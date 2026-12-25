import type { ReactNode } from "react";
import { Check } from "lucide-react";

/**
 * Pieces shared by the step-by-step pages (/try and /new): a numbered step
 * in a list, and a large radio choice card.
 */

/** One numbered step. `done` shows a sage check; `muted` greys a step that isn't reachable yet. */
export function Step({
  n,
  done,
  title,
  muted = false,
  last = false,
  children,
}: {
  n: number;
  done: boolean;
  title: string;
  muted?: boolean;
  last?: boolean;
  children: ReactNode;
}) {
  return (
    <li className={`flex gap-4 ${last ? "" : "border-b border-line pb-5 mb-5"}`}>
      <span
        aria-hidden="true"
        className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-[12px] font-medium tabular ${
          done ? "border-paid/40 bg-paid-tint text-paid-ink" : muted ? "border-line bg-surface text-muted" : "border-line-strong bg-card text-espresso"
        }`}
      >
        {done ? <Check className="size-3.5" strokeWidth={2.2} /> : n}
      </span>
      <div className={`min-w-0 flex-1 text-[13px] leading-relaxed ${muted ? "text-muted/80" : "text-muted"}`}>
        <h2 className={`text-[14px] font-medium ${muted ? "text-muted" : "text-espresso"}`}>
          {title}
          {done && <span className="sr-only"> (done)</span>}
        </h2>
        <div className="mt-1">{children}</div>
      </div>
    </li>
  );
}

export function Choice({
  name,
  checked,
  onChange,
  title,
  text,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  text: string;
}) {
  return (
    <label
      className={`flex cursor-pointer gap-3 rounded-card border p-4 transition-colors duration-200 has-[:disabled]:cursor-not-allowed has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-terracotta ${
        checked ? "border-cocoa/50 bg-surface" : "border-line bg-card hover:border-line-strong"
      }`}
    >
      <input type="radio" name={name} checked={checked} onChange={onChange} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={`mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] ${
          checked ? "border-cocoa" : "border-line-strong"
        }`}
      >
        {checked && <span className="size-2 rounded-full bg-cocoa" />}
      </span>
      <span>
        <span className="block text-[13px] font-medium text-espresso">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-relaxed text-muted">{text}</span>
      </span>
    </label>
  );
}
