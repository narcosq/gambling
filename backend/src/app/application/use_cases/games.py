"""Game use cases — the generic bet→settle flow and the stateful mines round.

Every financial mutation here is **idempotent** (deduped at the round level by the
request idempotency key) and **concurrency-safe** (the ledger post locks the user's
account row ``FOR UPDATE`` and refuses to drive a user balance negative). Side
effects (big-win notifications) go through the outbox, never inline.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

from app.application.dto import BetResult, FairnessRef, MinesState
from app.application.ports import (
    Clock,
    GameFlags,
    RoundRow,
    SessionActivityStore,
    UnitOfWork,
    UnitOfWorkFactory,
)
from app.domain import ledger as L
from app.domain.entities import RoundStatus
from app.domain.errors import (
    GameDisabled,
    InvalidBet,
    RoundAlreadySettled,
    RoundNotFound,
)
from app.domain.fairness import SeedPair
from app.domain.games import get_spec
from app.domain.games.mines import GRID, MinesParams, mine_positions, multiplier_after
from app.domain.money import Currency, Money
from app.domain.responsible_gaming import check_bet, check_session_minutes
from app.infrastructure.config import Settings

_DAY = timedelta(days=1)


class GameService:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        settings: Settings,
        clock: Clock,
        session_activity: SessionActivityStore | None = None,
        *,
        game_flags: GameFlags | None = None,
    ) -> None:
        self._uow = uow_factory
        self._s = settings
        self._clock = clock
        self._activity = session_activity
        self._flags = game_flags
        self._cur = Currency.USDT

    # --- shared guards ------------------------------------------------------
    async def _guard_game_enabled(self, game: str) -> None:
        """Refuse new rounds for an operator-disabled game (fail-open to enabled)."""
        if self._flags is None:
            return
        if not await self._flags.is_game_enabled(game):
            raise GameDisabled(f"{game} is temporarily disabled")

    def _validate_stake(self, amount: Money) -> None:
        if amount.amount <= 0:
            raise InvalidBet("bet amount must be positive")
        if amount.amount < self._s.min_bet:
            raise InvalidBet(f"minimum bet is {self._s.min_bet}")
        if amount.amount > self._s.max_bet:
            raise InvalidBet(f"maximum bet is {self._s.max_bet}")

    async def _guard_rg(self, uow: UnitOfWork, user_id: int, stake: Money) -> None:
        now = self._clock.now()
        limits = await uow.rg.get_limits(user_id)
        totals = await uow.ledger.daily_totals(user_id, now - _DAY, self._cur)
        check_bet(limits, totals, stake, now)
        # Session-time limit: block once continuous play reaches the user's cap, then
        # record this bet as activity so the session keeps tracking.
        if self._activity is not None:
            minutes = await self._activity.session_minutes(user_id, now)
            check_session_minutes(limits, minutes)
            await self._activity.touch(user_id, now)

    # --- generic instant game ----------------------------------------------
    async def play(
        self,
        *,
        user_id: int,
        game: str,
        amount: Money,
        params: dict[str, object],
        idempotency_key: str,
    ) -> BetResult:
        spec = get_spec(game)
        if game == "mines":
            raise InvalidBet("use the mines round endpoints")
        gparams = spec.parse_params(params)
        self._validate_stake(amount)

        async with self._uow() as uow:
            user = await uow.users.get(user_id)
            if user is None or not user.can_bet:
                raise InvalidBet("account cannot bet")

            existing = await uow.rounds.get_by_idempotency(idempotency_key)
            if existing is not None:
                bal = await uow.ledger.balance(L.AccountRef.user(user_id), self._cur)
                return self._round_to_result(existing, bal)

            await self._guard_game_enabled(game)
            await self._guard_rg(uow, user_id, amount)

            seed = await uow.fairness.reserve_nonce(user_id)
            sp = SeedPair(seed.server_seed_hex, seed.server_seed_hash, seed.client_seed, seed.nonce)
            outcome = spec.play(gparams, sp)
            payout = amount.scale(outcome.multiplier).to_ledger()

            ref = f"{game}:{seed.nonce}"
            await uow.ledger.post(
                L.build_bet(user_id, amount, f"bet:{idempotency_key}", reference=ref),
                lock_user=user_id,
            )
            await uow.ledger.post(
                L.build_settle(user_id, amount, payout, f"settle:{idempotency_key}", reference=ref),
                lock_user=user_id,
            )
            round_row = await uow.rounds.create(
                user_id=user_id,
                game=game,
                bet_amount=amount,
                seed_id=seed.id,
                client_seed=seed.client_seed,
                nonce=seed.nonce,
                params=dict(params),
                result=outcome.result,
                payout=payout,
                multiplier=outcome.multiplier,
                status=RoundStatus.SETTLED.value,
                server_seed_hash=seed.server_seed_hash,
                idempotency_key=idempotency_key,
            )
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="bet",
                entity="round",
                entity_id=str(round_row.id),
                data={"game": game, "stake": str(amount.amount), "payout": str(payout.amount)},
            )
            if outcome.is_win and outcome.multiplier >= Decimal("10"):
                await uow.outbox.enqueue(
                    "big_win",
                    {
                        "user_id": user_id,
                        "game": game,
                        "multiplier": str(outcome.multiplier),
                        "payout": str(payout.amount),
                    },
                )
            balance = await uow.ledger.balance(L.AccountRef.user(user_id), self._cur)
            await uow.commit()
            return self._round_to_result(round_row, balance)

    def _round_to_result(self, r: RoundRow, balance: Money) -> BetResult:
        return BetResult(
            round_id=r.id,
            game=r.game,
            result=r.result,
            bet_amount=r.bet_amount,
            payout=r.payout,
            multiplier=r.multiplier,
            won=r.payout > r.bet_amount,
            balance=balance,
            fairness=FairnessRef(r.server_seed_hash, r.client_seed, r.nonce),
        )

    # --- mines (stateful) ---------------------------------------------------
    async def mines_start(
        self, *, user_id: int, amount: Money, mines: int, idempotency_key: str
    ) -> MinesState:
        params = MinesParams(mines=mines)
        get_spec("mines").parse_params({"mines": mines})  # validate range
        self._validate_stake(amount)
        async with self._uow() as uow:
            user = await uow.users.get(user_id)
            if user is None or not user.can_bet:
                raise InvalidBet("account cannot bet")
            existing = await uow.rounds.get_by_idempotency(idempotency_key)
            if existing is not None:
                return await self._mines_state(uow, existing, user_id)
            await self._guard_game_enabled("mines")
            await self._guard_rg(uow, user_id, amount)

            seed = await uow.fairness.reserve_nonce(user_id)
            sp = SeedPair(seed.server_seed_hex, seed.server_seed_hash, seed.client_seed, seed.nonce)
            layout = sorted(mine_positions(sp, params.mines, GRID))

            await uow.ledger.post(
                L.build_bet(
                    user_id, amount, f"bet:{idempotency_key}", reference=f"mines:{seed.nonce}"
                ),
                lock_user=user_id,
            )
            round_row = await uow.rounds.create(
                user_id=user_id,
                game="mines",
                bet_amount=amount,
                seed_id=seed.id,
                client_seed=seed.client_seed,
                nonce=seed.nonce,
                params={"mines": params.mines},
                result={"mine_positions": layout, "revealed": [], "picks": 0},
                payout=Money.zero(self._cur),
                multiplier=Decimal(1),
                status=RoundStatus.OPEN.value,
                server_seed_hash=seed.server_seed_hash,
                idempotency_key=idempotency_key,
            )
            await uow.commit()
            return await self._mines_state(uow, round_row, user_id)

    async def mines_reveal(self, *, user_id: int, round_id: int, tile: int) -> MinesState:
        if not (0 <= tile < GRID):
            raise InvalidBet("tile out of range")
        async with self._uow() as uow:
            rnd = await uow.rounds.get_open(round_id, user_id)
            if rnd is None:
                raise RoundNotFound()
            if rnd.status != RoundStatus.OPEN.value:
                raise RoundAlreadySettled()
            res = dict(rnd.result)
            revealed: list[int] = list(res.get("revealed", []))
            mines_pos: list[int] = list(res.get("mine_positions", []))
            if tile in revealed:
                raise InvalidBet("tile already revealed")

            if tile in mines_pos:
                res["revealed"] = [*revealed, tile]
                res["busted"] = True
                updated = await uow.rounds.update(
                    round_id,
                    result=res,
                    payout=Money.zero(self._cur),
                    multiplier=Decimal(0),
                    status=RoundStatus.SETTLED.value,
                )
                await uow.ledger.post(
                    L.build_settle(
                        user_id,
                        rnd.bet_amount,
                        Money.zero(self._cur),
                        f"settle:mines:{round_id}",
                        reference=f"mines:{rnd.nonce}",
                    ),
                    lock_user=user_id,
                )
                await uow.audit.record(
                    actor=f"user:{user_id}",
                    action="mines_bust",
                    entity="round",
                    entity_id=str(round_id),
                    data={"tile": tile},
                )
                await uow.commit()
                return await self._mines_state(uow, updated, user_id)

            revealed.append(tile)
            res["revealed"] = revealed
            res["picks"] = len(revealed)
            mult = multiplier_after(len(revealed), len(mines_pos))
            updated = await uow.rounds.update(
                round_id,
                result=res,
                payout=Money.zero(self._cur),
                multiplier=mult,
                status=RoundStatus.OPEN.value,
            )
            await uow.commit()
            return await self._mines_state(uow, updated, user_id)

    async def mines_cashout(self, *, user_id: int, round_id: int) -> MinesState:
        async with self._uow() as uow:
            rnd = await uow.rounds.get_open(round_id, user_id)
            if rnd is None:
                raise RoundNotFound()
            if rnd.status != RoundStatus.OPEN.value:
                raise RoundAlreadySettled()
            res = dict(rnd.result)
            picks = len(res.get("revealed", []))
            mines_count = len(res.get("mine_positions", []))
            if picks == 0:
                raise InvalidBet("reveal at least one tile before cashing out")
            mult = multiplier_after(picks, mines_count)
            payout = rnd.bet_amount.scale(mult).to_ledger()
            res["cashed_out"] = True
            updated = await uow.rounds.update(
                round_id,
                result=res,
                payout=payout,
                multiplier=mult,
                status=RoundStatus.SETTLED.value,
            )
            await uow.ledger.post(
                L.build_settle(
                    user_id,
                    rnd.bet_amount,
                    payout,
                    f"settle:mines:{round_id}",
                    reference=f"mines:{rnd.nonce}",
                ),
                lock_user=user_id,
            )
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="mines_cashout",
                entity="round",
                entity_id=str(round_id),
                data={"multiplier": str(mult), "payout": str(payout.amount)},
            )
            await uow.commit()
            return await self._mines_state(uow, updated, user_id)

    async def _mines_state(self, uow: UnitOfWork, rnd: RoundRow, user_id: int) -> MinesState:
        res = rnd.result
        revealed = list(res.get("revealed", []))
        mines_pos: list[int] = list(res.get("mine_positions", []))
        picks = len(revealed)
        ended = rnd.status != RoundStatus.OPEN.value
        cur_mult = multiplier_after(picks, len(mines_pos)) if picks else Decimal(1)
        safe_left = (GRID - len(mines_pos)) - picks
        next_mult = multiplier_after(picks + 1, len(mines_pos)) if safe_left > 0 else cur_mult
        bal = await uow.ledger.balance(L.AccountRef.user(user_id), self._cur)
        return MinesState(
            round_id=rnd.id,
            revealed=revealed,
            is_mine={t: (t in mines_pos) for t in revealed},
            picks=picks,
            current_multiplier=cur_mult,
            next_multiplier=next_mult,
            bet_amount=rnd.bet_amount,
            status=rnd.status,
            mine_positions=mines_pos if ended else None,
            payout=rnd.payout if ended else None,
            balance=bal,
        )
