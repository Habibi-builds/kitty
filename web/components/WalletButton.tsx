"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, Check, ChevronDown, Copy, LoaderCircle } from "lucide-react";
import { connect, disconnect, refreshAccount, useWallet } from "@/lib/wallet";
import { startTestMoney, testMoneyStepText, useTestMoney } from "@/lib/use-test-money";
import { formatKusd, shortAddress } from "@/lib/format";
import { config } from "@/lib/config";
import { txUrl } from "@/lib/actions";
import { button } from "@/components/ui";
import type { AccountInfo } from "@/lib/account";

/** True when this wallet can't take part yet: no account, no KUSD trustline, or no KUSD. */
export function needsTestMoney(account: AccountInfo | null): boolean {
  return !!account && (!account.exists || account.kusd === null || account.kusd === BigInt(0));
}

/**
 * The wallet pill in the nav. Disconnected: "Connect wallet" opens the
 * Stellar Wallets Kit picker. Connected: KUSD balance + short address, which
 * opens a small menu (full address, balances, test money, disconnect).
 */
export function WalletButton() {
  const wallet = useWallet();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  // Close on outside click or Escape; Escape returns focus to the pill.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Balances can change in another tab or wallet: re-read when the menu opens.
  useEffect(() => {
    if (open) void refreshAccount();
  }, [open]);

  if (wallet.status !== "connected" || !wallet.address) {
    const connecting = wallet.status === "connecting";
    return (
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => void connect()}
          disabled={connecting}
          aria-busy={connecting}
          className={`${button.secondary} disabled:cursor-progress disabled:text-espresso`}
        >
          {connecting && <LoaderCircle className="size-3.5 animate-spin text-muted" strokeWidth={2} aria-hidden="true" />}
          {connecting ? "Connecting…" : "Connect wallet"}
        </button>
        {wallet.error && (
          <p
            role="alert"
            className="absolute top-[calc(100%+10px)] right-0 w-[260px] rounded-card border border-line bg-card px-4 py-3 text-[13px] leading-snug text-missed-ink shadow-pop"
          >
            {wallet.error}
          </p>
        )}
      </div>
    );
  }

  const kusd = wallet.account?.kusd;
  return (
    <div ref={root} className="relative shrink-0">
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Wallet ${shortAddress(wallet.address)}${kusd != null ? `, ${formatKusd(kusd)}` : ""}. Open wallet menu`}
        onClick={() => setOpen((o) => !o)}
        className={`${button.secondary} gap-0 pr-3 pl-3`}
      >
        {kusd != null && (
          <>
            <span className="tabular hidden pr-2.5 text-espresso sm:inline">{formatKusd(kusd)}</span>
            <span aria-hidden="true" className="mr-2.5 hidden h-4 w-px bg-line-strong sm:block" />
          </>
        )}
        <span aria-hidden="true" className="mr-2 size-1.5 rounded-full bg-paid" />
        <span className="font-mono text-[12px] text-espresso">{shortAddress(wallet.address)}</span>
        <ChevronDown
          className={`ml-1.5 size-3.5 text-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </button>

      {open && (
        <WalletMenu
          id={panelId}
          address={wallet.address}
          walletName={wallet.walletName}
          account={wallet.account}
          onDisconnect={() => {
            setOpen(false);
            void disconnect();
          }}
        />
      )}
    </div>
  );
}

function WalletMenu({
  id,
  address,
  walletName,
  account,
  onDisconnect,
}: {
  id: string;
  address: string;
  walletName: string | null;
  account: AccountInfo | null;
  onDisconnect: () => void;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);

  return (
    <div
      id={id}
      role="region"
      aria-label="Your wallet"
      className="absolute top-[calc(100%+10px)] right-0 w-[300px] max-w-[calc(100vw-24px)] rounded-card border border-line bg-card p-4 text-left shadow-pop"
    >
      <p className="text-[12px] text-muted">{walletName ? `Connected with ${walletName}` : "Connected"} on testnet</p>
      <div className="mt-1.5 flex items-start gap-2">
        <p className="min-w-0 flex-1 font-mono text-[12px] leading-relaxed break-all text-espresso">{address}</p>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(address);
              setCopied(true);
            } catch {
              /* clipboard blocked; the address is on screen to select */
            }
          }}
          aria-label={copied ? "Address copied" : "Copy your address"}
          className="-mt-1.5 -mr-1.5 flex size-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:text-espresso"
        >
          {copied ? <Check className="size-4" strokeWidth={1.8} aria-hidden="true" /> : <Copy className="size-4" strokeWidth={1.6} aria-hidden="true" />}
        </button>
      </div>

      <dl className="mt-3 divide-y divide-line border-y border-line">
        <div className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-[13px] text-muted">KUSD balance</dt>
          <dd className="tabular text-[14px] font-medium text-espresso">
            {!account ? "…" : !account.exists ? "No account yet" : account.kusd === null ? "Not set up" : formatKusd(account.kusd)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-[13px] text-muted">Test XLM, for fees</dt>
          <dd className="tabular text-[14px] font-medium text-espresso">
            {!account ? "…" : formatKusd(account.xlm).replace(config.token.code, "XLM")}
          </dd>
        </div>
      </dl>

      <TestMoney address={address} account={account} />

      <div className="mt-3 flex items-center justify-between gap-2">
        <a
          href={`${config.explorerUrl}/account/${address}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center gap-1 rounded-full text-[13px] text-espresso underline decoration-line-strong underline-offset-2 hover:decoration-espresso"
        >
          Public record
          <ArrowUpRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
        </a>
        <button type="button" onClick={onDisconnect} className={button.secondary}>
          Disconnect
        </button>
      </div>
    </div>
  );
}

/** "Get test money": explains the steps this wallet still needs, then runs them. */
export function TestMoney({ address, account, compact = false }: { address: string; account: AccountInfo | null; compact?: boolean }) {
  const run = useTestMoney();
  const busy = run.step !== null;
  const needed = needsTestMoney(account);
  const amount = `${config.faucet.amount.toLocaleString("en-US")} ${config.token.code}`;

  const steps = !account || !account.exists
    ? `We'll create your test account, ask your wallet to accept ${config.token.code}, then send ${amount}.`
    : account.kusd === null
      ? `Your wallet will ask you to accept ${config.token.code}. Then we'll send ${amount}.`
      : `We'll send ${amount} to this wallet. It's play money on the test network.`;

  // Nothing to offer and nothing to report: render nothing.
  if (!needed && !busy && !run.doneHash && !run.error) return null;

  return (
    <div className={compact ? "" : "mt-3"}>
      {!compact && (needed || busy) && <p className="text-[13px] leading-snug text-muted">{steps}</p>}
      {(needed || busy) && (
      <div className={`${compact ? "" : "mt-3"} flex flex-wrap items-center gap-x-3 gap-y-2`}>
        <button
          type="button"
          onClick={() => void startTestMoney(address, account)}
          disabled={busy}
          aria-busy={busy}
          className={`${button.primary} disabled:cursor-progress disabled:bg-cocoa disabled:text-white`}
        >
          {busy && <LoaderCircle className="size-4 animate-spin" strokeWidth={2} aria-hidden="true" />}
          {busy ? testMoneyStepText[run.step!] : "Get test money"}
        </button>
      </div>
      )}
      <div aria-live="polite" className="text-[13px] leading-snug">
        {run.error && !busy && <p className="mt-2 text-missed-ink">{run.error}</p>}
        {run.doneHash && !busy && (
          <p className="mt-2 flex flex-wrap items-center gap-x-2 text-paid-ink">
            <Check className="size-4" strokeWidth={2} aria-hidden="true" />
            {amount} added.
            <a href={txUrl(run.doneHash)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 text-espresso underline decoration-line-strong underline-offset-2 hover:decoration-espresso">
              View transaction
              <ArrowUpRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            </a>
          </p>
        )}
      </div>
    </div>
  );
}

