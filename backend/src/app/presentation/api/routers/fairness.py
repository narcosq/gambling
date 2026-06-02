"""Fairness routers: seed view/edit/rotate and the public verifier."""

from __future__ import annotations

from fastapi import APIRouter

from app.presentation.api.deps import ContainerDep, UserId
from app.presentation.api.schemas import ClientSeedReq, VerifyReq, seed_json

router = APIRouter(prefix="/api/fairness", tags=["fairness"])


@router.get("/seed")
async def get_seed(user_id: UserId, container: ContainerDep) -> dict[str, object]:
    return seed_json(await container.fairness.get_seed(user_id))


@router.post("/client-seed")
async def set_client_seed(
    req: ClientSeedReq, user_id: UserId, container: ContainerDep
) -> dict[str, object]:
    return seed_json(await container.fairness.set_client_seed(user_id, req.client_seed))


@router.post("/rotate")
async def rotate(user_id: UserId, container: ContainerDep) -> dict[str, object]:
    return seed_json(await container.fairness.rotate(user_id))


@router.post("/verify")
async def verify(req: VerifyReq, container: ContainerDep) -> dict[str, object]:
    result = container.fairness.verify(
        server_seed=req.server_seed,
        client_seed=req.client_seed,
        nonce=req.nonce,
        game=req.game,
        params=req.params,
    )
    return {
        "game": result.game,
        "multiplier": result.multiplier,
        "won": result.won,
        "result": result.result,
    }
