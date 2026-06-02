"""Fairness use cases: view/set client seed, rotate (reveal previous), verify."""

from __future__ import annotations

from app.application.dto import SeedView, VerifyResult
from app.application.ports import Clock, UnitOfWorkFactory
from app.domain.errors import FairnessError
from app.domain.fairness import SeedPair, generate_server_seed, seed_commitment, verify_commitment
from app.domain.games import get_spec


class FairnessService:
    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock) -> None:
        self._uow = uow_factory
        self._clock = clock

    async def get_seed(self, user_id: int) -> SeedView:
        async with self._uow() as uow:
            seed = await uow.fairness.get_active(user_id)
            if seed is None:
                raise FairnessError("no active seed")
            return SeedView(seed.server_seed_hash, seed.client_seed, seed.nonce)

    async def set_client_seed(self, user_id: int, client_seed: str) -> SeedView:
        client_seed = client_seed.strip()
        if not (1 <= len(client_seed) <= 64):
            raise FairnessError("client seed must be 1–64 characters")
        async with self._uow() as uow:
            seed = await uow.fairness.set_client_seed(user_id, client_seed)
            await uow.commit()
            return SeedView(seed.server_seed_hash, seed.client_seed, seed.nonce)

    async def rotate(self, user_id: int) -> SeedView:
        new_seed = generate_server_seed()
        async with self._uow() as uow:
            revealed, fresh = await uow.fairness.rotate(
                user_id, new_seed, seed_commitment(new_seed), self._clock.now()
            )
            await uow.audit.record(
                actor=f"user:{user_id}",
                action="seed_rotate",
                entity="seed",
                entity_id=str(revealed.id),
                data={"revealed_hash": revealed.server_seed_hash},
            )
            await uow.commit()
            return SeedView(
                server_seed_hash=fresh.server_seed_hash,
                client_seed=fresh.client_seed,
                nonce=fresh.nonce,
                revealed_server_seed=revealed.server_seed_hex,
            )

    def verify(
        self,
        *,
        server_seed: str,
        client_seed: str,
        nonce: int,
        game: str,
        params: dict[str, object],
    ) -> VerifyResult:
        """Pure recomputation — the same algorithm the frontend verifier runs."""
        spec = get_spec(game)
        gparams = spec.parse_params(params)
        sp = SeedPair(server_seed, seed_commitment(server_seed), client_seed, nonce)
        outcome = spec.play(gparams, sp)
        return VerifyResult(
            game=game,
            multiplier=str(outcome.multiplier),
            won=outcome.won,
            result=outcome.result,
        )

    @staticmethod
    def check_commitment(server_seed: str, commitment: str) -> bool:
        return verify_commitment(server_seed, commitment)
