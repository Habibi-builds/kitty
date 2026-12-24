import { Suspense } from "react";
import { preconnect } from "react-dom";
import { connection } from "next/server";
import type { Metadata } from "next";
import { CircleFallback, CircleScreen } from "@/components/circle/CircleScreen";
import { CircleNotFound } from "@/components/circle/CircleStates";
import { CircleReadError, parseCircleId, type CircleView } from "@/lib/kitty";
import { readCircle } from "@/lib/kitty-read";
import { config } from "@/lib/config";

export async function generateMetadata({ params }: PageProps<"/circle/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Circle #${id} · Kitty` };
}

/**
 * The circle page.
 *
 * The page shell is static and arrives first. The circle itself is read on
 * the server and streamed into the same response, so it's on screen as soon
 * as the HTML is, before any JavaScript runs. The browser then keeps it fresh
 * (every 10 seconds, and straight after any action).
 */
export default function CirclePage({ params }: PageProps<"/circle/[id]">) {
  // The browser talks to Stellar RPC for every refresh and action: open the
  // connection early.
  preconnect(config.rpcUrl, { crossOrigin: "anonymous" });
  return (
    <main className="flex-1">
      <Suspense fallback={<CircleFallback />}>
        <CircleData params={params} />
      </Suspense>
    </main>
  );
}

/** If the server read takes longer than this, the browser takes over. */
const SERVER_READ_MS = 3000;

async function CircleData({ params }: { params: PageProps<"/circle/[id]">["params"] }) {
  const { id: rawId } = await params;
  await connection(); // read per request, never at build time
  const id = parseCircleId(rawId);
  if (id === null) return <CircleScreen rawId={rawId} />;
  const read = await serverRead(id);
  if (read === "not-found") return <CircleNotFound id={rawId} />;
  return <CircleScreen rawId={rawId} initial={read.initial} serverNow={read.nowSecs} />;
}

/** Read a circle on the server, with when it was read and the server's clock for the first render. */
async function serverRead(id: number): Promise<"not-found" | { initial: { circle: CircleView; at: number } | null; nowSecs: number }> {
  let initial: { circle: CircleView; at: number } | null = null;
  try {
    const circle = await Promise.race([
      readCircle(id),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("slow read")), SERVER_READ_MS)),
    ]);
    initial = { circle, at: Date.now() };
  } catch (e) {
    if (e instanceof CircleReadError && e.kind === "not-found") return "not-found";
    // Network trouble on the server: the browser reads it instead.
  }
  return { initial, nowSecs: Math.floor(Date.now() / 1000) };
}
