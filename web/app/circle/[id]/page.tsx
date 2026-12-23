import { Suspense } from "react";
import type { Metadata } from "next";
import { CircleScreen } from "@/components/circle/CircleScreen";
import { CircleSkeleton } from "@/components/circle/CircleStates";

export async function generateMetadata({ params }: PageProps<"/circle/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Circle #${id} · Kitty` };
}

/**
 * The circle page. The shell is static; the circle itself is read in the
 * browser straight from Stellar testnet and refreshed every 10 seconds.
 */
export default function CirclePage({ params }: PageProps<"/circle/[id]">) {
  return (
    <main className="flex-1">
      <Suspense fallback={<CircleSkeleton />}>
        <CircleScreen params={params} />
      </Suspense>
    </main>
  );
}
