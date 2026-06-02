"""Typed domain error hierarchy.

The presentation layer maps these to HTTP / WS status codes (see
``presentation/api/errors.py``). Domain code raises these; it never raises bare
``ValueError`` for business-rule violations and never leaks stack traces.
"""

from __future__ import annotations


class DomainError(Exception):
    """Base class for every business-rule violation.

    ``code`` is a stable, machine-readable slug used in RFC7807 ``type`` URIs and
    by the frontend's typed-error layer. ``http_status`` is the default mapping.
    """

    code: str = "domain_error"
    http_status: int = 400

    def __init__(self, message: str | None = None) -> None:
        super().__init__(message or self.__class__.__doc__ or self.code)
        self.message = str(self)


# --- money / ledger ---------------------------------------------------------
class CurrencyMismatch(DomainError):
    """Cannot operate on amounts of different currencies."""

    code = "currency_mismatch"


class InvalidMoney(DomainError):
    """An amount was constructed from an unsupported type (e.g. float) or is malformed."""

    code = "invalid_money"


class LedgerNotBalanced(DomainError):
    """A ledger transaction's entries do not sum to zero per currency."""

    code = "ledger_not_balanced"


class InsufficientFunds(DomainError):
    """The account balance is too low for the requested debit."""

    code = "insufficient_funds"
    http_status = 402


# --- fairness ---------------------------------------------------------------
class FairnessError(DomainError):
    """Provably-fair invariant violated (bad seed, nonce, or params)."""

    code = "fairness_error"


# --- games ------------------------------------------------------------------
class InvalidBet(DomainError):
    """Bet parameters are outside the allowed range or otherwise invalid."""

    code = "invalid_bet"


class GameRoundError(DomainError):
    """An operation on a game round is illegal in its current state."""

    code = "game_round_error"


class RoundAlreadySettled(GameRoundError):
    """The round has already been settled; it cannot be mutated again."""

    code = "round_already_settled"
    http_status = 409


class RoundNotFound(GameRoundError):
    """No open round with the given identifier exists for this user."""

    code = "round_not_found"
    http_status = 404


class GameDisabled(DomainError):
    """An operator has disabled this game; new rounds are refused while it is off."""

    code = "game_disabled"
    http_status = 403


# --- wallet -----------------------------------------------------------------
class WithdrawalLimitExceeded(DomainError):
    """The requested withdrawal exceeds a configured limit."""

    code = "withdrawal_limit_exceeded"
    http_status = 409


class InvalidAddress(DomainError):
    """The supplied on-chain address is not a valid TON address."""

    code = "invalid_address"


class TwoFactorRequired(DomainError):
    """A valid two-factor (TOTP) code is required for this action but was absent."""

    code = "two_factor_required"
    http_status = 403


class TwoFactorInvalid(DomainError):
    """The supplied two-factor (TOTP) code is incorrect or expired."""

    code = "two_factor_invalid"
    http_status = 403


class TwoFactorAlreadyEnabled(DomainError):
    """Two-factor authentication is already enabled for this account."""

    code = "two_factor_already_enabled"
    http_status = 409


class TwoFactorNotEnrolled(DomainError):
    """No pending or active two-factor enrollment exists for this account."""

    code = "two_factor_not_enrolled"
    http_status = 409


class AddressNotAllowed(DomainError):
    """The withdrawal target address is not in the user's saved allow-list."""

    code = "address_not_allowed"
    http_status = 403


class AddressNotFound(DomainError):
    """No saved withdrawal address with the given id exists for this user."""

    code = "address_not_found"
    http_status = 404


# --- responsible gaming -----------------------------------------------------
class SelfExcluded(DomainError):
    """The account is self-excluded; the requested action is blocked."""

    code = "self_excluded"
    http_status = 403


class LimitReached(DomainError):
    """A responsible-gaming limit (deposit / loss / wager / session) was reached."""

    code = "limit_reached"
    http_status = 403


# --- auth / generic ---------------------------------------------------------
class AuthError(DomainError):
    """Authentication / authorization failure."""

    code = "auth_error"
    http_status = 401


class IdempotencyConflict(DomainError):
    """The same idempotency key was reused with a different request body."""

    code = "idempotency_conflict"
    http_status = 409


class TooManyRequests(DomainError):
    """Rate limit exceeded for this user/IP."""

    code = "rate_limited"
    http_status = 429
