"""aiogram 3 bot: /start (+referral), menu, Mini App launch button, balance.

If no real bot token is configured the process idles cleanly (so ``docker compose
up`` works locally without Telegram credentials).
"""

from __future__ import annotations

import asyncio
import contextlib

from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.types import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
    WebAppInfo,
)

from app.infrastructure.config import Settings, get_settings
from app.infrastructure.logging import configure_logging, get_logger

logger = get_logger("aurum.bot")


def _menu(settings: Settings, start_param: str | None = None) -> InlineKeyboardMarkup:
    url = settings.webapp_url
    if start_param:
        url = f"{url}?startapp={start_param}"
    play = WebAppInfo(url=url)
    wallet = WebAppInfo(url=f"{settings.webapp_url}#wallet")
    fair = WebAppInfo(url=f"{settings.webapp_url}#fairness")
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="🎰 Play AURUM", web_app=play)],
            [
                InlineKeyboardButton(text="💰 Deposit", web_app=wallet),
                InlineKeyboardButton(text="🛡 Provably fair", web_app=fair),
            ],
        ]
    )


def build_dispatcher(settings: Settings) -> Dispatcher:
    dp = Dispatcher()

    @dp.message(CommandStart())
    async def start(message: Message, command: CommandObject) -> None:
        ref = command.args  # referral payload (referrer's id), if any
        name = message.from_user.first_name if message.from_user else "player"
        ref_note = "\n\nYou were invited by a friend — welcome bonus applies!" if ref else ""
        await message.answer(
            f"Welcome to *AURUM*, {name}.\n\n"
            "A provably-fair crypto casino, native to Telegram. "
            "Deposit USDT on TON, play 7 fair games, withdraw on-chain."
            f"{ref_note}",
            reply_markup=_menu(settings, ref),
        )

    @dp.message(Command("menu"))
    async def menu(message: Message) -> None:
        await message.answer("AURUM menu:", reply_markup=_menu(settings))

    @dp.message(Command("balance"))
    async def balance(message: Message) -> None:
        await message.answer(
            "Open the Mini App to see your live balance and play.",
            reply_markup=_menu(settings),
        )

    @dp.message(Command("help"))
    async def help_(message: Message) -> None:
        await message.answer(
            "AURUM is a provably-fair Telegram casino.\n"
            "• /menu — open the app\n• /balance — your balance\n"
            "Every round is verifiable: tap *Provably fair* in the app.",
            reply_markup=_menu(settings),
        )

    return dp


async def main() -> None:
    settings = get_settings()
    configure_logging(settings)
    token = settings.telegram_bot_token.get_secret_value()
    if token.startswith("123456") or ":" not in token:
        logger.warning("bot_disabled_no_token")
        with contextlib.suppress(asyncio.CancelledError):
            await asyncio.Event().wait()
        return
    bot = Bot(token=token, default=DefaultBotProperties(parse_mode="Markdown"))
    dp = build_dispatcher(settings)
    logger.info("bot_started")
    await dp.start_polling(bot)


def run() -> None:
    asyncio.run(main())


if __name__ == "__main__":
    run()
