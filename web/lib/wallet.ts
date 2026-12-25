"use client";
/**
 * The connected wallet, shared by the nav pill and the circle page.
 *
 * - Wallets come from Stellar Wallets Kit 2.8 (Varial, formerly Freighter,
 *   plus xBull, Albedo, Lobstr, Rabet, Hana and the other built-in modules).
 * - The kit (and the Stellar SDK it carries) is never part of the first page
 *   load. On a circle page it loads ahead of the first action (see
 *   warm-up.ts), otherwise when someone clicks Connect wallet or signs.
 * - The choice (wallet + address, both public) is remembered in localStorage.
 *   Every storage call is wrapped, so private modes that block storage still work.
 * - State lives in a tiny store read through useSyncExternalStore, so the
 *   server render and first client render agree (no hydration mismatch).
 */
import { useSyncExternalStore } from "react";
import type { StellarWalletsKit as KitClass } from "@creit.tech/stellar-wallets-kit";
import { config } from "./config";
import { readAccount, type AccountInfo } from "./account";
import { explainError, PlainError } from "./errors";
import { shortAddress } from "./format";
import { afterPaint } from "./after-paint";

type Kit = typeof KitClass;

export interface WalletSnapshot {
  status: "disconnected" | "connecting" | "connected";
  address: string | null;
  /** The wallet's name as the kit reports it, e.g. "Varial". */
  walletName: string | null;
  /** Balances; null until the first read after connecting. */
  account: AccountInfo | null;
  /** A plain sentence when connecting or reading the account failed. */
  error: string | null;
}

const STORAGE_KEY = "kitty.wallet.v1";
const SERVER: WalletSnapshot = { status: "disconnected", address: null, walletName: null, account: null, error: null };

let state: WalletSnapshot = SERVER;
let hydrated = false;
const listeners = new Set<() => void>();

function set(patch: Partial<WalletSnapshot>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

/* ---------- storage, never allowed to throw ---------- */

interface Saved {
  walletId: string;
  walletName: string | null;
  address: string;
}

function loadSaved(): Saved | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Saved>;
    if (typeof v.walletId === "string" && typeof v.address === "string" && /^G[A-Z2-7]{55}$/.test(v.address)) {
      return { walletId: v.walletId, address: v.address, walletName: v.walletName ?? null };
    }
  } catch {
    /* storage blocked or corrupt: behave as if nothing was saved */
  }
  return null;
}

function save(v: Saved | null) {
  try {
    if (v) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage blocked: the connection simply won't survive a reload */
  }
}

/* ---------- the kit, loaded once on demand ---------- */

let kitPromise: Promise<Kit> | null = null;
/** A remembered wallet the kit hasn't been pointed at yet (set on first use). */
let pendingWalletId: string | null = null;

/** Start loading the kit in the background, e.g. when a click on it is likely. */
export function preloadWallet(): void {
  loadKit().catch(() => {});
}

function loadKit(): Promise<Kit> {
  kitPromise ??= (async () => {
    // Some wallet modules expect Node's Buffer to exist globally.
    const { Buffer } = await import("buffer");
    const g = globalThis as unknown as { Buffer?: typeof Buffer };
    g.Buffer ??= Buffer;

    // The kit's default wallet list, minus MetaMask: its module tries to
    // restore a MetaMask session the moment it is created and throws uncaught
    // errors in browsers with other wallet extensions. Few Stellar users need it.
    const [kit, albedo, varial, xbull, lobstr, rabet, hana, klever, onekey, bitget, fordefi, cactus, dcent, scopuly, ghostsig] =
      await Promise.all([
        import("@creit.tech/stellar-wallets-kit"),
        import("@creit.tech/stellar-wallets-kit/modules/albedo"),
        import("@creit.tech/stellar-wallets-kit/modules/varial"),
        import("@creit.tech/stellar-wallets-kit/modules/xbull"),
        import("@creit.tech/stellar-wallets-kit/modules/lobstr"),
        import("@creit.tech/stellar-wallets-kit/modules/rabet"),
        import("@creit.tech/stellar-wallets-kit/modules/hana"),
        import("@creit.tech/stellar-wallets-kit/modules/klever"),
        import("@creit.tech/stellar-wallets-kit/modules/onekey"),
        import("@creit.tech/stellar-wallets-kit/modules/bitget"),
        import("@creit.tech/stellar-wallets-kit/modules/fordefi"),
        import("@creit.tech/stellar-wallets-kit/modules/cactuslink"),
        import("@creit.tech/stellar-wallets-kit/modules/dcent"),
        import("@creit.tech/stellar-wallets-kit/modules/scopuly"),
        import("@creit.tech/stellar-wallets-kit/modules/ghostsig"),
      ]);
    const { StellarWalletsKit, Networks } = kit;
    StellarWalletsKit.init({
      modules: [
        new varial.VarialModule(),
        new xbull.xBullModule(),
        new albedo.AlbedoModule(),
        new lobstr.LobstrModule(),
        new rabet.RabetModule(),
        new hana.HanaModule(),
        new fordefi.FordefiModule(),
        new klever.KleverModule(),
        new onekey.OneKeyModule(),
        new bitget.BitgetModule(),
        new cactus.CactusLinkModule(),
        new dcent.DcentModule(),
        new scopuly.ScopulyModule(),
        new ghostsig.GhostsigModule(),
      ],
      network: Networks.TESTNET,
      // Show every wallet, with an install link for those not in this browser.
      authModal: { showInstallLabel: true, hideUnsupportedWallets: false },
      // The picker wears Kitty's tokens (DESIGN.md).
      theme: {
        background: "#fffdfb",
        "background-secondary": "#fdfaf6",
        "foreground-strong": "#2b211c",
        foreground: "#2b211c",
        "foreground-secondary": "#7a6a60",
        primary: "#8a5a44",
        "primary-foreground": "#ffffff",
        transparent: "rgba(0, 0, 0, 0)",
        lighter: "#fffdfb",
        light: "#f7f2ec",
        "light-gray": "#e4d7ca",
        gray: "#7a6a60",
        danger: "#a44f39",
        border: "#efe6dd",
        shadow: "0 14px 40px rgb(90 60 40 / 0.1), 0 2px 6px rgb(90 60 40 / 0.05)",
        "border-radius": "22px",
        "font-family": "var(--font-sans)",
      },
    });
    return StellarWalletsKit;
  })();
  // A failed load (e.g. blocked storage) may succeed on a later try.
  kitPromise.catch(() => {
    kitPromise = null;
  });
  return kitPromise;
}

/* ---------- account balances ---------- */

let accountSeq = 0;

export async function refreshAccount(): Promise<void> {
  const address = state.address;
  if (!address) return;
  const seq = ++accountSeq;
  try {
    const account = await readAccount(address);
    if (seq === accountSeq && state.address === address) set({ account, error: null });
  } catch {
    // Keep the last balance; the pill simply stays as it was.
  }
}

/* ---------- connect / disconnect ---------- */

/** Restore a remembered wallet once, in the browser. No wallet prompt is shown. */
function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  const saved = loadSaved();
  if (!saved) return;
  state = { ...state, status: "connected", address: saved.address, walletName: saved.walletName };
  // The kit is pointed at the same wallet when it's first needed (signing),
  // not loaded now: that keeps it out of the first page load.
  pendingWalletId = saved.walletId;
  void refreshAccount();
}

export async function connect(): Promise<void> {
  if (state.status === "connecting") return;
  set({ status: "connecting", error: null });
  try {
    // Show "Connecting…" before the kit draws its wallet picker, which takes a moment.
    await afterPaint();
    const kit = await loadKit();
    const { address } = await kit.authModal();
    pendingWalletId = null;
    const mod = kit.selectedModule;
    save({ walletId: mod.productId, walletName: mod.productName, address });
    set({ status: "connected", address, walletName: mod.productName, account: null, error: null });
    void refreshAccount();
  } catch (e) {
    // Closing the picker isn't an error worth a message.
    const closed = /closed the modal/i.test(String((e as { message?: string })?.message ?? ""));
    const back: Partial<WalletSnapshot> = state.address
      ? { status: "connected" }
      : { status: "disconnected", address: null, walletName: null, account: null };
    set({ ...back, error: closed ? null : explainError(e) });
  }
}

export async function disconnect(): Promise<void> {
  save(null);
  accountSeq++;
  pendingWalletId = null;
  set({ status: "disconnected", address: null, walletName: null, account: null, error: null });
  // Only tell the kit if it was ever loaded; never load it just to disconnect.
  if (!kitPromise) return;
  try {
    const kit = await kitPromise;
    await kit.disconnect();
  } catch {
    /* already gone */
  }
}

/** Ask the connected wallet to sign a transaction (base64 XDR) for testnet. */
export async function signWithWallet(xdr: string): Promise<string> {
  const address = state.address;
  if (!address) throw new Error("No wallet connected");
  const kit = await loadKit();
  if (pendingWalletId) {
    // A wallet remembered from an earlier visit: point the kit at it now.
    kit.setWallet(pendingWalletId);
    pendingWalletId = null;
  }
  await checkWalletAccount(kit, address);
  const { signedTxXdr } = await kit.signTransaction(xdr, {
    networkPassphrase: config.networkPassphrase,
    address,
  });
  return signedTxXdr;
}

/**
 * Varial signs only with its active account, and only for sites it's
 * connected to. If someone switched accounts in Varial (or the site lost its
 * connection) since Kitty remembered their address, the signing window shows
 * a request it can't sign. Ask Varial first: this reconnects the site if
 * needed, and stops with a plain sentence if the account differs.
 * Other wallets are left alone: some open a window just to read the address.
 */
async function checkWalletAccount(kit: Kit, expected: string): Promise<void> {
  if (kit.selectedModule?.productId !== "varial") return;
  const { address } = await kit.selectedModule.getAddress();
  if (address === expected) return;
  throw new PlainError(
    `Varial is set to a different account (${shortAddress(address)}) than the one connected here ` +
      `(${shortAddress(expected)}). In Varial, switch to ${shortAddress(expected)} and try again, ` +
      `or use the wallet menu at the top to connect ${shortAddress(address)} instead.`,
  );
}

/* ---------- React hook ---------- */

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

function getSnapshot() {
  hydrate();
  return state;
}

export function useWallet(): WalletSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, () => SERVER);
}
