import { redirect } from "next/navigation";
import { config } from "@/lib/config";

/** Until the home screen exists, open the demo circle. */
export default function Home() {
  redirect(`/circle/${config.demoCircleId}`);
}
