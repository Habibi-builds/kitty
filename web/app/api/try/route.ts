/**
 * POST /api/try  { "address": "G...", "skip": boolean }
 *   → { "id": 7, "token": "1.xxxx" }  or  { "error": "...", "id"?: 7 }
 *
 * Creates a "Try a 3-minute circle" for a connected wallet: the visitor is
 * turn 1, Helper A and Helper B (run by this server) are turns 2 and 3.
 * The helpers join in separate, short calls to /api/try/[id]/tick, so this
 * request stays well inside the hosting time limit.
 *
 * Limits, all read back from the chain:
 * - one try circle per wallet per 10 minutes, and never two unfinished at once;
 * - at most config.try.maxOpen unfinished try circles at a time;
 * - at most config.try.maxPerHour new ones per hour.
 * The server never signs for the visitor.
 */
import { StrKey } from "@stellar/stellar-sdk";
import { config } from "@/lib/config";
import { readAccount } from "@/lib/account";
import { abandon, createTryCircle, isOpen, makeToken, PER_CIRCLE_KUSD, recentTryCircles, topUpHelpers, tryKeys } from "@/lib/server/try-ops";

/** Usually one transaction (the create, ~5–10 s); worst case adds a clean-up and a top-up. */
export const maxDuration = 60;

const json = (body: object, status = 200) => Response.json(body, { status });
const serverAccounts = new Set<string>([config.try.organizer, config.try.helperA, config.try.helperB, config.token.issuer]);

export async function POST(request: Request) {
  // 1. Validate.
  let body: { address?: unknown; skip?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "The request was not understood." }, 400);
  }
  const { address, skip } = body;
  if (typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address)) {
    return json({ error: "That isn't a valid Stellar wallet address." }, 400);
  }
  if (typeof skip !== "boolean") return json({ error: "Please choose whether a helper should skip a payment." }, 400);
  if (serverAccounts.has(address)) return json({ error: "That wallet belongs to Kitty's helpers." }, 400);

  const keys = tryKeys();
  if (!keys) return json({ error: "Trying Kitty isn't available right now. Please try again later." }, 503);

  try {
    const account = await readAccount(address);
    if (!account.exists || account.kusd === null) {
      return json({ error: "Your wallet needs test money first. Use Get test money, then try again." }, 400);
    }

    // 2. Limits, from the last hour of try circles.
    const now = Math.floor(Date.now() / 1000);
    const recent = await recentTryCircles(60 * 60);

    const mine = recent.find(
      (r) => r.circle.members[0].address === address && (isOpen(r.circle) || now - r.createdAt < config.try.perAddressSecs),
    );
    if (mine) {
      const minutes = Math.max(1, Math.ceil((mine.createdAt + config.try.perAddressSecs - now) / 60));
      return json(
        {
          error: isOpen(mine.circle)
            ? "You already have a try circle running. Open it to carry on."
            : `You tried a circle a few minutes ago. You can start another in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
          id: isOpen(mine.circle) ? mine.circle.id : undefined,
        },
        429,
      );
    }

    // Free the helpers from one circle nobody joined in time (deposits come back).
    const stale = recent.find(
      (r) =>
        r.circle.status === "Forming" &&
        !r.circle.members[0].joined &&
        now - r.createdAt > config.try.staleFormingSecs &&
        (r.circle.members[1].joined || r.circle.members[2].joined),
    );
    if (stale) await abandon(keys, stale.circle);

    const open = recent.filter(
      (r) => isOpen(r.circle) && !(r.circle.status === "Forming" && now - r.createdAt > config.try.staleFormingSecs),
    );
    if (open.length >= config.try.maxOpen) {
      return json({ error: "Lots of people are trying Kitty right now. Please try again in a few minutes." }, 429);
    }
    if (recent.length >= config.try.maxPerHour) {
      return json({ error: "Kitty's helpers need a short break. Please try again later this hour." }, 429);
    }

    // 3. Make sure the helpers can cover this circle (routine top-ups happen
    //    in ticks, so this rarely sends anything), then create it.
    await topUpHelpers(PER_CIRCLE_KUSD);
    const id = await createTryCircle(keys, address);
    return json({ id, token: makeToken(id, skip) });
  } catch (e) {
    console.error("try create failed:", e instanceof Error ? e.message : "unknown error");
    return json({ error: "Couldn't set up your circle just now. Please try again in a minute." }, 502);
  }
}
