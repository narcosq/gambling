# syntax=docker/dockerfile:1
# Multi-stage build for the AURUM Mini App: build with pnpm, serve static via nginx.

FROM node:26-bookworm-slim AS builder
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .

# Vite env is baked at build time. Defaults make a clickable mock demo; override
# with --build-arg to point the Mini App at the live API.
ARG VITE_USE_MOCKS=false
ARG VITE_API_URL=http://localhost:8000
ARG VITE_WS_URL=ws://localhost:8000
ARG VITE_TONCONNECT_MANIFEST=/tonconnect-manifest.json
ENV VITE_USE_MOCKS=$VITE_USE_MOCKS \
    VITE_API_URL=$VITE_API_URL \
    VITE_WS_URL=$VITE_WS_URL \
    VITE_TONCONNECT_MANIFEST=$VITE_TONCONNECT_MANIFEST
RUN pnpm build

FROM nginx:1.27-alpine AS runtime
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
