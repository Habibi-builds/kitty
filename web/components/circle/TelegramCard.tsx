import { useId } from "react";
import { ArrowUpRight, Send } from "lucide-react";
import { config } from "@/lib/config";
import { button, Card } from "@/components/ui";

const bot = `https://t.me/${config.bot.telegramUsername}`;

/**
 * Follow this circle in Telegram: one tap opens a private chat with the bot
 * already following it (?start=), or adds the bot to a group (?startgroup=).
 */
export function TelegramCard({ circleId }: { circleId: number }) {
  // Rendered twice (phone and desktop placements), so the heading id must be unique.
  const titleId = useId();
  return (
    <Card aria-labelledby={titleId} className="p-5 sm:p-6">
      <h2 id={titleId} className="text-[14px] font-medium tracking-[-0.01em] text-espresso">
        Updates in Telegram
      </h2>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        Get a message when a round opens, before each deadline and when the pot is paid out.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <a href={`${bot}?start=circle_${circleId}`} target="_blank" rel="noreferrer" className={button.secondary}>
          <Send className="size-4" strokeWidth={1.8} aria-hidden="true" />
          Get updates in Telegram
        </a>
        <a
          href={`${bot}?startgroup=circle_${circleId}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center gap-1 text-[13px] text-espresso underline decoration-line-strong underline-offset-2 hover:decoration-espresso"
        >
          Add to your group
          <ArrowUpRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
        </a>
      </div>
    </Card>
  );
}
