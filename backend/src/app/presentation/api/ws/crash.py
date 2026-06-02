"""Crash WebSocket: streams engine ticks; relays place-bet / cash-out commands.

Server-authoritative: the client never reports its own outcome. Cash-out is routed
to the single authoritative engine (over Redis), which settles at the live
multiplier and publishes the locked result back; the UI only renders ticks.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
from decimal import Decimal, InvalidOperation
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.domain.errors import DomainError
from app.domain.money import Currency, Money
from app.infrastructure.container import Container
from app.infrastructure.logging import get_logger

router = APIRouter()
logger = get_logger("aurum.ws.crash")
CRASH_CHANNEL = "crash"
CRASH_CMD_LIST = "crash:cmd"
USDT = Currency.USDT


def _decode_user(container: Container, token: str | None) -> int | None:
    if not token:
        return None
    try:
        claims = container.tokens.decode(token)
        if claims.get("type") != "access":
            return None
        return int(claims["sub"])
    except Exception:
        return None


@router.websocket("/ws/crash")
async def crash_ws(websocket: WebSocket) -> None:
    container: Container = websocket.app.state.container
    await websocket.accept()
    user_id = _decode_user(container, websocket.query_params.get("token"))

    state: dict[str, Any] = {"round_id": None, "phase": "betting"}
    sub = container.pubsub.subscribe(CRASH_CHANNEL)

    async def pump_downstream() -> None:
        """Forward engine broadcasts to this client (user-scoped events filtered)."""
        async for raw in sub:
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if msg.get("type") in ("round_state", "tick", "round_result", "players"):
                if msg["type"] == "round_state":
                    state["round_id"] = msg.get("round_id")
                    state["phase"] = msg.get("phase")
                await websocket.send_text(raw)
            elif msg.get("type") in ("cashout", "bet_accepted") and msg.get("user_id") == user_id:
                await websocket.send_text(raw)

    async def pump_upstream() -> None:
        """Handle client commands: place_bet (betting only) and cashout."""
        while True:
            data = await websocket.receive_text()
            try:
                cmd = json.loads(data)
            except json.JSONDecodeError:
                continue
            action = cmd.get("action") or cmd.get("type")
            if user_id is None:
                await websocket.send_text(json.dumps({"type": "error", "detail": "auth required"}))
                continue
            try:
                if action == "place_bet":
                    await _place_bet(container, websocket, state, user_id, cmd)
                elif action == "cashout":
                    await _request_cashout(container, state, user_id)
            except DomainError as exc:
                await websocket.send_text(
                    json.dumps({"type": "error", "code": exc.code, "detail": exc.message})
                )

    try:
        await asyncio.gather(pump_downstream(), pump_upstream())
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.warning("crash_ws_error", error=str(exc))
    finally:
        with contextlib.suppress(Exception):
            await sub.aclose()


async def _place_bet(
    container: Container,
    websocket: WebSocket,
    state: dict[str, Any],
    user_id: int,
    cmd: dict[str, Any],
) -> None:
    if state.get("phase") != "betting" or state.get("round_id") is None:
        await websocket.send_text(json.dumps({"type": "error", "detail": "betting closed"}))
        return
    try:
        amount = Money.of(str(cmd["amount"]), USDT)
        auto = Decimal(str(cmd["auto_cashout"])) if cmd.get("auto_cashout") else None
    except (KeyError, InvalidOperation):
        await websocket.send_text(json.dumps({"type": "error", "detail": "bad bet"}))
        return
    round_id = int(state["round_id"])
    await container.crash_bets.place_bet(
        round_id=round_id, user_id=user_id, amount=amount, auto_cashout=auto
    )
    await websocket.send_text(
        json.dumps(
            {
                "type": "bet_accepted",
                "user_id": user_id,
                "amount": str(amount.amount),
                "auto_cashout": str(auto) if auto else None,
            }
        )
    )


async def _request_cashout(container: Container, state: dict[str, Any], user_id: int) -> None:
    if state.get("phase") != "running" or state.get("round_id") is None:
        return
    # hand the cashout to the authoritative engine; it settles at the live multiplier
    await container.redis.rpush(  # type: ignore[misc]
        CRASH_CMD_LIST, json.dumps({"round_id": int(state["round_id"]), "user_id": user_id})
    )
