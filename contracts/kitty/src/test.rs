//! Host-side tests for the Kitty contract.
//!
//! Each test uses a real Stellar Asset Contract (SAC) as the test token, so
//! the token transfers behave the way they will on-chain.

#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Env, Event, Vec,
};

/// Every member and the organizer start with this many tokens.
const START: i128 = 10_000;
const ROUND: u64 = 7 * 24 * 60 * 60; // one week
const GRACE: u64 = 24 * 60 * 60; // one day

/// Everything a test needs.
struct T {
    env: Env,
    kitty: KittyClient<'static>,
    token: TokenClient<'static>,
    organizer: Address,
    members: std::vec::Vec<Address>,
}

impl T {
    /// A fresh environment with `n` funded members and a funded organizer.
    /// All authorizations are mocked (auto-approved) unless a test turns
    /// that off.
    fn new(n: usize) -> T {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_000_000);

        let admin = Address::generate(&env);
        let sac = env.register_stellar_asset_contract_v2(admin);
        let token = TokenClient::new(&env, &sac.address());
        let minter = StellarAssetClient::new(&env, &sac.address());

        let kitty_id = env.register(Kitty, ());
        let kitty = KittyClient::new(&env, &kitty_id);

        let organizer = Address::generate(&env);
        minter.mint(&organizer, &START);
        let mut members = std::vec::Vec::new();
        for _ in 0..n {
            let m = Address::generate(&env);
            minter.mint(&m, &START);
            members.push(m);
        }
        T {
            env,
            kitty,
            token,
            organizer,
            members,
        }
    }

    fn member_vec(&self) -> Vec<Address> {
        let mut v = Vec::new(&self.env);
        for m in &self.members {
            v.push_back(m.clone());
        }
        v
    }

    /// Create a circle (contribution 100) with the given fees.
    fn create(&self, fees: &[u32]) -> u32 {
        let mut f = Vec::new(&self.env);
        for x in fees {
            f.push_back(*x);
        }
        self.kitty.create_circle(
            &self.organizer,
            &self.token.address,
            &100,
            &self.member_vec(),
            &ROUND,
            &GRACE,
            &f,
        )
    }

    /// Create a circle and have every member join, so it is Active.
    fn create_active(&self, fees: &[u32]) -> u32 {
        let id = self.create(fees);
        for m in &self.members {
            self.kitty.join(&id, m);
        }
        id
    }

    /// Everyone except the members at indexes in `skip` pays this round.
    fn pay_all_except(&self, id: u32, skip: &[usize]) {
        for (i, m) in self.members.iter().enumerate() {
            if !skip.contains(&i) {
                self.kitty.contribute(&id, m);
            }
        }
    }

    /// Move the clock past the current round's deadline.
    fn pass_deadline(&self) {
        let t = self.env.ledger().timestamp();
        self.env.ledger().set_timestamp(t + ROUND + GRACE);
    }

    fn bal(&self, i: usize) -> i128 {
        self.token.balance(&self.members[i])
    }

    fn circle(&self, id: u32) -> Circle {
        self.kitty.get_circle(&id)
    }

    fn member(&self, id: u32, i: usize) -> MemberState {
        self.circle(id).members.get_unchecked(i as u32)
    }

    /// The circle's own books must match what the contract really holds, and
    /// balance = pool + deposits + contributions paid this round.
    /// (Only valid when the contract holds a single circle.)
    fn check_books(&self, id: u32) {
        let c = self.circle(id);
        assert_eq!(self.token.balance(&self.kitty.address), c.balance);
        let mut expected = c.pool;
        for m in c.members.iter() {
            expected += m.deposit;
            if m.paid_this_round {
                expected += c.contribution;
            }
        }
        assert_eq!(c.balance, expected);
    }
}

// ---------------------------------------------------------------------------
// 1. Happy path
// ---------------------------------------------------------------------------

#[test]
fn happy_path_five_members() {
    let t = T::new(5);
    // Fees: 5%, 4%, 3%, 2%, 1% of a 500 pot = 25, 20, 15, 10, 5 (75 total).
    let id = t.create(&[500, 400, 300, 200, 100]);
    assert_eq!(t.circle(id).status, Status::Forming);

    for m in &t.members {
        t.kitty.join(&id, m);
    }
    let c = t.circle(id);
    assert_eq!(c.status, Status::Active);
    assert_eq!(c.round, 0);
    assert_eq!(c.balance, 500);
    t.check_books(id);

    let expected_payouts = [475, 480, 485, 490, 495];
    for round in 0..5 {
        t.pay_all_except(id, &[]);
        // Everyone has paid, so settle works right away (no waiting).
        t.kitty.settle(&id);
        // (In the last round, total_received also includes the final refund,
        // so that round is checked through the wallet balances below.)
        if round < 4 {
            assert_eq!(t.member(id, round).total_received, expected_payouts[round]);
            t.check_books(id);
        }
    }

    let c = t.circle(id);
    assert_eq!(c.status, Status::Completed);
    assert_eq!(c.round, 5);
    assert_eq!(c.pool, 0);
    assert_eq!(c.balance, 0);
    assert_eq!(t.token.balance(&t.kitty.address), 0);

    // Each paid 600 (deposit + 5 contributions) and got back
    // payout + 100 deposit + 15 pool share (75 / 5).
    assert_eq!(t.bal(0), START - 600 + 475 + 100 + 15); // 9990
    assert_eq!(t.bal(1), START - 600 + 480 + 100 + 15); // 9995
    assert_eq!(t.bal(2), START - 600 + 485 + 100 + 15); // 10000
    assert_eq!(t.bal(3), START - 600 + 490 + 100 + 15); // 10005
    assert_eq!(t.bal(4), START - 600 + 495 + 100 + 15); // 10010
    for i in 0..5 {
        let m = t.member(id, i);
        assert!(m.received);
        assert_eq!(m.deposit, 0);
        assert_eq!(m.missed_count, 0);
    }
    assert_eq!(t.kitty.coverage_bps(&id), 10_000);
}

// ---------------------------------------------------------------------------
// 2. The demo scenario with exact numbers
// ---------------------------------------------------------------------------

#[test]
fn demo_scenario_exact_numbers() {
    let t = T::new(5);
    let id = t.create_active(&[400, 300, 200, 100, 0]);
    // Nobody has received yet, so nothing is at risk.
    assert_eq!(t.kitty.coverage_bps(&id), 10_000);

    // --- Round 1: everyone pays. Member 1 gets 500 - 20 fee = 480. ---
    t.pay_all_except(id, &[]);
    t.kitty.settle(&id);
    assert_eq!(t.member(id, 0).total_received, 480);
    assert_eq!(t.circle(id).pool, 20);
    // protection = member 1's deposit 100 + pool 20 = 120
    // outstanding = 1 received * 100 * 4 rounds left = 400  ->  3000 bps
    assert_eq!(t.kitty.coverage_bps(&id), 3000);
    t.check_books(id);

    // --- Round 2: member 1 does not pay. ---
    t.pay_all_except(id, &[0]);
    // Too early: not everyone paid and the deadline hasn't passed.
    assert_eq!(t.kitty.try_settle(&id), Err(Ok(Error::TooEarly)));
    t.pass_deadline();
    t.kitty.settle(&id);

    // The event the bot will see for the covered payment.
    let covered = ShortfallCovered {
        circle_id: id,
        member: t.members[0].clone(),
        round: 1,
        from_deposit: 100,
        from_pool: 0,
    };
    assert!(t
        .env
        .events()
        .all()
        .events()
        .contains(&covered.to_xdr(&t.env, &t.kitty.address)));

    let m1 = t.member(id, 0);
    assert_eq!(m1.deposit, 0);
    assert_eq!(m1.missed_count, 1);
    assert_eq!(m1.pool_debt, 0);
    // Member 2 gets 500 - 15 fee = 485. Pool = 20 + 15 = 35.
    assert_eq!(t.member(id, 1).total_received, 485);
    assert_eq!(t.circle(id).pool, 35);
    // protection = 0 + 100 + 35 = 135; outstanding = 2 * 100 * 3 = 600
    assert_eq!(t.kitty.coverage_bps(&id), 2250);
    t.check_books(id);

    // --- Round 3: member 1 misses again. Deposit 0, pool 35 < 100. ---
    t.pay_all_except(id, &[0]);
    t.pass_deadline();
    t.kitty.settle(&id);

    let c = t.circle(id);
    assert_eq!(c.status, Status::WoundDown);
    assert_eq!(c.balance, 0);
    assert_eq!(t.token.balance(&t.kitty.address), 0);
    assert_eq!(c.members.get_unchecked(0).missed_count, 2);

    // Balance at wind-down: 1800 in - 965 out = 835.
    // Claims: M1 200-480<0, M2 400-485<0, M3/M4/M5 400 each.
    // 835 shared pro-rata over 1200 of claims: 278, 278, and 279 (+1 dust).
    let refunds: std::vec::Vec<i128> = (0..5)
        .map(|i| {
            let m = c.members.get_unchecked(i);
            // total_received includes the payout; subtract it out for M1/M2.
            m.total_received
                - match i {
                    0 => 480,
                    1 => 485,
                    _ => 0,
                }
        })
        .collect();
    assert_eq!(refunds, std::vec![0, 0, 278, 278, 279]);

    // Final wallets.
    assert_eq!(t.bal(0), START - 200 + 480); // 10280
    assert_eq!(t.bal(1), START - 400 + 485); // 10085
    assert_eq!(t.bal(2), START - 400 + 278); // 9878
    assert_eq!(t.bal(3), START - 400 + 278); // 9878
    assert_eq!(t.bal(4), START - 400 + 279); // 9879
    let total: i128 = (0..5).map(|i| t.bal(i)).sum();
    assert_eq!(total, 5 * START); // no money created or lost

    // Nothing more can happen in a wound-down circle.
    assert_eq!(t.kitty.try_settle(&id), Err(Ok(Error::NotActive)));
    assert_eq!(
        t.kitty.try_contribute(&id, &t.members[2]),
        Err(Ok(Error::NotActive))
    );
    assert_eq!(
        t.kitty.try_join(&id, &t.members[2]),
        Err(Ok(Error::NotForming))
    );
    assert_eq!(
        t.kitty.try_leave(&id, &t.members[2]),
        Err(Ok(Error::NotForming))
    );
}

// ---------------------------------------------------------------------------
// 3. Missing before your turn: covered amounts are netted from your payout
//    (this also covers pool debt and the pool split at completion)
// ---------------------------------------------------------------------------

#[test]
fn miss_before_turn_is_netted_from_payout() {
    let t = T::new(5);
    // Round 0 has a 20% fee (100 into the pool); the rest are free.
    let id = t.create_active(&[2000, 0, 0, 0, 0]);

    // Round 0: member 4 (index 3) misses. Their deposit covers it.
    t.pay_all_except(id, &[3]);
    t.pass_deadline();
    t.kitty.settle(&id);
    assert_eq!(t.member(id, 0).total_received, 400);
    let m = t.member(id, 3);
    assert_eq!((m.deposit, m.pool_debt, m.missed_count), (0, 0, 1));
    assert_eq!(t.circle(id).pool, 100);
    t.check_books(id);

    // Round 1: index 3 misses again. Deposit is 0, so the pool covers it.
    t.pay_all_except(id, &[3]);
    t.pass_deadline();
    t.kitty.settle(&id);
    let m = t.member(id, 3);
    assert_eq!((m.deposit, m.pool_debt, m.missed_count), (0, 100, 2));
    assert_eq!(t.circle(id).pool, 0);
    assert_eq!(t.member(id, 1).total_received, 500);
    t.check_books(id);

    // Round 2: everyone pays.
    t.pay_all_except(id, &[]);
    t.kitty.settle(&id);
    t.check_books(id);

    // Round 3: index 3's turn; they pay this time. Pot 500:
    //   repay 100 pool debt, refill 100 deposit, payout 300.
    t.pay_all_except(id, &[]);
    t.kitty.settle(&id);
    let m = t.member(id, 3);
    assert_eq!(m.total_received, 300);
    assert_eq!(m.pool_debt, 0);
    assert_eq!(m.deposit, 100);
    assert_eq!(t.circle(id).pool, 100);
    t.check_books(id);

    // Round 4: everyone pays, then the circle completes.
    t.pay_all_except(id, &[]);
    t.kitty.settle(&id);
    let c = t.circle(id);
    assert_eq!(c.status, Status::Completed);
    assert_eq!(t.token.balance(&t.kitty.address), 0);

    // Pool of 100 is split among the 4 who never missed (25 each);
    // index 3 missed, so they get only their deposit back.
    assert_eq!(t.bal(0), START - 600 + 400 + 100 + 25); // 9925
    assert_eq!(t.bal(1), START - 600 + 500 + 100 + 25); // 10025
    assert_eq!(t.bal(2), START - 600 + 500 + 100 + 25); // 10025
    assert_eq!(t.bal(3), START - 400 + 300 + 100); // 10000
    assert_eq!(t.bal(4), START - 600 + 500 + 100 + 25); // 10025
}

#[test]
fn pool_dust_goes_to_last_eligible_member() {
    // 4 members, pot 400. Fees: 100 bps -> 4, 75 bps -> 3. Pool = 7.
    // 7 / 4 = 1 each, with 3 left over, so the last member gets 1 + 3 = 4.
    let t = T::new(4);
    let id = t.create_active(&[100, 75, 0, 0]);
    for _ in 0..4 {
        t.pay_all_except(id, &[]);
        t.kitty.settle(&id);
    }
    assert_eq!(t.bal(0), START - 500 + 396 + 100 + 1);
    assert_eq!(t.bal(1), START - 500 + 397 + 100 + 1);
    assert_eq!(t.bal(2), START - 500 + 400 + 100 + 1);
    assert_eq!(t.bal(3), START - 500 + 400 + 100 + 4);
    assert_eq!(t.token.balance(&t.kitty.address), 0);
}

// ---------------------------------------------------------------------------
// 4. Rejections
// ---------------------------------------------------------------------------

#[test]
fn create_circle_validation() {
    let t = T::new(3);
    let env = &t.env;
    let fees3 = Vec::from_array(env, [0u32, 0, 0]);
    let members = t.member_vec();
    let tok = &t.token.address;
    let o = &t.organizer;

    // Too few members.
    let one = Vec::from_array(env, [t.members[0].clone()]);
    let fee1 = Vec::from_array(env, [0u32]);
    assert_eq!(
        t.kitty
            .try_create_circle(o, tok, &100, &one, &ROUND, &GRACE, &fee1),
        Err(Ok(Error::InvalidMemberCount))
    );
    // Too many members (21).
    let mut many = Vec::new(env);
    let mut fees21 = Vec::new(env);
    for _ in 0..21 {
        many.push_back(Address::generate(env));
        fees21.push_back(0u32);
    }
    assert_eq!(
        t.kitty
            .try_create_circle(o, tok, &100, &many, &ROUND, &GRACE, &fees21),
        Err(Ok(Error::InvalidMemberCount))
    );
    // Duplicate member.
    let dup = Vec::from_array(
        env,
        [
            t.members[0].clone(),
            t.members[1].clone(),
            t.members[0].clone(),
        ],
    );
    assert_eq!(
        t.kitty
            .try_create_circle(o, tok, &100, &dup, &ROUND, &GRACE, &fees3),
        Err(Ok(Error::DuplicateMember))
    );
    // Contribution must be > 0.
    assert_eq!(
        t.kitty
            .try_create_circle(o, tok, &0, &members, &ROUND, &GRACE, &fees3),
        Err(Ok(Error::InvalidContribution))
    );
    assert_eq!(
        t.kitty
            .try_create_circle(o, tok, &-5, &members, &ROUND, &GRACE, &fees3),
        Err(Ok(Error::InvalidContribution))
    );
    // round_secs must be > 0.
    assert_eq!(
        t.kitty
            .try_create_circle(o, tok, &100, &members, &0, &GRACE, &fees3),
        Err(Ok(Error::InvalidRoundSecs))
    );
    // One fee per member.
    let fees2 = Vec::from_array(env, [0u32, 0]);
    assert_eq!(
        t.kitty
            .try_create_circle(o, tok, &100, &members, &ROUND, &GRACE, &fees2),
        Err(Ok(Error::FeeListLengthMismatch))
    );
    // Fee cap is 2000 bps.
    let high = Vec::from_array(env, [0u32, 2001, 0]);
    assert_eq!(
        t.kitty
            .try_create_circle(o, tok, &100, &members, &ROUND, &GRACE, &high),
        Err(Ok(Error::FeeTooHigh))
    );
    // Exactly 2000 is fine; ids count up from 1.
    let max = Vec::from_array(env, [2000u32, 2000, 2000]);
    assert_eq!(
        t.kitty
            .create_circle(o, tok, &100, &members, &ROUND, &GRACE, &max),
        1
    );
    assert_eq!(
        t.kitty
            .create_circle(o, tok, &100, &members, &ROUND, &GRACE, &max),
        2
    );
    // Unknown circle.
    assert_eq!(t.kitty.try_get_circle(&99), Err(Ok(Error::CircleNotFound)));
    assert_eq!(t.kitty.try_settle(&99), Err(Ok(Error::CircleNotFound)));
}

#[test]
fn rejects_double_join_non_member_and_early_actions() {
    let t = T::new(3);
    let id = t.create(&[0, 0, 0]);
    let stranger = Address::generate(&t.env);

    // Can't contribute or settle while Forming.
    t.kitty.join(&id, &t.members[0]);
    assert_eq!(
        t.kitty.try_contribute(&id, &t.members[0]),
        Err(Ok(Error::NotActive))
    );
    assert_eq!(t.kitty.try_settle(&id), Err(Ok(Error::NotActive)));

    // Double join.
    assert_eq!(
        t.kitty.try_join(&id, &t.members[0]),
        Err(Ok(Error::AlreadyJoined))
    );
    // Only one deposit was taken.
    assert_eq!(t.bal(0), START - 100);

    // Non-member can't join or leave.
    assert_eq!(t.kitty.try_join(&id, &stranger), Err(Ok(Error::NotMember)));
    assert_eq!(t.kitty.try_leave(&id, &stranger), Err(Ok(Error::NotMember)));

    // Finish forming; now a non-member can't contribute.
    t.kitty.join(&id, &t.members[1]);
    t.kitty.join(&id, &t.members[2]);
    assert_eq!(
        t.kitty.try_contribute(&id, &stranger),
        Err(Ok(Error::NotMember))
    );
    // Joining an Active circle is rejected.
    assert_eq!(
        t.kitty.try_join(&id, &t.members[0]),
        Err(Ok(Error::NotForming))
    );
}

#[test]
fn rejects_duplicate_contribution_and_early_settle() {
    let t = T::new(3);
    let id = t.create_active(&[0, 0, 0]);

    t.kitty.contribute(&id, &t.members[0]);
    assert_eq!(
        t.kitty.try_contribute(&id, &t.members[0]),
        Err(Ok(Error::AlreadyPaid))
    );
    assert_eq!(t.bal(0), START - 200); // deposit + one contribution only

    // Someone hasn't paid: settle is blocked until round + grace has passed.
    t.kitty.contribute(&id, &t.members[1]);
    assert_eq!(t.kitty.try_settle(&id), Err(Ok(Error::TooEarly)));
    // One second before the deadline: still too early.
    let start = t.circle(id).round_start;
    t.env.ledger().set_timestamp(start + ROUND + GRACE - 1);
    assert_eq!(t.kitty.try_settle(&id), Err(Ok(Error::TooEarly)));
    // Exactly at the deadline: allowed.
    t.env.ledger().set_timestamp(start + ROUND + GRACE);
    t.kitty.settle(&id);
    assert_eq!(t.circle(id).round, 1);

    // The round can't be paid out twice: settling again is about round 1,
    // where nobody has paid yet and the new deadline is far away.
    assert_eq!(t.kitty.try_settle(&id), Err(Ok(Error::TooEarly)));
    assert_eq!(t.member(id, 0).total_received, 300);
    assert_eq!(t.member(id, 1).total_received, 0);
}

#[test]
fn rejects_actions_on_completed_circle() {
    let t = T::new(2);
    let id = t.create_active(&[0, 0]);
    for _ in 0..2 {
        t.pay_all_except(id, &[]);
        t.kitty.settle(&id);
    }
    assert_eq!(t.circle(id).status, Status::Completed);
    assert_eq!(t.kitty.try_settle(&id), Err(Ok(Error::NotActive)));
    assert_eq!(
        t.kitty.try_contribute(&id, &t.members[0]),
        Err(Ok(Error::NotActive))
    );
    assert_eq!(
        t.kitty.try_join(&id, &t.members[0]),
        Err(Ok(Error::NotForming))
    );
    assert_eq!(
        t.kitty.try_leave(&id, &t.members[0]),
        Err(Ok(Error::NotForming))
    );
}

// ---------------------------------------------------------------------------
// leave()
// ---------------------------------------------------------------------------

#[test]
fn leave_refunds_full_deposit() {
    let t = T::new(3);
    let id = t.create(&[0, 0, 0]);

    t.kitty.join(&id, &t.members[0]);
    t.kitty.join(&id, &t.members[1]);
    assert_eq!(t.bal(0), START - 100);
    assert_eq!(t.circle(id).joined_count, 2);

    t.kitty.leave(&id, &t.members[0]);
    assert_eq!(t.bal(0), START); // full deposit back
    let c = t.circle(id);
    assert_eq!(c.joined_count, 1);
    assert_eq!(c.balance, 100);
    assert_eq!(c.status, Status::Forming);
    let m = c.members.get_unchecked(0);
    assert!(!m.joined);
    assert_eq!((m.deposit, m.total_paid_in), (0, 0));
    t.check_books(id);

    // Can't leave twice.
    assert_eq!(
        t.kitty.try_leave(&id, &t.members[0]),
        Err(Ok(Error::NotJoined))
    );
    // Never-joined member can't leave either.
    assert_eq!(
        t.kitty.try_leave(&id, &t.members[2]),
        Err(Ok(Error::NotJoined))
    );

    // Leaving doesn't prevent coming back; the circle still activates normally.
    t.kitty.join(&id, &t.members[0]);
    t.kitty.join(&id, &t.members[2]);
    assert_eq!(t.circle(id).status, Status::Active);
    t.check_books(id);
}

#[test]
fn leave_rejected_once_active() {
    let t = T::new(3);
    let id = t.create_active(&[0, 0, 0]);
    assert_eq!(
        t.kitty.try_leave(&id, &t.members[0]),
        Err(Ok(Error::NotForming))
    );
    assert_eq!(t.bal(0), START - 100); // deposit still in the circle
}

// ---------------------------------------------------------------------------
// 5. The organizer has no power over funds
// ---------------------------------------------------------------------------

#[test]
fn organizer_cannot_move_funds() {
    let t = T::new(3);
    let id = t.create(&[1000, 1000, 1000]);
    let o = t.organizer.clone();

    // The organizer isn't a member, so they can't join, leave or contribute.
    assert_eq!(t.kitty.try_join(&id, &o), Err(Ok(Error::NotMember)));
    assert_eq!(t.kitty.try_leave(&id, &o), Err(Ok(Error::NotMember)));
    for m in &t.members {
        t.kitty.join(&id, m);
    }
    assert_eq!(t.kitty.try_contribute(&id, &o), Err(Ok(Error::NotMember)));

    // settle is open to anyone, including the organizer, but it only follows
    // the rules: it can't be forced early, and it pays the recipient.
    t.kitty.contribute(&id, &t.members[0]);
    assert_eq!(t.kitty.try_settle(&id), Err(Ok(Error::TooEarly)));
    t.kitty.contribute(&id, &t.members[1]);
    t.kitty.contribute(&id, &t.members[2]);
    t.kitty.settle(&id);
    assert_eq!(t.bal(0), START - 200 + 270);

    // The organizer never gained or lost a single token.
    assert_eq!(t.token.balance(&o), START);
}

/// The contract's public functions are exactly this list. There is no
/// withdraw, admin, upgrade or other function that could move funds.
/// This reads the source of lib.rs and lists every `pub fn` inside the
/// `#[contractimpl]` block. (The interface of the built WASM was also
/// checked with `stellar contract info interface`.)
#[test]
fn public_interface_has_no_admin_or_withdraw() {
    let src = include_str!("lib.rs");
    let start = src.find("#[contractimpl]").expect("contractimpl block");
    let end = src
        .find("// --- END OF PUBLIC INTERFACE ---")
        .expect("end marker");
    let block = &src[start..end];

    let mut fns: std::vec::Vec<&str> = block
        .match_indices("pub fn ")
        .map(|(i, _)| {
            let rest = &block[i + 7..];
            &rest[..rest.find('(').unwrap()]
        })
        .collect();
    fns.sort();
    assert_eq!(
        fns,
        std::vec![
            "contribute",
            "coverage_bps",
            "create_circle",
            "get_circle",
            "join",
            "leave",
            "round_status",
            "settle",
        ]
    );
    // And only one #[contractimpl] block exists.
    assert_eq!(src.matches("#[contractimpl]").count(), 1);
}

// ---------------------------------------------------------------------------
// Authorization
// ---------------------------------------------------------------------------

#[test]
fn authorization_is_enforced() {
    let t = T::new(2);
    let id = t.create(&[0, 0]);
    // create_circle needed exactly the organizer's signature.
    // (Recorded auths are for the most recent call only.)
    t.kitty.join(&id, &t.members[0]);
    let auths = t.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, t.members[0]);

    t.kitty.join(&id, &t.members[1]);
    t.pay_all_except(id, &[]);
    // settle needs no signature from anyone.
    t.kitty.settle(&id);
    assert_eq!(t.env.auths().len(), 0);

    // Turn off automatic approval: a contribution without the member's
    // signature fails.
    t.env.set_auths(&[]);
    assert!(t.kitty.try_contribute(&id, &t.members[0]).is_err());
    assert!(t.kitty.try_create_circle(
        &t.organizer,
        &t.token.address,
        &100,
        &t.member_vec(),
        &ROUND,
        &GRACE,
        &Vec::from_array(&t.env, [0u32, 0]),
    )
    .is_err());
}

// ---------------------------------------------------------------------------
// Other behaviour
// ---------------------------------------------------------------------------

#[test]
fn circles_keep_separate_books() {
    let t = T::new(3);
    let a = t.create_active(&[0, 0, 0]);
    let b = t.create_active(&[1000, 0, 0]);
    // Two circles of 3 deposits each.
    assert_eq!(t.token.balance(&t.kitty.address), 600);

    t.pay_all_except(a, &[]);
    t.kitty.settle(&a);
    t.pay_all_except(b, &[]);
    t.kitty.settle(&b);

    let ca = t.circle(a);
    let cb = t.circle(b);
    assert_eq!((ca.pool, ca.balance), (0, 300));
    assert_eq!((cb.pool, cb.balance), (30, 330));
    assert_eq!(
        t.token.balance(&t.kitty.address),
        ca.balance + cb.balance
    );
}

#[test]
fn round_status_view() {
    let t = T::new(3);
    let id = t.create_active(&[0, 0, 0]);
    t.kitty.contribute(&id, &t.members[1]);
    let rs = t.kitty.round_status(&id);
    assert_eq!(rs.len(), 3);
    let r1 = rs.get_unchecked(1);
    assert_eq!(r1.member, t.members[1]);
    assert_eq!(r1.turn, 1);
    assert!(r1.paid);
    assert!(!r1.received);
    assert!(!rs.get_unchecked(0).paid);
}

#[test]
fn wind_down_pays_non_missers_first_then_others() {
    // 3 members, no fees.
    // Round 0: all pay, member 0 gets 300.
    // Round 1: members 0 and 2 miss; both deposits cover it. Member 1 gets 300.
    // Round 2: member 0 misses again (deposit 0, pool 0) -> wind down.
    let t = T::new(3);
    let id = t.create_active(&[0, 0, 0]);
    t.pay_all_except(id, &[]);
    t.kitty.settle(&id);
    t.pay_all_except(id, &[0, 2]);
    t.pass_deadline();
    t.kitty.settle(&id);
    t.pay_all_except(id, &[0]);
    t.pass_deadline();
    t.kitty.settle(&id);
    assert_eq!(t.circle(id).status, Status::WoundDown);
    // Left in the circle: m1's deposit 100 + round-2 contributions 200 = 300.
    // Claims (paid in - received):
    //   m0: 200 - 300 = -100  (missed twice, no claim)
    //   m1: 400 - 300 =  100  (never missed -> tier 1, paid in full)
    //   m2: 300 -   0 =  300  (missed once  -> tier 2, gets the other 200)
    assert_eq!(t.bal(0), START - 200 + 300); // 10100
    assert_eq!(t.bal(1), START - 400 + 300 + 100); // 10000
    assert_eq!(t.bal(2), START - 300 + 200); // 9900
    assert_eq!(t.token.balance(&t.kitty.address), 0);
}
