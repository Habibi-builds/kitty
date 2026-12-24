/**
 * Development-only sample circles, used to review states that the live demo
 * circle cannot show (it has already wound down). Never used in production:
 * CircleScreen only reaches these when NODE_ENV is "development", and the
 * page labels them "Sample data".
 */
import type { CircleView, MemberView } from "./kitty";

const K = BigInt(10_000_000); // 1 KUSD
const kusd = (n: number) => BigInt(n) * K;

const ADDRS = [
  "GDIEAKK6M6RGDF7JUPHPQ3B6V7IPD5JYXXZUWBVOJXW5QSKMSUI5IZY4",
  "GBDJVM7EWOOLBOZDON4LXRPRJLNJZPR6GHA2K3QF4KHWO3XY7TSAIGI4",
  "GDG3XOMPNEAYRC3PX4USVDMQWWFMJETQL7FCKA7OPHQZJUOPT4EGL3RL",
  "GDGGMHYUUNDXNZHNLXDK4KL3XJRRL4N66YZDQLUWTLZJ74N7LQHYFJZ7",
  "GBALJLSIFUZC7QTM4Q4REGLXGDJECPNRGPCQ7VAHJ7F37TT7AZ2QNUD4",
];

function member(turn: number, m: Partial<MemberView>): MemberView {
  return {
    address: ADDRS[turn],
    turn,
    joined: true,
    paidThisRound: false,
    received: false,
    deposit: kusd(100),
    poolDebt: BigInt(0),
    missedCount: 0,
    totalPaidIn: kusd(100),
    totalReceived: BigInt(0),
    ...m,
  };
}

/** Round 3 of 5 with weekly rounds: member 1 missed round 2, member 4 hasn't paid yet. */
function activeSample(): CircleView {
  const now = Math.floor(Date.now() / 1000);
  return {
    id: 0,
    status: "Active",
    organizer: ADDRS[0],
    contribution: kusd(100),
    roundSecs: 7 * 86_400,
    graceSecs: 86_400,
    feesBps: [400, 300, 200, 100, 0],
    members: [
      member(0, { received: true, deposit: BigInt(0), missedCount: 1, totalPaidIn: kusd(200), totalReceived: kusd(480) }),
      member(1, { received: true, paidThisRound: true, totalPaidIn: kusd(400), totalReceived: kusd(485) }),
      member(2, { paidThisRound: true, totalPaidIn: kusd(400) }),
      member(3, { totalPaidIn: kusd(300) }),
      member(4, { paidThisRound: true, totalPaidIn: kusd(400) }),
    ],
    joinedCount: 5,
    round: 2,
    roundStart: now - 5 * 86_400 - 3 * 3_600,
    pool: kusd(35),
    balance: kusd(635),
    coverageBps: 2250,
    ledger: 0,
  };
}

function formingSample(): CircleView {
  const c = activeSample();
  return {
    ...c,
    status: "Forming",
    round: 0,
    roundStart: 0,
    pool: BigInt(0),
    joinedCount: 3,
    coverageBps: 10_000,
    ledger: 0,
    members: c.members.map((m, i) =>
      member(i, i < 3 ? {} : { joined: false, deposit: BigInt(0), totalPaidIn: BigInt(0) }),
    ),
  };
}

export const samples: Record<string, () => CircleView> = {
  "sample-active": activeSample,
  "sample-forming": formingSample,
};
