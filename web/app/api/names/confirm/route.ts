/**
 * POST /api/names/confirm  { circleId, txHash, code }  →  { saved: true }
 *
 * Step 2 of naming a new circle's members: after create_circle is confirmed.
 * Checks on the chain that the transaction created this circle in the last
 * 10 minutes, then saves the draft's names once. See lib/server/member-names.ts.
 */
import { confirmNames, NamesError } from "@/lib/server/member-names";

export const maxDuration = 30;

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Send the circle, the transaction and the code." }, { status: 400 });
  }
  try {
    await confirmNames({ circleId: body.circleId, txHash: body.txHash, code: body.code });
    return Response.json({ saved: true });
  } catch (e) {
    if (e instanceof NamesError) return Response.json({ error: e.message, retry: e.retry }, { status: 400 });
    console.error("names confirm failed:", e instanceof Error ? e.message : "unknown error");
    return Response.json({ error: "Couldn't save the names just now. Please try again.", retry: true }, { status: 502 });
  }
}
