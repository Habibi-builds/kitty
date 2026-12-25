/**
 * GET /api/circle/:id — the circle's current state, read live from Stellar.
 *
 * The circle page refreshes through this instead of talking to Stellar RPC
 * itself, so watching a circle never needs the Stellar SDK in the browser.
 * One chain read per call (the circle's storage entry), never cached.
 */
import { CircleReadError, parseCircleId } from "@/lib/kitty";
import { readNamedCircle } from "@/lib/server/member-names";
import { toJson } from "@/lib/circle-json";

const reply = (body: unknown, status = 200) =>
  new Response(toJson(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export async function GET(_req: Request, ctx: RouteContext<"/api/circle/[id]">) {
  const { id: rawId } = await ctx.params;
  const id = parseCircleId(rawId);
  if (id === null) return reply({ error: "not-found" }, 404);
  try {
    const circle = await readNamedCircle(id);
    return reply({ circle, at: Date.now() });
  } catch (e) {
    if (e instanceof CircleReadError && e.kind === "not-found") return reply({ error: "not-found" }, 404);
    return reply({ error: "network" }, 502);
  }
}
