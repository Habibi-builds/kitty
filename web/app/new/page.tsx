import type { Metadata } from "next";
import { NewCircleFlow } from "@/components/new/NewCircleFlow";

export const metadata: Metadata = {
  title: "Start your own circle · Kitty",
};

export default function NewCirclePage() {
  return (
    <main className="mx-auto w-full max-w-[1080px] px-4 pt-10 pb-16 sm:px-6 sm:pt-16">
      <NewCircleFlow />
    </main>
  );
}
