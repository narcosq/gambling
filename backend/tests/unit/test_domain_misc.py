"""Supplemental tests to fully cover entities, roulette, crash, fairness, money edges."""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal

import pytest

from app.domain.entities import User, UserStatus
from app.domain.errors import FairnessError, InvalidBet, InvalidMoney
from app.domain.fairness import SeedPair, byte_stream, generate_client_seed, seed_commitment
from app.domain.games import crash, get_spec, roulette
from app.domain.money import Currency, Money

SEED = "1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a"


def s(nonce: int = 0) -> SeedPair:
    return SeedPair(SEED, seed_commitment(SEED), "c", nonce)


# --- entities ---
def test_user_can_bet() -> None:
    base = User(1, 555, "neo", UserStatus.ACTIVE, datetime(2026, 1, 1, tzinfo=UTC))
    assert base.can_bet
    excluded = User(2, 556, None, UserStatus.SELF_EXCLUDED, datetime(2026, 1, 1, tzinfo=UTC))
    assert not excluded.can_bet


# --- money edges ---
def test_money_comparisons_and_abs() -> None:
    a, b = Money.of("5", Currency.USDT), Money.of("9", Currency.USDT)
    assert a < b and a <= b and b > a and b >= a
    assert abs(Money.of("-7", Currency.USDT)) == Money.of("7", Currency.USDT)
    assert a.is_positive and not a.is_negative
    assert Money.of("-1", Currency.USDT).is_negative
    assert hash(a) == hash(Money.of("5", Currency.USDT))
    assert (a == "5") is False


def test_money_unsupported_type() -> None:
    with pytest.raises(InvalidMoney):
        Money.of([1, 2], Currency.USDT)  # type: ignore[arg-type]
    with pytest.raises(InvalidMoney):
        Money.of("not-a-number", Currency.USDT)


def test_money_post_init_normalises_currency() -> None:
    m = Money(Decimal("1"), "USDT")  # type: ignore[arg-type]
    assert m.currency is Currency.USDT


# --- fairness edges ---
def test_byte_stream_negative_raises() -> None:
    with pytest.raises(FairnessError):
        byte_stream(SEED, "c", 0, -1)


def test_seed_pair_helpers() -> None:
    sp = SeedPair.issue()
    assert sp.nonce == 0
    assert sp.with_client_seed("xyz").client_seed == "xyz"
    assert sp.next_nonce().nonce == 1
    assert generate_client_seed().startswith("aurum-")


# --- crash via spec ---
def test_crash_spec_verify() -> None:
    spec = get_spec("crash")
    p = spec.parse_params({"round_id": 5})
    o = spec.play(p, s(0))
    assert Decimal(o.result["crash_point"]) >= 1
    with pytest.raises(InvalidBet):
        spec.parse_params({})


def test_get_spec_unknown() -> None:
    with pytest.raises(InvalidBet):
        get_spec("poker")


def test_crash_chain_helper() -> None:
    assert crash.chain_next_hash(SEED) == seed_commitment(SEED)


# --- roulette: every bet kind, aggregation, validation ---
@pytest.mark.parametrize(
    "kind,pocket,wins",
    [
        ("red", 1, True),
        ("red", 2, False),
        ("black", 2, True),
        ("green", 0, False),
        ("even", 2, True),
        ("even", 0, False),
        ("odd", 3, True),
        ("low", 18, True),
        ("low", 19, False),
        ("high", 19, True),
        ("d1", 12, True),
        ("d2", 13, True),
        ("d3", 36, True),
        ("c1", 1, True),
        ("c2", 2, True),
        ("c3", 3, True),
        ("c3", 0, False),
    ],
)
def test_roulette_bet_resolution(kind: str, pocket: int, wins: bool) -> None:
    if kind == "green":  # not a payout kind; check color helper instead
        assert roulette.color_of(pocket) == "green"
        return
    assert roulette._bet_wins(kind, None, pocket) is wins


def test_roulette_multi_bet_aggregation() -> None:
    params = roulette.RouletteParams(
        (roulette.Bet("red", Decimal("10")), roulette.Bet("low", Decimal("10")))
    )
    assert params.total_stake == Decimal("20")
    out = roulette.SPEC.play(params, s(0))
    assert "pocket" in out.result and len(out.result["bets"]) == 2


def test_roulette_invalid_params() -> None:
    with pytest.raises(InvalidBet):
        roulette.SPEC.parse_params({"bets": []})
    with pytest.raises(InvalidBet):
        roulette.SPEC.parse_params({"bets": [{"kind": "purple", "amount": "1"}]})
    with pytest.raises(InvalidBet):
        roulette.SPEC.parse_params({"bets": [{"kind": "red", "amount": "-1"}]})
    with pytest.raises(InvalidBet):
        roulette.SPEC.parse_params({"bets": [{"kind": "straight", "amount": "1", "number": 99}]})
    with pytest.raises(InvalidBet):
        roulette.SPEC.parse_params({"bets": "nope"})


def test_roulette_color_of() -> None:
    assert roulette.color_of(0) == "green"
    assert roulette.color_of(1) == "red"
    assert roulette.color_of(2) == "black"
