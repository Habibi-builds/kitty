//! # Kitty: a rotating savings circle (ROSCA: ajo / susu / tanda) on Soroban
//!
//! A group of members each pays a fixed `contribution` every round. Each round
//! the whole pot goes to one member, in a fixed turn order, until everyone has
//! had a turn. This contract replaces the human "collector" who would normally
//! hold the money.
//!
//! Safety features:
//! * Every member pays a **deposit** (one contribution) when they join. If they
//!   miss a payment, their deposit covers it.
//! * Each turn pays a small **fee** (set per turn at creation) into a shared
//!   **protection pool**. The pool covers misses that a deposit can't.
//! * If a miss can't be covered at all, the circle **winds down** and splits
//!   the remaining money fairly by rule.
//! * The organizer has **no** power over funds. There is no admin, withdraw or
//!   upgrade function. Money only moves through the rules below.
//!
//! One deployed contract holds many circles, each identified by a `u32` id.
//! Each circle tracks its own balance internally, so circles never mix funds.

#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token::TokenClient,
    Address, Env, Vec,
};

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/// Smallest and largest allowed number of members in a circle.
const MIN_MEMBERS: u32 = 2;
const MAX_MEMBERS: u32 = 20;

/// Highest fee allowed for a single turn: 2000 basis points = 20%.
const MAX_FEE_BPS: u32 = 2_000;

/// 10_000 basis points = 100%.
const BPS_DENOMINATOR: i128 = 10_000;

/// Ledgers close roughly every 5 seconds, so a day is about 17_280 ledgers.
const DAY_IN_LEDGERS: u32 = 17_280;
/// When an entry's remaining lifetime (TTL) drops below this, extend it...
const TTL_THRESHOLD: u32 = 7 * DAY_IN_LEDGERS;
/// ...to this many ledgers (about 30 days) from now.
const TTL_EXTEND_TO: u32 = 30 * DAY_IN_LEDGERS;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/// Every way a call can be rejected. The number is what clients see on-chain.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// No circle exists with that id.
    CircleNotFound = 1,
    /// Member list must have between 2 and 20 entries.
    InvalidMemberCount = 2,
    /// The same address appears twice in the member list.
    DuplicateMember = 3,
    /// Contribution must be greater than zero.
    InvalidContribution = 4,
    /// round_secs must be greater than zero.
    InvalidRoundSecs = 5,
    /// turn_fee_bps must have exactly one entry per member.
    FeeListLengthMismatch = 6,
    /// A turn fee is above 2000 bps (20%).
    FeeTooHigh = 7,
    /// The address is not listed as a member of this circle.
    NotMember = 8,
    /// The member has already joined.
    AlreadyJoined = 9,
    /// The member has not joined, so there is nothing to leave.
    NotJoined = 10,
    /// This action is only possible while the circle is still forming.
    NotForming = 11,
    /// This action is only possible while the circle is active.
    NotActive = 12,
    /// The member has already paid this round.
    AlreadyPaid = 13,
    /// Someone hasn't paid and the round + grace period has not ended yet.
    TooEarly = 14,
    /// An arithmetic result was too large (should never happen with sane inputs).
    Overflow = 15,
}

// ---------------------------------------------------------------------------
// Stored data
// ---------------------------------------------------------------------------

/// Keys used in contract storage.
#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    /// The id the next created circle will get (instance storage).
    NextId,
    /// The full state of one circle (persistent storage).
    Circle(u32),
}

/// The lifecycle of a circle.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    /// Waiting for every listed member to join (pay their deposit).
    Forming,
    /// Rounds are running.
    Active,
    /// Every member had their turn; all money has been paid out.
    Completed,
    /// A missed payment could not be covered; remaining money was shared out.
    WoundDown,
}

/// Everything the contract tracks about one member of one circle.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MemberState {
    pub addr: Address,
    /// Has this member joined (paid their deposit)?
    pub joined: bool,
    /// Has this member's contribution for the current round been paid?
    /// (Also set when a missed payment is covered for them.)
    pub paid_this_round: bool,
    /// Has this member had their turn (received a payout)?
    pub received: bool,
    /// What is left of their deposit. Starts at one contribution.
    pub deposit: i128,
    /// How much the protection pool covered for them that they haven't repaid yet.
    pub pool_debt: i128,
    /// How many rounds they failed to pay.
    pub missed_count: u32,
    /// Tokens they actually sent in: deposit plus contributions.
    pub total_paid_in: i128,
    /// Tokens the contract actually sent them: payout, refunds, pool share.
    pub total_received: i128,
}

/// The configuration and live state of one circle.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Circle {
    /// Who created the circle. Stored for information only; has no powers.
    pub organizer: Address,
    /// The token everyone pays in (e.g. a Stellar Asset Contract for USDC).
    pub token: Address,
    /// Amount each member pays per round (and as a deposit).
    pub contribution: i128,
    /// Length of one round in seconds.
    pub round_secs: u64,
    /// Extra seconds after a round ends before missed payments can be covered.
    pub grace_secs: u64,
    /// Fee in basis points taken from the pot on each turn, by turn index.
    pub turn_fee_bps: Vec<u32>,
    /// Members in turn order: members[0] receives in round 0, and so on.
    pub members: Vec<MemberState>,
    pub status: Status,
    /// How many members have joined so far.
    pub joined_count: u32,
    /// The current round (0-based). Equals the number of rounds settled.
    pub round: u32,
    /// Ledger timestamp when the current round started.
    pub round_start: u64,
    /// The protection pool: fees, plus any debt repaid to it.
    pub pool: i128,
    /// The circle's own record of how many tokens the contract holds for it.
    /// Always equals pool + all deposits + contributions paid this round.
    pub balance: i128,
}

/// One row of `round_status`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MemberRoundStatus {
    pub member: Address,
    /// This member's turn index (the round in which they receive).
    pub turn: u32,
    /// Have they paid the current round?
    pub paid: bool,
    /// Have they already received their payout?
    pub received: bool,
}

// ---------------------------------------------------------------------------
// Events (a bot can watch these). The circle id is always a topic so
// listeners can filter by circle.
// ---------------------------------------------------------------------------

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CircleCreated {
    #[topic]
    pub circle_id: u32,
    pub organizer: Address,
    pub token: Address,
    pub contribution: i128,
    pub member_count: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Joined {
    #[topic]
    pub circle_id: u32,
    #[topic]
    pub member: Address,
    pub deposit: i128,
    /// True if this join made the circle Active.
    pub circle_active: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Left {
    #[topic]
    pub circle_id: u32,
    #[topic]
    pub member: Address,
    pub refund: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Contributed {
    #[topic]
    pub circle_id: u32,
    #[topic]
    pub member: Address,
    pub round: u32,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShortfallCovered {
    #[topic]
    pub circle_id: u32,
    #[topic]
    pub member: Address,
    pub round: u32,
    pub from_deposit: i128,
    pub from_pool: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub circle_id: u32,
    pub round: u32,
    pub recipient: Address,
    /// Tokens actually sent to the recipient.
    pub payout: i128,
    /// Fee added to the protection pool.
    pub fee: i128,
    /// Part of the pot used to repay the recipient's pool debt.
    pub debt_repaid: i128,
    /// Part of the pot used to top the recipient's deposit back up.
    pub deposit_refilled: i128,
}

/// One per member with a non-zero amount when a circle completes or winds down.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refunded {
    #[topic]
    pub circle_id: u32,
    #[topic]
    pub member: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WoundDown {
    #[topic]
    pub circle_id: u32,
    /// The round that could not be covered.
    pub round: u32,
    /// Total tokens shared out to members.
    pub distributed: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Completed {
    #[topic]
    pub circle_id: u32,
    /// Protection pool shared among members who never missed.
    pub pool_shared: i128,
}

// ---------------------------------------------------------------------------
// The contract
// ---------------------------------------------------------------------------

#[contract]
pub struct Kitty;

#[contractimpl]
impl Kitty {
    /// Create a new circle and return its id.
    ///
    /// `members` is the turn order: members[0] receives the first pot.
    /// `turn_fee_bps[i]` is the fee charged on the pot paid out in round i.
    pub fn create_circle(
        env: Env,
        organizer: Address,
        token: Address,
        contribution: i128,
        members: Vec<Address>,
        round_secs: u64,
        grace_secs: u64,
        turn_fee_bps: Vec<u32>,
    ) -> Result<u32, Error> {
        organizer.require_auth();

        // --- validate the configuration ---
        let n = members.len();
        if n < MIN_MEMBERS || n > MAX_MEMBERS {
            return Err(Error::InvalidMemberCount);
        }
        if contribution <= 0 {
            return Err(Error::InvalidContribution);
        }
        if round_secs == 0 {
            return Err(Error::InvalidRoundSecs);
        }
        if turn_fee_bps.len() != n {
            return Err(Error::FeeListLengthMismatch);
        }
        for fee in turn_fee_bps.iter() {
            if fee > MAX_FEE_BPS {
                return Err(Error::FeeTooHigh);
            }
        }
        // No address may appear twice. (n <= 20, so a double loop is cheap.)
        for i in 0..n {
            for j in (i + 1)..n {
                if members.get_unchecked(i) == members.get_unchecked(j) {
                    return Err(Error::DuplicateMember);
                }
            }
        }
        // Make sure the pot size can't overflow later, and that fee math on it
        // can't either.
        let pot = mul(contribution, n as i128)?;
        mul(pot, BPS_DENOMINATOR)?;

        // --- build the member records ---
        let mut member_states = Vec::new(&env);
        for addr in members.iter() {
            member_states.push_back(MemberState {
                addr,
                joined: false,
                paid_this_round: false,
                received: false,
                deposit: 0,
                pool_debt: 0,
                missed_count: 0,
                total_paid_in: 0,
                total_received: 0,
            });
        }

        let circle = Circle {
            organizer: organizer.clone(),
            token: token.clone(),
            contribution,
            round_secs,
            grace_secs,
            turn_fee_bps,
            members: member_states,
            status: Status::Forming,
            joined_count: 0,
            round: 0,
            round_start: 0,
            pool: 0,
            balance: 0,
        };

        // --- assign an id (first circle gets id 1) ---
        let circle_id: u32 = env
            .storage()
            .instance()
            .get(&DataKey::NextId)
            .unwrap_or(1u32);
        let next = circle_id.checked_add(1).ok_or(Error::Overflow)?;
        env.storage().instance().set(&DataKey::NextId, &next);

        save_circle(&env, circle_id, &circle);

        CircleCreated {
            circle_id,
            organizer,
            token,
            contribution,
            member_count: n,
        }
        .publish(&env);

        Ok(circle_id)
    }

    /// Join a circle by paying a deposit of one contribution.
    /// Joining means agreeing to your turn position and its fee.
    /// When the last member joins, the circle starts (round 0 begins now).
    pub fn join(env: Env, circle_id: u32, member: Address) -> Result<(), Error> {
        member.require_auth();
        let mut c = load_circle(&env, circle_id)?;
        if c.status != Status::Forming {
            return Err(Error::NotForming);
        }
        let idx = find_member(&c, &member).ok_or(Error::NotMember)?;
        let mut m = c.members.get_unchecked(idx);
        if m.joined {
            return Err(Error::AlreadyJoined);
        }

        // Record the deposit.
        m.joined = true;
        m.deposit = c.contribution;
        m.total_paid_in = add(m.total_paid_in, c.contribution)?;
        c.members.set(idx, m);
        c.balance = add(c.balance, c.contribution)?;
        c.joined_count += 1;

        // Everyone is in: start round 0.
        let circle_active = c.joined_count == c.members.len();
        if circle_active {
            c.status = Status::Active;
            c.round = 0;
            c.round_start = env.ledger().timestamp();
        }

        save_circle(&env, circle_id, &c);

        // Move the deposit from the member to this contract.
        TokenClient::new(&env, &c.token).transfer(
            &member,
            &env.current_contract_address(),
            &c.contribution,
        );

        Joined {
            circle_id,
            member,
            deposit: c.contribution,
            circle_active,
        }
        .publish(&env);
        Ok(())
    }

    /// Leave a circle that hasn't started yet and get the full deposit back.
    /// This stops deposits from being locked forever if someone never joins.
    pub fn leave(env: Env, circle_id: u32, member: Address) -> Result<(), Error> {
        member.require_auth();
        let mut c = load_circle(&env, circle_id)?;
        if c.status != Status::Forming {
            return Err(Error::NotForming);
        }
        let idx = find_member(&c, &member).ok_or(Error::NotMember)?;
        let mut m = c.members.get_unchecked(idx);
        if !m.joined {
            return Err(Error::NotJoined);
        }

        // Undo the join. Nothing else can have happened while Forming, so the
        // refund is exactly the deposit.
        let refund = m.deposit;
        m.joined = false;
        m.deposit = 0;
        m.total_paid_in = sub(m.total_paid_in, refund)?;
        c.members.set(idx, m);
        c.balance = sub(c.balance, refund)?;
        c.joined_count -= 1;

        save_circle(&env, circle_id, &c);

        TokenClient::new(&env, &c.token).transfer(
            &env.current_contract_address(),
            &member,
            &refund,
        );

        Left {
            circle_id,
            member,
            refund,
        }
        .publish(&env);
        Ok(())
    }

    /// Pay this round's contribution. Each member can pay once per round.
    pub fn contribute(env: Env, circle_id: u32, member: Address) -> Result<(), Error> {
        member.require_auth();
        let mut c = load_circle(&env, circle_id)?;
        if c.status != Status::Active {
            return Err(Error::NotActive);
        }
        let idx = find_member(&c, &member).ok_or(Error::NotMember)?;
        let mut m = c.members.get_unchecked(idx);
        if m.paid_this_round {
            return Err(Error::AlreadyPaid);
        }

        m.paid_this_round = true;
        m.total_paid_in = add(m.total_paid_in, c.contribution)?;
        c.members.set(idx, m);
        c.balance = add(c.balance, c.contribution)?;

        save_circle(&env, circle_id, &c);

        TokenClient::new(&env, &c.token).transfer(
            &member,
            &env.current_contract_address(),
            &c.contribution,
        );

        Contributed {
            circle_id,
            member,
            round: c.round,
            amount: c.contribution,
        }
        .publish(&env);
        Ok(())
    }

    /// Close the current round and pay the pot to this round's recipient.
    ///
    /// Anyone can call this (no authorization needed). It is allowed:
    /// * immediately, if every member has paid this round, or
    /// * once `round_start + round_secs + grace_secs` has passed.
    ///
    /// Steps:
    /// 1. Cover each missed payment from the member's own deposit, then from
    ///    the protection pool. If that is not possible, wind the circle down.
    /// 2. Take the turn fee into the pool, settle the recipient's debts,
    ///    and pay them the rest.
    /// 3. Move to the next round, or finish the circle after the last one.
    pub fn settle(env: Env, circle_id: u32) -> Result<(), Error> {
        let mut c = load_circle(&env, circle_id)?;
        if c.status != Status::Active {
            return Err(Error::NotActive);
        }
        let n = c.members.len();
        let now = env.ledger().timestamp();

        // --- Gate: is settling allowed yet? ---
        let all_paid = c.members.iter().all(|m| m.paid_this_round);
        if !all_paid {
            let deadline = c
                .round_start
                .checked_add(c.round_secs)
                .and_then(|t| t.checked_add(c.grace_secs))
                .ok_or(Error::Overflow)?;
            if now < deadline {
                return Err(Error::TooEarly);
            }
        }

        // Payments to make once state is saved: (to, amount).
        let mut transfers: Vec<(Address, i128)> = Vec::new(&env);

        // --- Step 1a: can every missed payment be covered? ---
        // Each missing member uses their own deposit first; whatever is left
        // has to come from the shared pool. Check the total before touching
        // anything, so we never cover only some of the misses.
        let mut pool_needed: i128 = 0;
        for m in c.members.iter() {
            if !m.paid_this_round {
                let from_deposit = min(m.deposit, c.contribution);
                pool_needed = add(pool_needed, sub(c.contribution, from_deposit)?)?;
            }
        }

        if pool_needed > c.pool {
            // Not enough protection left. Everyone who didn't pay this round
            // counts as having missed, then the circle winds down.
            for i in 0..n {
                let mut m = c.members.get_unchecked(i);
                if !m.paid_this_round {
                    m.missed_count = m.missed_count.checked_add(1).ok_or(Error::Overflow)?;
                    c.members.set(i, m);
                }
            }
            wind_down(&env, circle_id, &mut c, &mut transfers)?;
            save_circle(&env, circle_id, &c);
            send_all(&env, &c.token, &transfers);
            return Ok(());
        }

        // --- Step 1b: cover each missed payment ---
        for i in 0..n {
            let mut m = c.members.get_unchecked(i);
            if m.paid_this_round {
                continue;
            }
            let from_deposit = min(m.deposit, c.contribution);
            let from_pool = sub(c.contribution, from_deposit)?;

            m.deposit = sub(m.deposit, from_deposit)?;
            m.pool_debt = add(m.pool_debt, from_pool)?;
            m.missed_count = m.missed_count.checked_add(1).ok_or(Error::Overflow)?;
            m.paid_this_round = true; // their share of the pot is now in place
            c.pool = sub(c.pool, from_pool)?;

            ShortfallCovered {
                circle_id,
                member: m.addr.clone(),
                round: c.round,
                from_deposit,
                from_pool,
            }
            .publish(&env);
            c.members.set(i, m);
        }
        // No tokens moved in step 1: money was only shifted between this
        // circle's own buckets (deposit/pool -> pot), so `balance` is unchanged.

        // --- Step 2: pay the recipient ---
        let r_idx = c.round;
        let mut r = c.members.get_unchecked(r_idx);

        let pot = mul(c.contribution, n as i128)?;
        let fee_bps = c.turn_fee_bps.get_unchecked(r_idx) as i128;
        let fee = mul(pot, fee_bps)? / BPS_DENOMINATOR;
        c.pool = add(c.pool, fee)?;
        let mut remaining = sub(pot, fee)?;

        // Net the recipient's debts before paying them:
        // first repay what the pool covered for them...
        let debt_repaid = min(r.pool_debt, remaining);
        r.pool_debt = sub(r.pool_debt, debt_repaid)?;
        c.pool = add(c.pool, debt_repaid)?;
        remaining = sub(remaining, debt_repaid)?;

        // ...then top their own deposit back up to one contribution.
        let deposit_gap = sub(c.contribution, r.deposit)?;
        let deposit_refilled = min(deposit_gap, remaining);
        r.deposit = add(r.deposit, deposit_refilled)?;
        remaining = sub(remaining, deposit_refilled)?;

        // Whatever is left is theirs.
        let payout = remaining;
        r.received = true;
        r.total_received = add(r.total_received, payout)?;
        c.balance = sub(c.balance, payout)?;
        let recipient = r.addr.clone();
        c.members.set(r_idx, r);
        if payout > 0 {
            transfers.push_back((recipient.clone(), payout));
        }

        Settled {
            circle_id,
            round: r_idx,
            recipient,
            payout,
            fee,
            debt_repaid,
            deposit_refilled,
        }
        .publish(&env);

        // --- Step 3: next round, or finish ---
        for i in 0..n {
            let mut m = c.members.get_unchecked(i);
            m.paid_this_round = false;
            c.members.set(i, m);
        }
        c.round += 1;
        c.round_start = now;
        if c.round == n {
            finish(&env, circle_id, &mut c, &mut transfers)?;
        }

        // Save first, then move tokens.
        save_circle(&env, circle_id, &c);
        send_all(&env, &c.token, &transfers);
        Ok(())
    }

    // ------------------------- read-only views -------------------------

    /// The full configuration and state of a circle.
    pub fn get_circle(env: Env, circle_id: u32) -> Result<Circle, Error> {
        load_circle(&env, circle_id)
    }

    /// For each member: their turn, whether they paid this round, and whether
    /// they have received their payout.
    pub fn round_status(env: Env, circle_id: u32) -> Result<Vec<MemberRoundStatus>, Error> {
        let c = load_circle(&env, circle_id)?;
        let mut out = Vec::new(&env);
        for (i, m) in c.members.iter().enumerate() {
            out.push_back(MemberRoundStatus {
                member: m.addr,
                turn: i as u32,
                paid: m.paid_this_round,
                received: m.received,
            });
        }
        Ok(out)
    }

    /// How well the members still waiting for their turn are protected,
    /// in basis points (10000 = fully covered).
    ///
    /// The risk is that members who already received stop paying.
    /// * protection  = remaining deposits of those who received + the pool
    /// * outstanding = (number who received) * contribution * (rounds left)
    pub fn coverage_bps(env: Env, circle_id: u32) -> Result<u32, Error> {
        let c = load_circle(&env, circle_id)?;
        let n = c.members.len();

        let mut received_count: i128 = 0;
        let mut protection: i128 = c.pool;
        for m in c.members.iter() {
            if m.received {
                received_count += 1;
                protection = add(protection, m.deposit)?;
            }
        }
        let rounds_left = n.saturating_sub(c.round) as i128;
        let outstanding = mul(mul(received_count, c.contribution)?, rounds_left)?;
        if outstanding == 0 {
            return Ok(10_000);
        }
        let bps = mul(protection, BPS_DENOMINATOR)? / outstanding;
        Ok(min(bps, BPS_DENOMINATOR) as u32)
    }
    // --- END OF PUBLIC INTERFACE --- (a test checks the function list above)
}

// ---------------------------------------------------------------------------
// Internal helpers (not callable from outside the contract)
// ---------------------------------------------------------------------------

/// Last round is done: settle remaining debts, refund deposits, share the pool.
fn finish(
    env: &Env,
    circle_id: u32,
    c: &mut Circle,
    transfers: &mut Vec<(Address, i128)>,
) -> Result<(), Error> {
    let n = c.members.len();
    // amounts[i] = total to send member i.
    let mut amounts: Vec<i128> = Vec::new(env);

    // 1. Anyone still owing the pool repays it from their deposit first.
    // 2. Whatever deposit is left goes back to them.
    for i in 0..n {
        let mut m = c.members.get_unchecked(i);
        let repay = min(m.pool_debt, m.deposit);
        m.pool_debt = sub(m.pool_debt, repay)?;
        m.deposit = sub(m.deposit, repay)?;
        c.pool = add(c.pool, repay)?;

        amounts.push_back(m.deposit);
        m.deposit = 0;
        c.members.set(i, m);
    }

    // 3. Split the pool equally among members who never missed a payment.
    //    If every member missed at least once, split among everyone so the
    //    pool is never stuck. Rounding dust goes to the last eligible member.
    let mut eligible_count: i128 = 0;
    let mut last_eligible: u32 = 0;
    for (i, m) in c.members.iter().enumerate() {
        if m.missed_count == 0 {
            eligible_count += 1;
            last_eligible = i as u32;
        }
    }
    let everyone = eligible_count == 0;
    if everyone {
        eligible_count = n as i128;
        last_eligible = n - 1;
    }

    let pool_shared = c.pool;
    let share = pool_shared / eligible_count;
    let dust = sub(pool_shared, mul(share, eligible_count)?)?;
    for i in 0..n {
        let m = c.members.get_unchecked(i);
        if everyone || m.missed_count == 0 {
            let mut amount = share;
            if i == last_eligible {
                amount = add(amount, dust)?;
            }
            amounts.set(i, add(amounts.get_unchecked(i), amount)?);
        }
    }
    c.pool = 0;

    pay_amounts(env, circle_id, c, &amounts, transfers)?;
    c.status = Status::Completed;

    Completed {
        circle_id,
        pool_shared,
    }
    .publish(env);
    Ok(())
}

/// A missed payment can't be covered: stop the circle and share out what is
/// left of its balance.
///
/// claim = everything a member paid in - everything they received.
/// Members who never missed are repaid first (pro-rata to their claims);
/// anything left goes pro-rata to the remaining positive claims.
fn wind_down(
    env: &Env,
    circle_id: u32,
    c: &mut Circle,
    transfers: &mut Vec<(Address, i128)>,
) -> Result<(), Error> {
    let n = c.members.len();
    let mut amounts: Vec<i128> = Vec::new(env);
    for _ in 0..n {
        amounts.push_back(0);
    }

    let mut available = c.balance;
    // Tier 1: members who never missed.
    pay_tier(c, &mut amounts, &mut available, false)?;
    // Tier 2: members who missed at least once.
    pay_tier(c, &mut amounts, &mut available, true)?;

    // Deposits and pool have now been shared out as part of the balance.
    for i in 0..n {
        let mut m = c.members.get_unchecked(i);
        m.deposit = 0;
        c.members.set(i, m);
    }
    c.pool = 0;

    let distributed = pay_amounts(env, circle_id, c, &amounts, transfers)?;
    c.status = Status::WoundDown;

    WoundDown {
        circle_id,
        round: c.round,
        distributed,
    }
    .publish(env);
    Ok(())
}

/// Share `available` among members with a positive claim in one tier.
/// `missed` picks the tier: false = never missed, true = missed at least once.
/// If there is enough, each claim is paid in full; otherwise each gets
/// available * claim / total_claims, with rounding dust to the last one.
fn pay_tier(
    c: &Circle,
    amounts: &mut Vec<i128>,
    available: &mut i128,
    missed: bool,
) -> Result<(), Error> {
    let in_tier = |m: &MemberState| (m.missed_count > 0) == missed;

    // Add up this tier's positive claims and remember the last claimant.
    let mut total_claims: i128 = 0;
    let mut last: u32 = 0;
    for (i, m) in c.members.iter().enumerate() {
        let claim = sub(m.total_paid_in, m.total_received)?;
        if in_tier(&m) && claim > 0 {
            total_claims = add(total_claims, claim)?;
            last = i as u32;
        }
    }
    if total_claims == 0 || *available <= 0 {
        return Ok(());
    }

    let pay_in_full = *available >= total_claims;
    let budget = min(*available, total_claims);
    let mut given: i128 = 0;
    for (i, m) in c.members.iter().enumerate() {
        let claim = sub(m.total_paid_in, m.total_received)?;
        if !in_tier(&m) || claim <= 0 {
            continue;
        }
        let i = i as u32;
        let amount = if pay_in_full {
            claim
        } else if i == last {
            sub(budget, given)? // the last one also takes the rounding dust
        } else {
            mul(budget, claim)? / total_claims
        };
        given = add(given, amount)?;
        amounts.set(i, add(amounts.get_unchecked(i), amount)?);
    }
    *available = sub(*available, given)?;
    Ok(())
}

/// Record payments to members in the circle's books, queue the transfers and
/// emit a Refunded event for each. Returns the total paid.
fn pay_amounts(
    env: &Env,
    circle_id: u32,
    c: &mut Circle,
    amounts: &Vec<i128>,
    transfers: &mut Vec<(Address, i128)>,
) -> Result<i128, Error> {
    let mut total: i128 = 0;
    for i in 0..c.members.len() {
        let amount = amounts.get_unchecked(i);
        if amount <= 0 {
            continue;
        }
        let mut m = c.members.get_unchecked(i);
        m.total_received = add(m.total_received, amount)?;
        c.balance = sub(c.balance, amount)?;
        total = add(total, amount)?;
        transfers.push_back((m.addr.clone(), amount));
        Refunded {
            circle_id,
            member: m.addr.clone(),
            amount,
        }
        .publish(env);
        c.members.set(i, m);
    }
    Ok(total)
}

/// Send each queued (to, amount) from this contract.
fn send_all(env: &Env, token: &Address, transfers: &Vec<(Address, i128)>) {
    let client = TokenClient::new(env, token);
    let me = env.current_contract_address();
    for (to, amount) in transfers.iter() {
        client.transfer(&me, &to, &amount);
    }
}

/// Position of `addr` in the member list, if listed.
fn find_member(c: &Circle, addr: &Address) -> Option<u32> {
    for (i, m) in c.members.iter().enumerate() {
        if m.addr == *addr {
            return Some(i as u32);
        }
    }
    None
}

fn load_circle(env: &Env, circle_id: u32) -> Result<Circle, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Circle(circle_id))
        .ok_or(Error::CircleNotFound)
}

/// Save a circle and extend the lifetime of it and of the contract instance.
fn save_circle(env: &Env, circle_id: u32, c: &Circle) {
    let key = DataKey::Circle(circle_id);
    env.storage().persistent().set(&key, c);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

// Checked i128 math: return Error::Overflow instead of wrapping or panicking.
fn add(a: i128, b: i128) -> Result<i128, Error> {
    a.checked_add(b).ok_or(Error::Overflow)
}
fn sub(a: i128, b: i128) -> Result<i128, Error> {
    a.checked_sub(b).ok_or(Error::Overflow)
}
fn mul(a: i128, b: i128) -> Result<i128, Error> {
    a.checked_mul(b).ok_or(Error::Overflow)
}
fn min(a: i128, b: i128) -> i128 {
    if a < b {
        a
    } else {
        b
    }
}

mod test;
