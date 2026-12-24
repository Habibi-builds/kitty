import type { Metadata } from "next";
import { TryFlow } from "@/components/try/TryFlow";

export const metadata: Metadata = {
  title: "Try a 3-minute circle · Kitty",
};

export default function TryPage() {
  return (
    <main className="mx-auto w-full max-w-[1080px] px-4 pt-10 pb-16 sm:px-6 sm:pt-16">
      <TryFlow />
    </main>
  );
}
