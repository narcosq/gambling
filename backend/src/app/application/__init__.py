"""Application layer — use cases, ports (Protocols), unit of work, DTOs.

Depends on the domain only. Use cases own transaction boundaries; side effects
(notifications, chain writes) go through the outbox, never inline.
"""
