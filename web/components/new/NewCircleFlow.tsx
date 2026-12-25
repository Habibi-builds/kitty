"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { preconnect } from "react-dom";
import { ArrowDown, ArrowRight, ArrowUp, CircleAlert, LoaderCircle, Plus, X } from "lucide-react";
import { connect, preloadWallet, signWithWallet, useWallet } from "@/lib/wallet";
import { config } from "@/lib/config";
import { formatKusd, shortAddress } from "@/lib/format";
import { afterPaint } from "@/lib/after-paint";
import { isWalletAddress } from "@/lib/address";
import { NAME_MAX, normalizeName, namesProblems } from "@/lib/names";
import {
  AMOUNT_PRESETS,
  MAX_MEMBERS,
  MIN_MEMBERS,
  ROUNDS,
  addressProblem,
  graceLabel,
  parseKusd,
  parsePercent,
  payouts,
  percentText,
  presetFees,
  type FeePlan,
  type MemberRow,
  type RoundKind,
} from "@/lib/new-circle";
import type { ActionPhase } from "@/lib/actions";
import { button, Card, field, LiveBadge, optionPill } from "@/components/ui";
import { Step } from "@/components/steps";
import { TestMoney } from "@/components/WalletButton";
import { CreatedCircle, type Created } from "./CreatedCircle";

type Phase = "idle" | ActionPhase | "naming";

const phaseText: Record<Exclude<Phase, "idle">, string> = {
  preparing: "Getting ready…",
  signing: "Waiting for your wallet…",
  sending: "Confirming on Stellar, about 5 seconds…",
  naming: "Saving the names…",
};

// Creating loads the Stellar SDK: fetch it at the first sign of intent.
const createModule = () => import("@/lib/create");
function getReady() {
  preconnect(config.rpcUrl, { crossOrigin: "anonymous" });
  void createModule();
  preloadWallet();
}

/**
 * The one-time code of this browser's last unconfirmed names draft. A new
 * attempt (after cancelling in the wallet, say) sends it so the server
 * replaces that draft instead of counting two. Kept for the session only.
 */
const DRAFT_KEY = "kitty.namesDraft.v1";
function lastDraftCode(): string | null {
  try {
    return window.sessionStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
}
function rememberDraftCode(code: string | null) {
  try {
    if (code) window.sessionStorage.setItem(DRAFT_KEY, code);
    else window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* storage blocked: a retry may then count as a second draft */
  }
}

let nextRowId = 1;
const newRow = (): MemberRow => ({ id: `r${nextRowId++}`, address: "", name: "" });

/**
 * "Start your own circle": connect, list the members in turn order, pick the
 * amount and schedule, choose Fair Turns, read the preview, and sign once.
 */
export function NewCircleFlow() {
  const wallet = useWallet();
  const connected = wallet.status === "connected" && !!wallet.address;

  const [includeMe, setIncludeMe] = useState(true);
  const [rows, setRows] = useState<MemberRow[]>(() => [{ id: "me", address: "", name: "", me: true }, newRow(), newRow()]);
  const [strict, setStrict] = useState(false);
  const [amountText, setAmountText] = useState("100");
  const [round, setRound] = useState<RoundKind>("weekly");
  const [grace, setGrace] = useState(ROUNDS.weekly.defaultGrace);
  const [plan, setPlan] = useState<FeePlan>("gentle");
  const [customPct, setCustomPct] = useState<string[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);

  // The "me" row always shows the connected wallet.
  const members = rows.map((r) => (r.me ? (wallet.address ?? "") : r.address.trim()));
  const view: MemberRow[] = rows.map((r, i) => ({ ...r, address: members[i] }));
  const n = rows.length;

  const addressErrors = view.map((_, i) => (view[i].me && !connected ? null : addressProblem(view, i, strict)));
  const nameErrors = namesProblems(rows.map((r) => r.name));
  const amount = parseKusd(amountText);

  const fees = useMemo(() => {
    if (plan !== "custom") return presetFees(plan, n);
    return Array.from({ length: n }, (_, i) => parsePercent(customPct[i] ?? "0"));
  }, [plan, n, customPct]);
  const feesOk = fees.every((f) => f !== null);

  const membersOk = n >= MIN_MEMBERS && n <= MAX_MEMBERS && view.every((r) => isWalletAddress(r.address)) && addressErrors.every((e) => !e);
  const namesOk = nameErrors.every((e) => !e);
  const ready = connected && membersOk && namesOk && amount !== null && feesOk && phase === "idle";
  const busy = phase !== "idle";

  /* ---------- member rows ---------- */

  const focusAfterMove = useRef<{ id: string; dir: "up" | "down" } | null>(null);
  const moveButtons = useRef(new Map<string, HTMLButtonElement | null>());

  function toggleMe(on: boolean) {
    setIncludeMe(on);
    setRows((rs) => (on ? [{ id: "me", address: "", name: "", me: true }, ...rs.filter((r) => !r.me)] : rs.filter((r) => !r.me)));
  }
  function update(id: string, patch: Partial<MemberRow>) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function move(i: number, dir: "up" | "down") {
    const j = dir === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= rows.length) return;
    focusAfterMove.current = { id: rows[i].id, dir };
    setRows((rs) => {
      const next = [...rs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }
  // Keep keyboard focus on the row that moved (on the other arrow if it reached an end).
  useEffect(() => {
    const f = focusAfterMove.current;
    if (!f) return;
    focusAfterMove.current = null;
    const same = moveButtons.current.get(`${f.id}:${f.dir}`);
    const other = moveButtons.current.get(`${f.id}:${f.dir === "up" ? "down" : "up"}`);
    (same && !same.disabled ? same : other)?.focus();
  }, [rows]);

  function setRoundKind(k: RoundKind) {
    setRound(k);
    setGrace(ROUNDS[k].defaultGrace);
  }
  function choosePlan(p: FeePlan) {
    if (p === "custom" && plan !== "custom") {
      // Start custom from whatever was showing.
      setCustomPct(presetFees(plan, n).map((b) => String(b / 100)));
    }
    setPlan(p);
  }

  /* ---------- create ---------- */

  async function create() {
    setStrict(true);
    if (!ready || !wallet.address || amount === null) return;
    const organizer = wallet.address;
    const feesBps = fees as number[];
    const names = rows.map((r) => normalizeName(r.name) || null);
    setError(null);
    setPhase("preparing");
    try {
      // 1. Names: save a draft first, so the server can tell the organizer
      //    named them (see lib/server/member-names.ts). No extra signature.
      let code: string | null = null;
      if (names.some(Boolean)) {
        const res = await fetch("/api/names/draft", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ organizer, members, names, replaces: lastDraftCode() ?? undefined }),
        });
        const body = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
        if (!res.ok || !body.code) throw new Error(body.error ?? "Couldn't save the names just now. Please try again.");
        code = body.code;
        rememberDraftCode(code);
      }

      // 2. The organizer's wallet signs create_circle.
      const [{ createCircle }] = await Promise.all([createModule(), afterPaint()]);
      const { hash, circleId } = await createCircle(
        { organizer, members, contribution: amount, roundSecs: ROUNDS[round].secs, graceSecs: grace, feesBps },
        signWithWallet,
        setPhase,
      );
      const done: Created = { circleId, hash, members: n, amount: formatKusd(amount), round, names: code ? "saving" : "none", code };
      setCreated(done);

      // 3. Names, now that the circle exists.
      if (code) {
        setPhase("naming");
        const outcome = await confirmNames(circleId, hash, code);
        // Done with this draft, unless a later try could still use it.
        if (outcome === "saved" || (typeof outcome === "object" && !outcome.retry)) rememberDraftCode(null);
        setCreated({ ...done, names: outcome });
      }
      setPhase("idle");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase("idle");
    }
  }

  if (created) return <CreatedCircle created={created} onRetryNames={(c) => setCreated(c)} />;

  /* ---------- the form ---------- */

  const perRound = amount !== null ? formatKusd(amount) : null;
  const table = amount !== null && feesOk ? payouts(amount, fees as number[]) : null;
  const nameFor = (i: number) => normalizeName(rows[i].name) || (rows[i].me ? "You" : `Member ${i + 1}`);

  return (
    <div className="mx-auto max-w-[720px]">
      <header className="flex flex-col items-center text-center">
        <LiveBadge>Test money only</LiveBadge>
        <h1 className="mt-4 text-[40px] leading-[1.05] font-medium tracking-[var(--tracking-display)] text-espresso sm:text-[52px]">
          Start your own circle
        </h1>
        <p className="mt-4 max-w-[50ch] text-[15px] leading-relaxed text-muted">
          Choose who&rsquo;s in, how much everyone pays and how often. Once it&rsquo;s created, the rules are fixed and
          nobody holds the pot.
        </p>
      </header>

      <Card aria-label="Set up your circle" className="mt-10 p-5 sm:p-8">
        <ol className="flex flex-col">
          {/* 1. Wallet */}
          <Step n={1} done={connected} title="Connect your wallet">
            {connected ? (
              <p>
                Connected as <span className="font-mono text-[12px] text-espresso">{shortAddress(wallet.address!)}</span>.
              </p>
            ) : (
              <div className="mt-3">
                <button type="button" onClick={() => void connect()} disabled={wallet.status === "connecting"} className={button.primary}>
                  {wallet.status === "connecting" ? "Connecting…" : "Connect wallet"}
                </button>
              </div>
            )}
            <p className="mt-2">
              You&rsquo;ll be the organizer: you set the circle up, and that&rsquo;s all. You can&rsquo;t touch the money,
              change the rules or remove anyone.
            </p>
            {connected && wallet.account && !wallet.account.exists && (
              <div className="mt-3">
                <p className="mb-2 text-espresso">Your wallet needs a little test money first, to pay the network fee.</p>
                <TestMoney address={wallet.address!} account={wallet.account} compact />
              </div>
            )}
          </Step>

          {/* 2. Members */}
          <Step n={2} done={membersOk && namesOk} title="Members, in turn order" muted={!connected}>
            <p>
              Turn 1 gets the first pot, turn 2 the second, and so on. Paste each member&rsquo;s wallet address; a name is
              optional and shows instead of &ldquo;Member 2&rdquo;.
            </p>
            <label className="mt-3 inline-flex min-h-11 cursor-pointer items-center gap-3 text-[13px] text-espresso">
              <input
                type="checkbox"
                role="switch"
                checked={includeMe}
                onChange={(e) => toggleMe(e.target.checked)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="relative h-6 w-10 shrink-0 rounded-full border border-line-strong bg-surface transition-colors duration-200 peer-checked:border-cocoa peer-checked:bg-cocoa peer-focus-visible:outline-2 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-terracotta after:absolute after:top-0.5 after:left-0.5 after:size-[18px] after:rounded-full after:bg-card after:shadow-[0_1px_2px_rgb(90_60_40/0.2)] after:transition-transform after:duration-200 peer-checked:after:translate-x-4"
              />
              Include me as a member
            </label>

            <ol className="mt-3 flex flex-col gap-3" aria-label="Members in turn order">
              {view.map((r, i) => (
                <MemberEditor
                  key={r.id}
                  row={r}
                  index={i}
                  count={n}
                  connected={connected}
                  addressError={addressErrors[i]}
                  nameError={nameErrors[i]}
                  onAddress={(v) => update(r.id, { address: v })}
                  onName={(v) => update(r.id, { name: v })}
                  onMove={(dir) => move(i, dir)}
                  onRemove={() => (r.me ? toggleMe(false) : setRows((rs) => rs.filter((x) => x.id !== r.id)))}
                  setMoveRef={(dir, el) => moveButtons.current.set(`${r.id}:${dir}`, el)}
                />
              ))}
            </ol>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <button
                type="button"
                onClick={() => setRows((rs) => [...rs, newRow()])}
                disabled={n >= MAX_MEMBERS}
                className={button.secondary}
              >
                <Plus className="size-4" strokeWidth={1.8} aria-hidden="true" />
                Add a member
              </button>
              <p className="tabular text-[12px]" aria-live="polite">
                {n} of {MAX_MEMBERS} members{n < MIN_MEMBERS ? ` · a circle needs at least ${MIN_MEMBERS}` : ""}
              </p>
            </div>
          </Step>

          {/* 3. Amount and schedule */}
          <Step n={3} done={amount !== null} title="Amount and schedule" muted={!connected}>
            <Group label="Each member pays, every round">
              {AMOUNT_PRESETS.map((v) => (
                <Option key={v} name="amount" checked={amountText === String(v)} onChange={() => setAmountText(String(v))}>
                  {v} KUSD
                </Option>
              ))}
            </Group>
            <label className="mt-2 flex max-w-[260px] items-center gap-2">
              <span className="shrink-0 text-[12px]">Or type an amount</span>
              <input
                inputMode="decimal"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                aria-invalid={amount === null}
                aria-describedby="amount-hint"
                className={`${field} tabular text-right`}
              />
              <span className="shrink-0 text-[12px] text-espresso">KUSD</span>
            </label>
            <p id="amount-hint" className={`mt-1 text-[12px] ${amount === null ? "text-missed-ink" : ""}`}>
              {amount === null ? "Use a number above 0, with up to 2 decimals." : `Each pot is ${formatKusd(amount * BigInt(n))} with ${n} members.`}
            </p>

            <Group label="How often" className="mt-4">
              {(Object.keys(ROUNDS) as RoundKind[]).map((k) => (
                <Option key={k} name="round" checked={round === k} onChange={() => setRoundKind(k)}>
                  {ROUNDS[k].label}
                </Option>
              ))}
            </Group>

            <Group label="Late payments still count for" className="mt-4">
              {ROUNDS[round].grace.map((g) => (
                <Option key={g} name="grace" checked={grace === g} onChange={() => setGrace(g)}>
                  {graceLabel(g)}
                </Option>
              ))}
            </Group>
            <p className="mt-1 text-[12px]">
              After a round ends, members can still pay during this window. Then the round is paid out, and deposits cover
              anyone who didn&rsquo;t pay.
            </p>
          </Step>

          {/* 4. Fair Turns */}
          <Step n={4} done={feesOk} title="Fair Turns" muted={!connected}>
            <p>
              Getting the pot early is like a loan from the others. A small fee on early turns makes that fair. Fees
              aren&rsquo;t kept by anyone: they go into the circle&rsquo;s protection pool, which is shared back at the end
              among members who never missed.
            </p>
            <Group label="Turn fees" className="mt-3">
              <Option name="fees" checked={plan === "off"} onChange={() => choosePlan("off")}>Off</Option>
              <Option name="fees" checked={plan === "gentle"} onChange={() => choosePlan("gentle")}>Gentle</Option>
              <Option name="fees" checked={plan === "standard"} onChange={() => choosePlan("standard")}>Standard</Option>
              <Option name="fees" checked={plan === "custom"} onChange={() => choosePlan("custom")}>Custom</Option>
            </Group>
            <p className="mt-1 text-[12px]">
              {plan === "gentle"
                ? "2% on turn 1, falling evenly to nothing on the last turn."
                : plan === "standard"
                  ? "4% on turn 1, falling evenly to nothing on the last turn."
                  : plan === "custom"
                    ? "Set each turn's fee, from 0% to 20%."
                    : "Everyone receives the whole pot."}
            </p>

            <div className="mt-3 overflow-hidden rounded-card border border-line">
              <table className="w-full text-[13px]">
                <caption className="sr-only">Each turn&rsquo;s fee and what they receive</caption>
                <thead>
                  <tr className="border-b border-line bg-surface text-left text-[12px] text-muted">
                    <th scope="col" className="py-2 pr-2 pl-4 font-medium">Turn</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">Fee</th>
                    <th scope="col" className="py-2 pr-4 pl-2 text-right font-medium">Receives</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((r, i) => (
                    <tr key={r.id}>
                      <th scope="row" className="py-2.5 pr-2 pl-4 text-left font-normal">
                        <span className="tabular text-muted">{i + 1}</span>{" "}
                        <span className="text-espresso">{nameFor(i)}</span>
                      </th>
                      <td className="tabular px-2 py-2.5 text-right text-espresso">
                        {plan === "custom" ? (
                          <span className="inline-flex items-center gap-1">
                            <input
                              inputMode="decimal"
                              aria-label={`Fee for turn ${i + 1}, in percent`}
                              value={customPct[i] ?? "0"}
                              onChange={(e) => setCustomPct((p) => Object.assign([...p], { [i]: e.target.value }))}
                              aria-invalid={fees[i] === null}
                              className={`${field} h-9 w-16 px-3 text-right`}
                            />
                            %
                          </span>
                        ) : (
                          percentText(fees[i] ?? 0)
                        )}
                        {table && fees[i] !== null && (fees[i] as number) > 0 && (
                          <span className="block text-[12px] text-muted">{formatKusd(table[i].fee)}</span>
                        )}
                      </td>
                      <td className="tabular py-2.5 pr-4 pl-2 text-right font-medium text-espresso">
                        {table && fees[i] !== null ? formatKusd(table[i].gets) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!feesOk && <p className="mt-1 text-[12px] text-missed-ink">Each fee must be between 0% and 20%, like 2 or 2.5.</p>}
          </Step>

          {/* 5. Preview */}
          <Step n={5} done={false} title="Check and create" muted={!ready} last>
            {perRound && table ? (
              <div className="space-y-2">
                <p>
                  <strong className="font-medium text-espresso">{n} members</strong> each pay{" "}
                  <strong className="font-medium text-espresso">{perRound}</strong> {ROUNDS[round].every}, so each pot is{" "}
                  {formatKusd(table[0].pot)}. The pot goes to one member per round, in turn order, until everyone has had
                  a turn.
                </p>
                <p>
                  When joining, each member locks a <strong className="font-medium text-espresso">deposit of {perRound}</strong>.
                  It comes back at the end. The circle starts when the last member joins.
                </p>
                <ul className="tabular space-y-0.5 text-espresso">
                  {rows.map((r, i) => (
                    <li key={r.id}>
                      Round {i + 1}: {nameFor(i)} receives {formatKusd(table[i].gets)}
                    </li>
                  ))}
                </ul>
                <p>
                  If someone misses a payment, their own deposit covers it first, then the protection pool. If even that
                  isn&rsquo;t enough, the circle closes early and shares out what it holds by the same rules.
                </p>
              </div>
            ) : (
              <p>Fill in the steps above to see your circle in plain words.</p>
            )}

            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[12px] leading-snug">You&rsquo;ll sign once, in your wallet. Members then join by paying their deposit.</p>
              <button
                type="button"
                onClick={() => void create()}
                onPointerEnter={getReady}
                onPointerDown={getReady}
                onFocus={getReady}
                disabled={!connected || busy}
                aria-busy={busy}
                className={`${button.primary} shrink-0 ${busy ? "disabled:cursor-progress disabled:bg-cocoa disabled:text-white" : ""}`}
              >
                {busy && <LoaderCircle className="size-4 animate-spin" strokeWidth={2} aria-hidden="true" />}
                {busy ? phaseText[phase as Exclude<Phase, "idle">] : "Create circle"}
                {!busy && <ArrowRight className="size-4" strokeWidth={1.8} aria-hidden="true" />}
              </button>
            </div>
            <div role="status" aria-live="polite" className="empty:hidden">
              {(error || (strict && !ready && !busy)) && (
                <p className="mt-3 flex items-start gap-2 text-[13px] leading-snug text-missed-ink">
                  <CircleAlert className="mt-px size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <span>{error ?? whatsMissing({ connected, membersOk, namesOk, amountOk: amount !== null, feesOk, n })}</span>
                </p>
              )}
            </div>
          </Step>
        </ol>
      </Card>
    </div>
  );
}

function whatsMissing(s: { connected: boolean; membersOk: boolean; namesOk: boolean; amountOk: boolean; feesOk: boolean; n: number }): string {
  if (!s.connected) return "Connect your wallet first.";
  if (s.n < MIN_MEMBERS) return `Add at least ${MIN_MEMBERS} members.`;
  if (!s.membersOk) return "Check the member addresses marked above.";
  if (!s.namesOk) return "Check the names marked above.";
  if (!s.amountOk) return "Check the amount.";
  if (!s.feesOk) return "Check the turn fees.";
  return "";
}

/** Save names after the circle exists; a couple of tries, since the network may lag a second. */
async function confirmNames(circleId: number, hash: string, code: string): Promise<Created["names"]> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch("/api/names/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ circleId, txHash: hash, code }),
      });
      if (res.ok) return "saved";
      const body = (await res.json().catch(() => ({}))) as { error?: string; retry?: boolean };
      if (!body.retry) return { failed: body.error ?? "The names couldn't be saved.", retry: false };
    } catch {
      /* network: try again */
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return { failed: "The names couldn't be saved just now.", retry: true };
}

/* ---------- pieces ---------- */

function Group({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="radiogroup" aria-labelledby={id} className={className}>
      <p id={id} className="text-[12px] font-medium text-espresso">
        {label}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Option({ name, checked, onChange, children }: { name: string; checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className={optionPill}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" />
      <span className="tabular">{children}</span>
    </label>
  );
}

function MemberEditor({
  row,
  index,
  count,
  connected,
  addressError,
  nameError,
  onAddress,
  onName,
  onMove,
  onRemove,
  setMoveRef,
}: {
  row: MemberRow;
  index: number;
  count: number;
  connected: boolean;
  addressError: string | null;
  nameError: string | null;
  onAddress: (v: string) => void;
  onName: (v: string) => void;
  onMove: (dir: "up" | "down") => void;
  onRemove: () => void;
  setMoveRef: (dir: "up" | "down", el: HTMLButtonElement | null) => void;
}) {
  const id = useId();
  const who = row.name.trim() || (row.me ? "you" : `turn ${index + 1}`);
  return (
    <li className="rounded-card border border-line bg-surface/50 p-3">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="tabular flex size-7 shrink-0 items-center justify-center rounded-full border border-line-strong bg-card text-[12px] font-medium text-espresso"
        >
          {index + 1}
        </span>
        <p className="min-w-0 flex-1 text-[13px] font-medium whitespace-nowrap text-espresso">
          Turn {index + 1}
          {row.me && <span className="font-normal text-muted"> · you</span>}
        </p>
        <div className="flex shrink-0 gap-1.5">
          <button
            type="button"
            ref={(el) => setMoveRef("up", el)}
            onClick={() => onMove("up")}
            disabled={index === 0}
            aria-label={`Move ${who} up`}
            className={button.icon}
          >
            <ArrowUp className="size-4" strokeWidth={1.6} aria-hidden="true" />
          </button>
          <button
            type="button"
            ref={(el) => setMoveRef("down", el)}
            onClick={() => onMove("down")}
            disabled={index === count - 1}
            aria-label={`Move ${who} down`}
            className={button.icon}
          >
            <ArrowDown className="size-4" strokeWidth={1.6} aria-hidden="true" />
          </button>
          <button type="button" onClick={onRemove} aria-label={`Remove ${who}`} className={button.icon}>
            <X className="size-4" strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_180px]">
        <div>
          <label htmlFor={`${id}-a`} className="sr-only">
            Wallet address for turn {index + 1}
          </label>
          <input
            id={`${id}-a`}
            value={row.me ? (connected ? row.address : "") : row.address}
            onChange={(e) => onAddress(e.target.value)}
            readOnly={row.me}
            placeholder={row.me ? (connected ? "" : "Your wallet, once connected") : "Wallet address (G…)"}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={!!addressError}
            aria-describedby={addressError ? `${id}-ae` : undefined}
            className={`${field} font-mono text-[12px] ${row.me ? "bg-surface text-muted" : ""}`}
          />
        </div>
        <div>
          <label htmlFor={`${id}-n`} className="sr-only">
            Name for turn {index + 1} (optional)
          </label>
          <input
            id={`${id}-n`}
            value={row.name}
            onChange={(e) => onName(e.target.value)}
            maxLength={NAME_MAX + 5}
            placeholder="Name (optional)"
            autoComplete="off"
            aria-invalid={!!nameError}
            aria-describedby={nameError ? `${id}-ne` : undefined}
            className={field}
          />
        </div>
      </div>
      {addressError && (
        <p id={`${id}-ae`} className="mt-1.5 px-1 text-[12px] leading-snug text-missed-ink">
          {addressError}
        </p>
      )}
      {nameError && (
        <p id={`${id}-ne`} className="mt-1.5 px-1 text-[12px] leading-snug text-missed-ink">
          {nameError}
        </p>
      )}
    </li>
  );
}
