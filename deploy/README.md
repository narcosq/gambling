# AURUM — Kubernetes deployment

Production manifests for the AURUM stack. Two equivalent paths:

| Path | Location | Use when |
| ---- | -------- | -------- |
| **Helm chart** (recommended) | [`helm/aurum/`](./helm/aurum/) | You want parameterized, multi-env, hook-driven releases. |
| **Raw manifests** (Helm-free) | [`k8s/`](./k8s/) | You want plain `kubectl apply` with no Helm dependency. |

Both deploy the same topology:

```
                          Ingress (TLS, host: app.aurum.example.com)
                          │
        /health /ready /docs /auth /games /wallet /fairness
        /social /admin /metrics /ws  ─────────────►  Service aurum-api ─► Deployment api (3+, HPA 3–10)
                          │
        everything else  ─────────────────────────►  Service aurum-web ─► Deployment web (2)

  Deployment bot     (1, Recreate)   ── Telegram long-polling
  Deployment worker  (1, Recreate)   ── crash engine + deposit/withdrawal/outbox/reconciliation loops
  Job        migrate (alembic upgrade head)  ── runs before api/worker

  Postgres 16 (StatefulSet + PVC)   ── or a managed DB
  Redis 7     (StatefulSet)         ── or a managed Redis
```

The three backend processes (`aurum-api`, `aurum-bot`, `aurum-worker`) share **one**
image (`backend/Dockerfile`, non-root uid **10001**) and differ only by `command`.
The web tier is the static nginx image (`frontend/Dockerfile`).

---

## Required secrets

Neither path stores real secret values. Create a Kubernetes Secret named
**`aurum-secrets`** in the `aurum` namespace with these keys (consumed by the
backend via `envFrom`, Pydantic prefix `AURUM_`):

| Key | Required | Notes |
| --- | -------- | ----- |
| `AURUM_JWT_SECRET` | yes | HS256 signing secret. `openssl rand -hex 32`. |
| `AURUM_TELEGRAM_BOT_TOKEN` | yes | BotFather token. Bot idles if it looks like the dev placeholder. |
| `AURUM_HOT_WALLET_MNEMONIC` | yes (for real withdrawals) | 24-word hot-wallet mnemonic. Keep in a real secret store. |
| `AURUM_TON_API_KEY` | optional | toncenter API key. May be empty for `fake`/`testnet`. |
| `AURUM_SENTRY_DSN` | optional | Error reporting. May be empty. |
| `AURUM_POSTGRES_PASSWORD` | yes (in-cluster PG) | Password the bundled Postgres initializes with. |
| `AURUM_DATABASE_URL` | yes (in-cluster PG) | Full DSN incl. password, e.g. `postgresql+asyncpg://aurum:<pw>@aurum-postgres:5432/aurum`. Lives in the Secret because it carries the password. With a managed DB you may instead set it in the ConfigMap / Helm `config.databaseUrl`. |

Create it imperatively (keeps secrets out of git):

```bash
kubectl create namespace aurum   # raw path only; Helm path: --create-namespace

PW="$(openssl rand -hex 24)"
kubectl -n aurum create secret generic aurum-secrets \
  --from-literal=AURUM_JWT_SECRET="$(openssl rand -hex 32)" \
  --from-literal=AURUM_TELEGRAM_BOT_TOKEN="<botfather-token>" \
  --from-literal=AURUM_HOT_WALLET_MNEMONIC="<24 words>" \
  --from-literal=AURUM_TON_API_KEY="" \
  --from-literal=AURUM_SENTRY_DSN="" \
  --from-literal=AURUM_POSTGRES_PASSWORD="$PW" \
  --from-literal=AURUM_DATABASE_URL="postgresql+asyncpg://aurum:$PW@aurum-postgres:5432/aurum"
```

In production, manage this Secret with **sealed-secrets / external-secrets / Vault**
rather than `kubectl create` by hand. Non-secret config (URLs, limits, TON network)
lives in the ConfigMap / Helm `values.yaml` and is safe to commit.

---

## Path A — Helm (recommended)

Prereqs: an ingress controller (e.g. ingress-nginx), and for TLS a cert-manager
`ClusterIssuer` named `letsencrypt-prod` (or change `ingress.annotations` /
`ingress.tls`). Metrics-server is required for the API HPA.

```bash
# 1. Create the Secret first (see "Required secrets" above), in the target namespace.
kubectl create namespace aurum
kubectl -n aurum create secret generic aurum-secrets --from-literal=... # as above

# 2. Install / upgrade. The pre-install/pre-upgrade hook Job runs
#    `alembic upgrade head` before api/worker roll out.
helm upgrade --install aurum ./helm/aurum \
  --namespace aurum --create-namespace \
  --set image.backend.repository=ghcr.io/aurum/aurum-backend \
  --set image.backend.tag=1.0.0 \
  --set image.web.repository=ghcr.io/aurum/aurum-web \
  --set image.web.tag=1.0.0 \
  --set ingress.host=app.aurum.example.com \
  --set-string config.webappUrl=https://app.aurum.example.com \
  --set-string config.corsOrigins=https://app.aurum.example.com

# 3. Watch rollout.
kubectl -n aurum get pods -l app.kubernetes.io/instance=aurum -w
```

`AURUM_ENV` defaults to `prod` (disables the dev Telegram-auth bypass and uvicorn
reload). Override env-specific values with `-f my-values.yaml`.

### Useful overrides

```bash
# Use a managed Postgres/Redis instead of the in-cluster ones:
--set postgres.enabled=false --set redis.enabled=false \
--set-string config.databaseUrl='postgresql+asyncpg://USER:PW@HOST:5432/aurum' \
--set-string config.redisUrl='redis://HOST:6379/0'

# Reference a differently named pre-existing Secret:
--set secret.existingSecret=my-aurum-secret

# Bootstrap a chart-managed Secret (dev/staging only — never commit real values):
--set secret.create=true --set secret.existingSecret="" \
--set-string secret.data.AURUM_JWT_SECRET=... --set-string secret.data.AURUM_TELEGRAM_BOT_TOKEN=...
```

### Validate before applying

```bash
helm lint ./helm/aurum
helm template aurum ./helm/aurum --namespace aurum | kubectl apply --dry-run=client -f -
```

### Uninstall

```bash
helm uninstall aurum -n aurum
# PVCs from the in-cluster Postgres are retained by design; delete manually if wanted:
kubectl -n aurum delete pvc -l app.kubernetes.io/component=postgres
```

---

## Path B — Raw manifests (Helm-free)

Files are numbered to encode apply order. **Apply in order** — datastores and the
migration Job must be ready before the app tiers connect.

```bash
# 1. Namespace + service account.
kubectl apply -f k8s/00-namespace.yaml
kubectl apply -f k8s/01-serviceaccount.yaml

# 2. Config. Edit k8s/02-configmap.yaml first (URLs, TON network, CORS).
kubectl apply -f k8s/02-configmap.yaml

# 3. Secret. DO NOT apply 03-secret.example.yaml with placeholder values — create
#    the real Secret imperatively (see "Required secrets"), OR copy the example to
#    a private file, fill it in, and apply that.
kubectl -n aurum create secret generic aurum-secrets --from-literal=...   # preferred

# 4. Datastores (skip if using managed PG/Redis — then point the URLs at them).
kubectl apply -f k8s/10-postgres.yaml
kubectl apply -f k8s/11-redis.yaml
kubectl -n aurum rollout status statefulset/aurum-postgres
kubectl -n aurum rollout status statefulset/aurum-redis

# 5. Run migrations and wait for completion.
kubectl apply -f k8s/20-migrate-job.yaml
kubectl -n aurum wait --for=condition=complete job/aurum-migrate --timeout=180s

# 6. App tiers.
kubectl apply -f k8s/30-api.yaml
kubectl apply -f k8s/31-bot.yaml
kubectl apply -f k8s/32-worker.yaml
kubectl apply -f k8s/33-web.yaml

# 7. Ingress (edit host + issuer in 40-ingress.yaml first).
kubectl apply -f k8s/40-ingress.yaml
```

Or apply the whole directory at once (after the Secret exists) — `kubectl` orders
by filename, and the app pods simply retry until Postgres/Redis and migrations are
ready:

```bash
kubectl apply -f k8s/
```

### Apply-order summary

| # | File | Resource | Depends on |
| - | ---- | -------- | ---------- |
| 00 | `00-namespace.yaml` | Namespace | — |
| 01 | `01-serviceaccount.yaml` | ServiceAccount | namespace |
| 02 | `02-configmap.yaml` | ConfigMap | namespace |
| 03 | `aurum-secrets` (imperative / `03-secret.example.yaml`) | Secret | namespace |
| 10 | `10-postgres.yaml` | StatefulSet + Service | secret (password) |
| 11 | `11-redis.yaml` | StatefulSet + Service | namespace |
| 20 | `20-migrate-job.yaml` | Job | configmap, secret, postgres |
| 30 | `30-api.yaml` | Deployment + Service + HPA + PDB | migrate, postgres, redis |
| 31 | `31-bot.yaml` | Deployment | configmap, secret |
| 32 | `32-worker.yaml` | Deployment | migrate, postgres, redis |
| 33 | `33-web.yaml` | Deployment + Service + PDB | — |
| 40 | `40-ingress.yaml` | Ingress (TLS) | api + web Services |

Re-run the migration Job on each release that changes the schema:

```bash
kubectl -n aurum delete job aurum-migrate --ignore-not-found
kubectl apply -f k8s/20-migrate-job.yaml
kubectl -n aurum wait --for=condition=complete job/aurum-migrate --timeout=180s
```

---

## Health, probes, scaling

- **api** — liveness `GET /health`, readiness `GET /ready` (pings Redis), plus a
  startup probe. Behind an HPA (CPU 70% / mem 80%, 3–10 replicas) and a PDB
  (`minAvailable: 2`).
- **bot** — single replica, `Recreate` strategy (Telegram long-polling must be a
  singleton), `exec` liveness via `pgrep`.
- **worker** — single replica, `Recreate` (owns singleton loops: crash engine,
  withdrawal processor), `exec` liveness via `pgrep`.
- **web** — static nginx, HTTP liveness/readiness on `/`, PDB `minAvailable: 1`.

All backend pods run as **non-root uid 10001** with `runAsNonRoot`, dropped
capabilities, `seccompProfile: RuntimeDefault`, and resource requests/limits.

## Production notes

- Prefer a **managed Postgres + Redis**. The in-cluster StatefulSets are
  single-replica (fine for staging); for prod set `postgres.enabled=false` /
  `redis.enabled=false` (Helm) or delete `10-/11-` (raw) and point the URLs at the
  managed endpoints.
- Lock `AURUM_CORS_ORIGINS` to the real Mini App origin (no `*`) and keep
  `AURUM_ALLOW_INSECURE_TELEGRAM_AUTH=false` — it is `false` by default here and is
  auto-disabled by the app whenever `AURUM_ENV` is `staging`/`prod`.
- TLS is terminated at the Ingress. The default annotations assume cert-manager
  with a `letsencrypt-prod` `ClusterIssuer`; swap them for your issuer or a
  pre-created `aurum-tls` Secret.
- The API exposes Prometheus metrics at `/metrics` (pod annotations
  `prometheus.io/scrape` are set for scraping).
