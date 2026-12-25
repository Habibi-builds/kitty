/**
 * POST /api/names/draft  { organizer, members: [G…], names: [string|null], replaces? }  →  { code }
 *
 * Step 1 of naming a new circle's members (see lib/server/member-names.ts):
 * called just before the organizer's wallet signs create_circle. Validates
 * everything; stores no secrets, only a fingerprint of the returned code.
 */
import { createDraft, NamesError } from "@/lib/server/member-names";

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Send the members and their names." }, { status: 400 });
  }
  try {
    const code = await createDraft({ organizer: body.organizer, members: body.members, names: body.names, replaces: body.replaces });
    return Response.json({ code }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof NamesError) return Response.json({ error: e.message }, { status: 400 });
    console.error("names draft failed:", e instanceof Error ? e.message : "unknown error");
    return Response.json({ error: "Couldn't save the names just now. Please try again." }, { status: 502 });
  }
}
