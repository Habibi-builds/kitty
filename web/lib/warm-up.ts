"use client";
/**
 * Getting the page ready to act, before anyone has to wait for it.
 *
 * Acting on a circle needs two big pieces of code that aren't part of the
 * first page load: the signing code (it carries the Stellar SDK) and the
 * wallet kit. Starting them up keeps the browser busy for a moment, and a
 * click that lands in that moment feels slow. So they load, whichever
 * comes first:
 *
 * - right away when a wallet is remembered and connected (an action is likely);
 * - when someone hovers, touches or focuses an action button (intent);
 * - otherwise in idle time, a few seconds after the page has fully loaded.
 *
 * `warmUp()` runs once per page visit; later calls do nothing.
 */
import { preconnect } from "react-dom";
import { config } from "./config";
import { preloadWallet } from "./wallet";

/** The code that builds, signs and sends a transaction. */
export const actionsModule = () => import("./actions");

/** How long after the page's load event the idle warm-up may start. */
const IDLE_AFTER_LOAD_MS = 3000;
/** Longest wait for an idle moment after that, before loading anyway. */
const IDLE_TIMEOUT_MS = 2000;

/** At most one RPC ping per this many ms (see pingRpc). */
const PING_EVERY_MS = 4000;
let lastPing = 0;

/**
 * Send Stellar RPC a tiny request (getHealth), so the first real one is quick.
 *
 * The first request from a page normally pays for a new secure connection plus
 * a CORS "preflight" check, about a second on mobile data. The ping does both
 * ahead of time. It has to be a real request: browsers close a connection
 * that was only preconnected and never used after about 10 seconds. And the
 * RPC server lets browsers remember a preflight for only about 5 seconds,
 * which is why intent (hover, touch, focus) pings again, at most every 4s.
 */
export function pingRpc(): void {
  const now = Date.now();
  if (now - lastPing < PING_EVERY_MS) return;
  lastPing = now;
  fetch(config.rpcUrl, {
    method: "POST",
    // The same header names the Stellar SDK sends, so the browser's cached
    // preflight covers the SDK's requests too.
    headers: { "Content-Type": "application/json", "X-Client-Name": "kitty", "X-Client-Version": "1" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
  }).catch(() => {
    /* only a head start: the real request will try again */
  });
}

/** Someone is about to act (hover, touch or focus on an action button). */
export function getReady(): void {
  warmUp();
  pingRpc();
}

let started = false;

export function warmUp(): void {
  if (started) return;
  started = true;
  // Open the connection to Stellar RPC now, so the first call doesn't pay for it.
  preconnect(config.rpcUrl, { crossOrigin: "anonymous" });
  pingRpc();
  actionsModule()
    .catch(() => {
      /* a failed download is retried when the action actually runs */
    })
    // Give the browser a turn between the two start-ups, so a click that
    // arrives meanwhile is answered first instead of waiting for both.
    .then(() => new Promise((r) => setTimeout(r, 0)))
    .then(preloadWallet);
}

let idleScheduled = false;

/** Warm up in idle time, a few seconds after the page has fully loaded. */
export function warmUpWhenIdle(): void {
  if (idleScheduled || started || typeof window === "undefined") return;
  idleScheduled = true;
  const whenIdle = () => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(warmUp, { timeout: IDLE_TIMEOUT_MS });
    } else {
      // Safari has no requestIdleCallback: a plain timer is the fallback.
      setTimeout(warmUp, 0);
    }
  };
  const afterLoad = () => setTimeout(whenIdle, IDLE_AFTER_LOAD_MS);
  if (document.readyState === "complete") afterLoad();
  else window.addEventListener("load", afterLoad, { once: true });
}
