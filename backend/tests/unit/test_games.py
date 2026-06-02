"""Known-answer (shared-vector) + property tests for every game's outcome map."""

from __future__ import annotations

from decimal import Decimal
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain.fairness import SeedPair, seed_commitment
from app.domain.games import coinflip, crash, dice, get_spec, mines, plinko, roulette, slots

SEED = "1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a"
CLIENT = "aurum-player-001"


def seed(nonce: int) -> SeedPair:
    return SeedPair(SEED, seed_commitment(SEED), CLIENT, nonce)


# --- shared vectors: backend must reproduce the published expected values ---
def test_all_vectors_reproduce(vectors: dict[str, Any]) -> None:
    for case in vectors["games"]:
        spec = get_spec(case["game"])
        params = spec.parse_params(case["params"])
        outcome = spec.play(params, seed(case["nonce"]))
        exp = case["expected"]
        assert str(outcome.multiplier) == exp["multiplier"], case
        assert outcome.won == exp["won"], case
        assert outcome.result == exp["result"], case


# --- dice ---
def test_dice_multiplier_formula() -> None:
    p = dice.DiceParams(50, "over")
    # win_prob = 0.5, edge 1% → 0.99/0.5 = 1.98
    assert dice.multiplier(p) == Decimal("1.9800")
    p2 = dice.DiceParams(2, "over")  # win_prob 0.98
    assert dice.multiplier(p2) == (Decimal("0.99") / Decimal("0.98")).quantize(Decimal("0.0001"))


@given(st.integers(min_value=2, max_value=98), st.sampled_from(["over", "under"]))
def test_dice_roll_in_range(target: int, direction: str) -> None:
    o = dice.SPEC.play(dice.DiceParams(target, direction), seed(target))
    roll = Decimal(o.result["roll"])
    assert Decimal("0") <= roll <= Decimal("99.99")
    assert o.won == (roll > target if direction == "over" else roll < target)


def test_dice_invalid_params() -> None:
    from app.domain.errors import InvalidBet

    with pytest.raises(InvalidBet):
        dice.SPEC.parse_params({"target": 1, "direction": "over"})
    with pytest.raises(InvalidBet):
        dice.SPEC.parse_params({"target": 50, "direction": "sideways"})


# --- coinflip ---
def test_coinflip_multiplier() -> None:
    assert coinflip.multiplier() == Decimal("1.9800")


def test_coinflip_complementary_sides() -> None:
    # exactly one of heads/tails wins for a given seed
    h = coinflip.SPEC.play(coinflip.CoinflipParams("heads"), seed(3))
    t = coinflip.SPEC.play(coinflip.CoinflipParams("tails"), seed(3))
    assert h.won != t.won


# --- mines ---
def test_mines_layout_size() -> None:
    for m in (1, 3, 12, 24):
        pos = mines.mine_positions(seed(0), m)
        assert len(pos) == m
        assert all(0 <= i < 25 for i in pos)


def test_mines_multiplier_monotonic() -> None:
    prev = Decimal(0)
    for picks in range(0, 22):
        cur = mines.multiplier_after(picks, 3)
        assert cur >= prev
        prev = cur


def test_mines_first_pick_edge() -> None:
    # 3 mines, 1 safe pick: fair multiplier = 25/22, ×0.99
    expected = (Decimal(25) / Decimal(22) * Decimal("0.99")).quantize(Decimal("0.0001"))
    assert mines.multiplier_after(1, 3) == expected


# --- plinko ---
@pytest.mark.parametrize("rows", [8, 10, 12, 16])
@pytest.mark.parametrize("risk", ["low", "med", "high"])
def test_plinko_rtp_in_band(rows: int, risk: str) -> None:
    assert Decimal("0.95") <= plinko.rtp(rows, risk) <= Decimal("1.0")


def test_plinko_bucket_matches_path() -> None:
    o = plinko.SPEC.play(plinko.PlinkoParams(10, "med"), seed(0))
    assert o.result["bucket"] == sum(o.result["path"])
    assert len(o.result["path"]) == 10


# --- roulette ---
def test_roulette_pocket_range() -> None:
    for n in range(50):
        o = roulette.SPEC.play(
            roulette.RouletteParams((roulette.Bet("red", Decimal("1")),)), seed(n)
        )
        assert 0 <= o.result["pocket"] <= 36


def test_roulette_straight_payout() -> None:
    o = roulette.SPEC.play(roulette.RouletteParams((roulette.Bet("red", Decimal("1")),)), seed(0))
    pocket = o.result["pocket"]
    bet = roulette.RouletteParams((roulette.Bet("straight", Decimal("1"), number=pocket),))
    win = roulette.SPEC.play(bet, seed(0))
    assert win.multiplier == Decimal("36")
    assert win.won


# --- slots ---
def test_slots_grid_shape() -> None:
    o = slots.SPEC.play(slots.SlotsParams(), seed(0))
    grid = o.result["grid"]
    assert len(grid) == 5 and all(len(col) == 3 for col in grid)


def test_slots_measured_rtp_reasonable() -> None:
    n = 30000
    total = Decimal(0)
    for i in range(n):
        total += slots.SPEC.play(slots.SlotsParams(), seed(i)).multiplier
    rtp = total / n
    assert Decimal("0.85") <= rtp <= Decimal("1.05"), f"measured slots RTP={rtp}"


# --- crash ---
def test_crash_chain_and_point() -> None:
    cp = crash.compute_crash_point(SEED, 1)
    assert cp >= Decimal("1.00")
    h = crash.chain_next_hash(SEED)
    assert h == seed_commitment(SEED)


def test_crash_payout_multiplier() -> None:
    assert crash.payout_multiplier(Decimal("2.50"), Decimal("2.00")) == Decimal("2.00")
    assert crash.payout_multiplier(Decimal("1.50"), Decimal("2.00")) == Decimal("0")
