# AURUM — Traefik edge (reverse proxy + Let's Encrypt TLS)

This directory holds the [Traefik](https://traefik.io) v3 configuration that
fronts the AURUM production stack. Traefik is the **only** container that
publishes ports (`80`, `443`); it terminates TLS, obtains/renews Let's Encrypt
certificates automatically, and routes HTTPS traffic to the `api` and `web`
(nginx) services on a private Docker network.

```
                         :443 (TLS)            edge network
  Internet ──HTTPS──▶  Traefik  ──┬─ Host(api.…) /api,/ws,/health ─▶ api:8000
                         :80  ──301▶ :443       └─ Host(app.…) /            ─▶ web:80
```

## Files

| File | Type | Purpose |
| --- | --- | --- |
| `traefik.yml` | static | entryPoints (80/443), Docker + file providers, ACME resolver, logging, `/ping`. Read once at startup. |
| `dynamic/middlewares.yml` | dynamic | Security headers (HSTS, frame-deny, CSP), gzip, edge rate-limit, reusable `aurum-api-chain` / `aurum-web-chain`. Hot-reloaded. |
| `dynamic/tls.yml` | dynamic | `modern@file` TLS profile (TLS 1.2+, FS AEAD suites, strict SNI). |

Routing **rules** live as Docker labels in `../../docker-compose.prod.yml`
(the `docker` provider discovers them); cross-cutting **behaviour** lives here
in the `file` provider so it can be edited without restarting Traefik.

---

## 1. DNS setup

Create two records (or one wildcard) pointing at the public IP of the host that
runs the stack. Example using the env vars consumed by the prod compose:

| Record | Type | Value | Maps to |
| --- | --- | --- | --- |
| `app.aurum.example`  (`$AURUM_DOMAIN`)     | `A`   | `<host IPv4>` | Mini App (web) |
| `app.aurum.example`  (`$AURUM_DOMAIN`)     | `AAAA`| `<host IPv6>` | (optional) |
| `api.aurum.example`  (`$AURUM_API_DOMAIN`) | `A`   | `<host IPv4>` | API + WebSocket |
| `api.aurum.example`  (`$AURUM_API_DOMAIN`) | `AAAA`| `<host IPv6>` | (optional) |

Both hostnames must resolve **publicly** to this host before you start the
stack — Let's Encrypt's HTTP-01 challenge connects back to `http://<host>/`
to verify ownership. Wait for propagation:

```bash
dig +short app.aurum.example
dig +short api.aurum.example
```

Open inbound **TCP 80 and 443** in any firewall / security group. Port 80 is
required for the ACME HTTP-01 challenge and for the 301 → HTTPS redirect; it is
never used to serve application traffic.

---

## 2. ACME / Let's Encrypt setup

Certificate issuance is fully automatic via the `letsencrypt` resolver in
`traefik.yml` (HTTP-01 challenge over the `web` entry point). You only provide:

- **`ACME_EMAIL`** — contact address for expiry/CA notices (interpolated into
  `traefik.yml` and passed as an env var in `docker-compose.prod.yml`).
- Persistent storage — the `letsencrypt` named volume mounted at
  `/letsencrypt`. Traefik writes `acme.json` there (it creates the file with
  `0600` perms; Let's Encrypt refuses world-readable storage).

### Staging first (avoid rate limits)

Let's Encrypt's production CA enforces strict rate limits. While validating DNS
and firewall, switch to the **staging** CA by uncommenting `caServer` in
`traefik.yml`:

```yaml
certificatesResolvers:
  letsencrypt:
    acme:
      caServer: https://acme-staging-v02.api.letsencrypt.org/directory
```

Bring the stack up, confirm routing works (the browser will warn about the
staging "Fake LE" cert — that's expected), then comment `caServer` out again,
remove the staging cert so a real one is requested, and restart Traefik:

```bash
# wipe staging certs, then restart to request production certs
docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm \
  --entrypoint sh traefik -c 'rm -f /letsencrypt/acme.json'
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d traefik
```

### Verify issuance

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f traefik | grep -i acme
# then from anywhere:
curl -I https://api.aurum.example/health
```

Renewals are automatic (~30 days before expiry); no cron needed.

---

## 3. Run the production stack

From the repo root (`docker-compose.prod.yml` is an **overlay** on the base
`docker-compose.yml` — always pass both `-f` files):

```bash
cp .env.example .env        # then fill in REAL secrets + domains + ACME_EMAIL
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env up -d --build
```

Required env (the prod compose fails fast if any are missing):
`AURUM_DOMAIN`, `AURUM_API_DOMAIN`, `ACME_EMAIL`, `AURUM_JWT_SECRET`,
`AURUM_TELEGRAM_BOT_TOKEN`, `AURUM_BOT_USERNAME`, `AURUM_POSTGRES_PASSWORD`,
`AURUM_TON_NETWORK` (`testnet`|`mainnet`), `AURUM_TON_API_URL`,
`AURUM_TON_API_KEY`, `AURUM_HOT_WALLET_ADDRESS`, `AURUM_HOT_WALLET_MNEMONIC`,
`AURUM_USDT_JETTON_MASTER`.

---

## Security notes

- **No dashboard** in plain prod (`api.dashboard: false`, `api.insecure: false`).
  If you enable it, put it behind a `Host()` rule + `basicAuth`/`forwardAuth`
  middleware and the `websecure` entry point — never expose it unauthenticated.
- The `backend` Docker network is `internal: true`; Postgres/Redis have no host
  port and are unreachable from outside the host.
- `dynamic/middlewares.yml` sets HSTS (2y, preload), `frame-ancestors` limited
  to Telegram, MIME-sniff protection and a restrictive Permissions-Policy. The
  app keeps its own per-route rate limiter; the edge `aurum-ratelimit` is a
  coarse safety net.
- The Docker socket is mounted **read-only** (`/var/run/docker.sock:ro`).
- Backend runs with `AURUM_ENV=prod` and `AURUM_ALLOW_INSECURE_TELEGRAM_AUTH=false`,
  so the dev/mock Telegram auth bypass is disabled.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| `unable to obtain ACME certificate` | DNS not yet propagated, or port 80 blocked. Verify `dig` + firewall; use staging CA while testing. |
| Browser shows "Fake LE Intermediate" | Staging `caServer` still active — comment it out, delete `acme.json`, restart Traefik. |
| 404 on a valid host | Service missing `traefik.enable=true` or wrong `Host()` label; check `docker compose ... logs traefik`. |
| `acme.json` permission error | Must be `0600`. Recreate the `letsencrypt` volume and let Traefik regenerate it. |
| WebSocket disconnects | Ensure the client uses `wss://$AURUM_API_DOMAIN/ws/...`; Traefik forwards upgrades automatically over the matched router. |
