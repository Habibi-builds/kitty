"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { nameOf } from "@/lib/try";
import { ArrowUpRight, CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import type { CircleView } from "@/lib/kitty";
import { allPaid, currentTurn, pot, readyToPayOut } from "@/lib/circle-state";
import { formatKusd } from "@/lib/format";
import { config } from "@/lib/config";
import { txUrl } from "@/lib/format";
import type { ActionPhase, CircleAction } from "@/lib/actions";
import { connect, preloadWallet, refreshAccount, signWithWallet, type WalletSnapshot } from "@/lib/wallet";
import { actionsModule, getReady, warmUp, warmUpWhenIdle } from "@/lib/warm-up";
import { afterPaint } from "@/lib/after-paint";
import { button, Card } from "@/components/ui";
import { TestMoney } from "@/components/WalletButton";

/* ---------- running an action ---------- */

export interface ActionRun {
  running: CircleAction | null;
  phase: ActionPhase | null;
  done: { action: CircleAction; hash: string } | null;
  failed: { action: CircleAction; message: string } | null;
  start: (action: CircleAction) => void;
}

/** One action at a time per page; the result stays until the next one starts. */
export function useActionRun(
  circleId: number,
  address: string | null,
  refresh: () => void,
  apply: (circle: CircleView) => void,
): ActionRun {
  const [running, setRunning] = useState<CircleAction | null>(null);
  const [phase, setPhase] = useState<ActionPhase | null>(null);
  const [done, setDone] = useState<ActionRun["done"]>(null);
  const [failed, setFailed] = useState<ActionRun["failed"]>(null);

  const start = useCallback(
    (action: CircleAction) => {
      if (!address || running) return;
      // The button changes in this same click: no waiting on any loading.
      setRunning(action);
      setPhase("preparing");
      setDone(null);
      setFailed(null);
      // Usually already loaded (see lib/warm-up.ts); if not, the wallet kit
      // downloads while the transaction is checked with Stellar.
      warmUp();
      preloadWallet();
      // Let the new button paint first: building the transaction takes a moment.
      Promise.all([actionsModule(), afterPaint()])
        .then(([{ runCircleAction }]) =>
          runCircleAction({ action, circleId, address, sign: signWithWallet, onPhase: setPhase }),
        )
        .then(({ hash, circle }) => {
          // The confirmed transaction says what the circle looks like now: show it at once.
          if (circle) apply(circle);
          setDone({ action, hash });
        })
        .catch((e: unknown) => setFailed({ action, message: e instanceof Error ? e.message : String(e) }))
        .finally(() => {
          setRunning(null);
          setPhase(null);
          // Then confirm it with a fresh read, and update the balance in the nav.
          refresh();
          void refreshAccount();
        });
    },
    [address, apply, circleId, refresh, running],
  );

  return { running, phase, done, failed, start };
}

const phaseText: Record<ActionPhase, string> = {
  preparing: "Getting ready…",
  signing: "Waiting for your wallet…",
  sending: "Confirming on Stellar, about 5 seconds…",
};

const doneText: Record<CircleAction, string> = {
  join: "Deposit paid. You're in the circle.",
  leave: "You've left. Your deposit is back in your wallet.",
  contribute: "Payment sent.",
  settle: "Round paid out.",
};

/* ---------- the card ---------- */

/**
 * "Your part": what the connected wallet can do in this circle right now.
 * Each button appears only when it applies to this wallet and this state.
 */
export function YourPart({
  circle,
  wallet,
  nowSecs,
  run,
}: {
  circle: CircleView;
  wallet: WalletSnapshot;
  nowSecs: number;
  run: ActionRun;
}) {
  const n = circle.members.length;
  const turn = currentTurn(circle);
  const ready = readyToPayOut(circle, nowSecs);
  const amount = formatKusd(circle.contribution);
  const recipient = turn !== null ? circle.members[turn] : null;
  const connected = wallet.status === "connected" && !!wallet.address;
  const youIndex = connected ? circle.members.findIndex((m) => m.address === wallet.address) : -1;
  const you = youIndex >= 0 ? circle.members[youIndex] : null;
  const busy = run.running !== null;

  // What the member-specific part offers.
  const canJoin = circle.status === "Forming" && !!you && !you.joined;
  const canLeave = circle.status === "Forming" && !!you && you.joined;
  const canPay = circle.status === "Active" && !!you && !you.paidThisRound;
  const hasPaid = circle.status === "Active" && !!you && you.paidThisRound;
  const canPayOut = circle.status === "Active" && ready;

  // Join and Pay move KUSD from the wallet: make sure there's enough first.
  const kusd = wallet.account?.kusd;
  const short = (canJoin || canPay) && !!wallet.account && (kusd === null || (kusd ?? BigInt(0)) < circle.contribution);

  const payOutTo = recipient ? (recipient.address === wallet.address ? "you" : nameOf(circle, turn!)) : "";

  // Get the signing code and wallet kit ready before the first click (lib/warm-up.ts):
  // right away for a remembered wallet, otherwise once the page is idle.
  const actionable = circle.status === "Forming" || circle.status === "Active";
  useEffect(() => {
    if (!actionable) return;
    if (connected) warmUp();
    else warmUpWhenIdle();
  }, [actionable, connected]);

  return (
    <Card aria-labelledby="your-part-title" className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="your-part-title" className="text-[14px] font-medium tracking-[-0.01em] text-espresso">
          Your part
        </h2>
      </div>

      {!connected ? (
        <Block>
          <p>
            {canPayOut
              ? `This round is ready to be paid out, and anyone can do it. Connect a wallet to send the pot to ${payOutTo}.`
              : circle.status === "Forming"
                ? "Connect your wallet to join this circle or check your place in it."
                : "Connect your wallet to pay your share or see your turn."}
          </p>
          <Actions>
            <button
              type="button"
              onPointerEnter={getReady}
              onPointerDown={getReady}
              onFocus={getReady}
              onClick={() => void connect()}
              disabled={wallet.status === "connecting"}
              className={button.primary}
            >
              {wallet.status === "connecting" ? "Connecting…" : "Connect wallet"}
            </button>
          </Actions>
        </Block>
      ) : (
        <>
          <p className="mt-2 text-[13px] leading-snug text-muted">
            {you
              ? `You're ${nameOf(circle, youIndex)}, turn ${youIndex + 1} of ${n}.`
              : "This wallet isn't one of this circle's members, so there's nothing for you to pay."}
          </p>

          {canJoin && (
            <Block>
              <p>
                Joining means paying a <strong className="font-medium text-espresso">deposit of {amount}</strong> now. The
                circle holds it and uses it to cover you if you ever miss a payment. What&rsquo;s left of it comes back to
                you at the end, and all of it comes back if you leave before the circle starts.
              </p>
              {short && (
                <div className="mt-3">
                  <p className="text-espresso">
                    {kusd === null
                      ? `This wallet can't hold ${config.token.code} yet, so you need test money first.`
                      : `You have ${formatKusd(kusd ?? BigInt(0))}, so you need test money first.`}
                  </p>
                  <div className="mt-3">
                    <TestMoney address={wallet.address!} account={wallet.account} compact />
                  </div>
                </div>
              )}
              <Actions>
                <ActionButton run={run} action="join" primary={!short} disabled={short}>
                  Join and pay {amount}
                </ActionButton>
              </Actions>
            </Block>
          )}

          {canLeave && (
            <Block>
              <p>
                Your deposit of {amount} is in. The circle starts once all {n} members have joined ({circle.joinedCount}{" "}
                so far). Until then you can leave and get your deposit back.
              </p>
              <Actions>
                <ActionButton run={run} action="leave">
                  Leave and get your deposit back
                </ActionButton>
              </Actions>
            </Block>
          )}

          {canPay && (
            <Block>
              <p>
                Round {circle.round + 1} of {n}: pay <strong className="font-medium text-espresso">{amount}</strong> into
                the pot.{" "}
                {turn === youIndex
                  ? `This round the pot of ${formatKusd(pot(circle))} comes to you.`
                  : `This round it goes to ${nameOf(circle, turn!)}.`}
              </p>
              {short && (
                <div className="mt-3">
                  <p className="text-espresso">
                    {kusd === null
                      ? `This wallet can't hold ${config.token.code} yet, so you need test money first.`
                      : `You have ${formatKusd(kusd ?? BigInt(0))}, so you need test money first.`}
                  </p>
                  <div className="mt-3">
                    <TestMoney address={wallet.address!} account={wallet.account} compact />
                  </div>
                </div>
              )}
              <Actions>
                <ActionButton run={run} action="contribute" primary={!short} disabled={short}>
                  Pay {amount}
                </ActionButton>
              </Actions>
            </Block>
          )}

          {hasPaid && (
            <Block>
              <p className="flex items-center gap-1.5 text-paid-ink">
                <CircleCheck className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                You&rsquo;ve paid this round.
              </p>
              <p className="mt-1">
                {circle.round + 1 < n
                  ? `Your next payment of ${amount} is due when round ${circle.round + 2} starts.`
                  : "This is the last round, so you have nothing more to pay."}
              </p>
            </Block>
          )}

          {canPayOut && (
            <Block divider={canJoin || canLeave || canPay || hasPaid}>
              <h3 className="text-[13px] font-medium text-espresso">Pay out this round</h3>
              <p className="mt-1">
                {allPaid(circle) ? "Everyone has paid. " : "The late-payment window has closed. "}
                Anyone can do this: it sends the pot to {payOutTo}
                {!allPaid(circle) && ", using the deposits and the protection pool to cover anyone who didn't pay"}.
              </p>
              <Actions>
                <ActionButton run={run} action="settle" primary={!canPay && !canJoin}>
                  Pay out this round
                </ActionButton>
              </Actions>
            </Block>
          )}
        </>
      )}

      <ActionStatus run={run} busy={busy} />
    </Card>
  );
}

function Block({ children, divider = false }: { children: ReactNode; divider?: boolean }) {
  return (
    <div className={`text-[13px] leading-relaxed text-muted ${divider ? "mt-4 border-t border-line pt-4" : "mt-3"}`}>
      {children}
    </div>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>;
}

function ActionButton({
  run,
  action,
  primary = false,
  disabled = false,
  children,
}: {
  run: ActionRun;
  action: CircleAction;
  primary?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  const mine = run.running === action;
  return (
    <button
      type="button"
      // A hover, touch or keyboard focus is a sign someone is about to act:
      // start loading now if idle time hasn't already (lib/warm-up.ts).
      onPointerEnter={getReady}
      onPointerDown={getReady}
      onFocus={getReady}
      onClick={() => run.start(action)}
      disabled={disabled || run.running !== null}
      aria-busy={mine}
      className={`${primary ? button.primary : button.secondary} ${mine ? (primary ? "disabled:cursor-progress disabled:bg-cocoa disabled:text-white" : "disabled:cursor-progress disabled:text-espresso") : ""}`}
    >
      {mine && <LoaderCircle className="size-4 animate-spin" strokeWidth={2} aria-hidden="true" />}
      {mine && run.phase ? phaseText[run.phase] : children}
    </button>
  );
}

/** Spoken and shown result of the last action: progress, success with a link, or why it failed. */
function ActionStatus({ run, busy }: { run: ActionRun; busy: boolean }) {
  return (
    <div role="status" aria-live="polite" className="text-[13px] leading-snug empty:hidden">
      {busy && run.phase && <span className="sr-only">{phaseText[run.phase]}</span>}
      {!busy && run.done && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 border-t border-line pt-1 text-paid-ink">
          <CircleCheck className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
          <span className="py-2">{doneText[run.done.action]}</span>
          <a
            href={txUrl(run.done.hash)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-1 text-espresso underline decoration-line-strong underline-offset-2 hover:decoration-espresso"
          >
            View transaction
            <ArrowUpRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
          </a>
        </p>
      )}
      {!busy && run.failed && (
        <p className="mt-3 flex items-start gap-2 border-t border-line pt-3 text-missed-ink">
          <CircleAlert className="mt-px size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
          <span>{run.failed.message}</span>
        </p>
      )}
    </div>
  );
}
