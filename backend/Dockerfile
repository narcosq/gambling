# syntax=docker/dockerfile:1
# Multi-stage build for the AURUM backend (api / bot / worker share this image).

FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS builder
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never

# Install dependencies first (cached layer), then the project.
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src ./src
COPY alembic ./alembic
COPY alembic.ini ./
RUN uv sync --frozen --no-dev

# --- runtime ---------------------------------------------------------------
FROM python:3.14-slim-bookworm AS runtime
WORKDIR /app
ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

# non-root user
RUN useradd --create-home --uid 10001 aurum
COPY --from=builder --chown=aurum:aurum /app /app
USER aurum

EXPOSE 8000
# default process is the API; bot/worker override the command in compose.
CMD ["aurum-api"]
