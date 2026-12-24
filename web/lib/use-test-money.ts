"use client";
/**
 * One shared "Get test money" run, so the wallet menu and the circle page
 * show the same progress and can't start it twice.
 */
import { useSyncExternalStore } from "react";
import type { TestMoneyStep } from "./test-money";
import { refreshAccount, signWithWallet } from "./wallet";
import type { AccountInfo } from "./account";
import { config } from "./config";

export interface TestMoneyState {
  step: TestMoneyStep | null;
  /** Payment hash once 1,000 KUSD has arrived. */
  doneHash: string | null;
  error: string | null;
}

const IDLE: TestMoneyState = { step: null, doneHash: null, error: null };
let state = IDLE;
const listeners = new Set<() => void>();
const set = (s: TestMoneyState) => {
  state = s;
  listeners.forEach((l) => l());
};

export async function startTestMoney(address: string, account: AccountInfo | null) {
  if (state.step) return;
  set({ step: "creating", doneHash: null, error: null });
  try {
    // Loaded on demand: it carries the Stellar SDK, which the first page load skips.
    const { getTestMoney } = await import("./test-money");
    const { hash } = await getTestMoney({
      address,
      account,
      sign: signWithWallet,
      onStep: (step) => set({ ...state, step }),
    });
    set({ step: null, doneHash: hash, error: null });
  } catch (e) {
    set({ step: null, doneHash: null, error: e instanceof Error ? e.message : String(e) });
  } finally {
    await refreshAccount();
  }
}

export function resetTestMoney() {
  if (!state.step) set(IDLE);
}

/** What each step says while it runs. */
export const testMoneyStepText: Record<TestMoneyStep, string> = {
  creating: "Creating your test account…",
  signing: "Waiting for your wallet…",
  sending: "Sending…",
  minting: `Adding ${config.faucet.amount.toLocaleString("en-US")} ${config.token.code}…`,
};

export function useTestMoney(): TestMoneyState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => IDLE,
  );
}
