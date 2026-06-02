"""Generate the shared provably-fair test-vector file.

These vectors are the single source of truth for backend↔frontend parity: the
backend computes them from the domain, and the frontend verifier must reproduce
the same ``expected`` values byte-for-byte (a Vitest test imports the same file).

Run:  ``uv run python scripts/gen_vectors.py``
Writes:  ``tests/data/fairness_vectors.json`` and ``../frontend/src/lib/fairnessVectors.json``
"""

from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path
from typing import Any

from app.domain.fairness import SeedPair, bits, byte_stream, crash_point, floats, seed_commitment
from app.domain.games import coinflip, dice, mines, plinko, roulette, slots

SERVER_SEED = "1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a"
CLIENT_SEED = "aurum-player-001"


def _seed(nonce: int) -> SeedPair:
    return SeedPair(
        server_seed_hex=SERVER_SEED,
        server_seed_hash=seed_commitment(SERVER_SEED),
        client_seed=CLIENT_SEED,
        nonce=nonce,
    )


def _outcome(spec: Any, params: Any, nonce: int) -> dict[str, Any]:
    o = spec.play(params, _seed(nonce))
    return {"multiplier": str(o.multiplier), "won": o.won, "result": o.result}


def build() -> dict[str, Any]:
    games: list[dict[str, Any]] = []

    for nonce, (target, direction) in enumerate([(50, "over"), (75, "under"), (10, "over")]):
        p = dice.DiceParams(target, direction)
        games.append(
            {
                "game": "dice",
                "nonce": nonce,
                "params": {"target": target, "direction": direction},
                "expected": _outcome(dice.SPEC, p, nonce),
            }
        )

    for nonce, side in enumerate(["heads", "tails"]):
        p_cf = coinflip.CoinflipParams(side)
        games.append(
            {
                "game": "coinflip",
                "nonce": nonce,
                "params": {"side": side},
                "expected": _outcome(coinflip.SPEC, p_cf, nonce),
            }
        )

    for nonce, m in enumerate([1, 3, 5, 24]):
        p_mn = mines.MinesParams(m)
        games.append(
            {
                "game": "mines",
                "nonce": nonce,
                "params": {"mines": m},
                "expected": _outcome(mines.SPEC, p_mn, nonce),
            }
        )

    for nonce, (rows, risk) in enumerate([(8, "med"), (10, "low"), (12, "high"), (16, "med")]):
        p_pl = plinko.PlinkoParams(rows, risk)
        games.append(
            {
                "game": "plinko",
                "nonce": nonce,
                "params": {"rows": rows, "risk": risk},
                "expected": _outcome(plinko.SPEC, p_pl, nonce),
            }
        )

    for nonce in range(3):
        bet = roulette.RouletteParams(
            (
                roulette.Bet("red", Decimal("10")),
                roulette.Bet("straight", Decimal("5"), number=17),
            )
        )
        games.append(
            {
                "game": "roulette",
                "nonce": nonce,
                "params": {
                    "bets": [
                        {"kind": "red", "amount": "10"},
                        {"kind": "straight", "amount": "5", "number": 17},
                    ]
                },
                "expected": _outcome(roulette.SPEC, bet, nonce),
            }
        )

    for nonce in range(3):
        games.append(
            {
                "game": "slots",
                "nonce": nonce,
                "params": {},
                "expected": _outcome(slots.SPEC, slots.SlotsParams(), nonce),
            }
        )

    return {
        "_comment": "Shared provably-fair vectors. Backend and frontend MUST agree.",
        "algorithm": {
            "hmac": "HMAC_SHA256(key=utf8(server_seed_hex), msg=utf8('{client_seed}:{nonce}:{cursor}'))",
            "byte_stream": "concat(digest(0), digest(1), ...) sliced to N bytes",
            "float": "uint32_be(stream[i*4:i*4+4]) / 2**32",
            "bit": "MSB-first within each byte of the stream",
            "crash": "h=int(HMAC(server,'crash:{id}')[:13],16); m=floor((100*2**52 - h)/(2**52 - h))/100",
        },
        "server_seed_hex": SERVER_SEED,
        "server_seed_hash": seed_commitment(SERVER_SEED),
        "client_seed": CLIENT_SEED,
        "primitives": {
            "byte_stream_nonce0_16": byte_stream(SERVER_SEED, CLIENT_SEED, 0, 16).hex(),
            "floats_nonce0_5": floats(SERVER_SEED, CLIENT_SEED, 0, 5),
            "bits_nonce0_16": bits(SERVER_SEED, CLIENT_SEED, 0, 16),
            "crash_points": {str(i): crash_point(SERVER_SEED, i) for i in range(1, 11)},
        },
        "games": games,
    }


def main() -> None:
    data = build()
    root = Path(__file__).resolve().parents[1]
    backend_out = root / "tests" / "data" / "fairness_vectors.json"
    backend_out.parent.mkdir(parents=True, exist_ok=True)
    backend_out.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")

    frontend_out = root.parent / "frontend" / "src" / "lib" / "fairnessVectors.json"
    frontend_out.parent.mkdir(parents=True, exist_ok=True)
    frontend_out.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")

    print(f"wrote {backend_out}")
    print(f"wrote {frontend_out}")


if __name__ == "__main__":
    main()
