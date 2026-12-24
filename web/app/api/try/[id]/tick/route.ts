/**
 * POST /api/try/[id]/tick  { "token"?: "1.xxxx" }  →  { "did": string | null, "more": boolean }
 *
 * Lets the helpers in a try circle do whatever is due: join, pay this round,
 * or pay the round out. At most one transaction per call, so each request is
 * short; the circle page calls this every few seconds while it is open, and
 * again straight away when `more` is true.
 *
 * Only acts on genuine try circles (our organizer, our helpers in seats 2 and
 * 3). Without a valid "skip" token, helpers always pay. Never signs for the visitor.
 */
import { CircleReadError } from "@/lib/kitty";
import { readCircle } from "@/lib/kitty-read";
import { isTryCircle } from "@/lib/try";
import { tick, tokenSaysSkip, tryKeys } from "@/lib/server/try-ops";

/** One Soroban transaction: simulate, sign, send, confirm. Usually 5–10 s. */
export const maxDuration = 30;

const json = (body: object, status = 200) => Response.json(body, { status });

export async function POST(request: Request, ctx: RouteContext<"/api/try/[id]/tick">) {
  const { id: raw } = await ctx.params;
  if (!/^\d{1,9}$/.test(raw)) return json({ error: "Unknown circle." }, 404);
  const id = Number(raw);

  let token: unknown;
  try {
    ({ token } = (await request.json()) as { token?: unknown });
  } catch {
    token = undefined;
  }

  const keys = tryKeys();
  if (!keys) return json({ error: "Helpers aren't available right now." }, 503);

  try {
    const circle = await readCircle(id);
    if (!isTryCircle(circle)) return json({ error: "This isn't a try circle." }, 404);
    return json(await tick(keys, circle, tokenSaysSkip(id, token)));
  } catch (e) {
    if (e instanceof CircleReadError && e.kind === "not-found") return json({ error: "Unknown circle." }, 404);
    console.error("try tick failed:", e instanceof Error ? e.message : "unknown error");
    return json({ did: null, more: false, error: "Helpers couldn't act just now." }, 502);
  }
}
