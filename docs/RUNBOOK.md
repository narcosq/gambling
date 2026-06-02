# AURUM — Operational Runbook

Operator-facing procedures for running AURUM in production. Concrete commands,
real `AURUM_*` flags, real alert names. Keep this next to your terminal during an
incident.

**Scope of trust:** the **PostgreSQL ledger is the only source of truth for money**
(`Σ(all account balances) == 0`). Redis is non-authoritative (sessions, rate-limit
buckets, idempotency cache, crash pub/sub). On-chain custody must equal
`−balance(hot_wallet)`. Two invariants drive almost every decision below:

1. **Conservation:** `aurum_ledger_conserved == 1`.
2. **Custody match:** `on-chain USDT held == −balance(hot_wallet)`.

If either breaks, **halt withdrawals first, investigate second.**

---

## 0. Topology & where things live

| Process | What it does | Ingress |
|---|---|---|
| `aurum-api` (3+ replicas, HPA → 10) | REST + `/ws/crash` | Traefik / Ingress, `:8000` |
| `aurum-worker` (1 replica — **singleton**) | crash engine, deposit watcher, withdrawal processor, outbox relay, reconciliation | none |
| `aurum-bot` | Telegram poller, outbox notifications | none |
| `aurum-postgres` (or managed) | the ledger | internal |
| `aurum-redis` (or managed) | sessions / buckets / idempotency / crash bus | internal |

> The **worker is a singleton by design** — the crash engine is the single
> authoritative writer of round outcomes, and the withdrawal processor must not
> run concurrently. Never scale `aurum-worker` above 1 replica. (Helm:
> `worker.replicaCount` / k8s: it has no HPA.)

Config: `deploy/k8s/02-configmap.yaml` (non-secret `AURUM_*`) +
`aurum-secrets` Secret (`deploy/k8s/03-secret.example.yaml`). Compose prod:
`docker-compose.prod.yml`. Helm: `deploy/helm/aurum`.

Health: `GET /health` (liveness), `GET /ready` (readiness — pings Redis),
`GET /metrics` (Prometheus). Admin: `POST/GET /api/admin/*` behind
`X-Admin-Token`.

---

## 1. Deploy

### Pre-deploy checklist
- [ ] CI green (ruff/mypy/pytest backend, lint/typecheck/test/build frontend, images built).
- [ ] New image tag pushed (`ghcr.io/aurum/aurum-backend:<tag>`).
- [ ] Schema change? Confirm the Alembic migration is reversible and reviewed.
- [ ] `AURUM_ALLOW_INSECURE_TELEGRAM_AUTH` is **`false`** in the target env's
      ConfigMap (it is in `02-configmap.yaml`; the dev bypass must never be on in
      staging/prod — the app force-disables it when `AURUM_ENV` ∈ {staging, prod},
      but keep the flag false anyway).
- [ ] `AURUM_TON_NETWORK` is `testnet` or `mainnet` (**not `fake`**), and
      `AURUM_HOT_WALLET_MNEMONIC` is present in the Secret (required to broadcast
      withdrawals).

### Kubernetes (manifests)
Migrations run as a **Job before** the api/worker roll:

```bash
# 1. apply config/secret changes (if any)
kubectl -n aurum apply -f deploy/k8s/02-configmap.yaml
# secrets are applied out-of-band (sealed-secrets / external-secrets / vault)

# 2. run migrations to head (idempotent; no-ops if already at head)
kubectl -n aurum delete job aurum-migrate --ignore-not-found
kubectl -n aurum apply -f deploy/k8s/20-migrate-job.yaml
kubectl -n aurum wait --for=condition=complete job/aurum-migrate --timeout=300s

# 3. roll the deployments to the new tag
kubectl -n aurum set image deployment/aurum-api  api=ghcr.io/aurum/aurum-backend:<tag>
kubectl -n aurum set image deployment/aurum-bot  bot=ghcr.io/aurum/aurum-backend:<tag>
# worker is a Deployment too (singleton):
kubectl -n aurum set image deployment/aurum-worker worker=ghcr.io/aurum/aurum-backend:<tag>

# 4. watch the rollout
kubectl -n aurum rollout status deployment/aurum-api --timeout=300s
kubectl -n aurum rollout status deployment/aurum-worker --timeout=300s
```

### Helm
```bash
helm -n aurum upgrade --install aurum deploy/helm/aurum \
  --set image.tag=<tag> \
  -f deploy/helm/aurum/values.yaml \
  --wait --timeout 10m
```
The chart runs the migrations Job as a pre-upgrade hook. The api has an HPA
(`minReplicas: 3`) and a PodDisruptionBudget (`minAvailable: 2`); the worker has
neither — it is a singleton.

### Docker Compose (prod overlay)
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env up -d --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f api worker
```

### Post-deploy verification (do every time)
```bash
# api up
curl -fsS https://$AURUM_API_DOMAIN/health
# crash engine advancing (no CrashEngineStalled)
#   -> a new round_state should appear within ~10s on /ws/crash, or check metric:
#   aurum_crash_round_started_timestamp_seconds is recent
# money invariant intact
curl -fsS -H "X-Admin-Token: $ADMIN_TOKEN" https://$AURUM_API_DOMAIN/api/admin/pnl
# worker logging reconciliation_ok (aurum_ledger_conserved == 1)
kubectl -n aurum logs deploy/aurum-worker | grep -E 'reconciliation_ok|ledger_not_conserved' | tail
```
If `aurum_ledger_conserved` is 0 after a deploy, **roll back** (next section) and
treat as a money-integrity incident.

---

## 2. Rollback

### App rollback (no schema change)
```bash
# kubectl
kubectl -n aurum rollout undo deployment/aurum-api
kubectl -n aurum rollout undo deployment/aurum-worker
kubectl -n aurum rollout undo deployment/aurum-bot
kubectl -n aurum rollout status deployment/aurum-api --timeout=300s

# helm
helm -n aurum rollback aurum   # to previous revision; add a revision number to target one
helm -n aurum history aurum
```

### Rollback WITH a schema change — order matters
Migrations are **forward-rolled in a pre-deploy Job**; rolling app code back does
**not** auto-revert the schema. Decide:

- **The new migration is additive & backward-compatible** (added a nullable
  column, a new table) → the **old app runs fine against the new schema**. Roll
  app back, leave the schema. Preferred — design migrations this way.
- **The new migration is breaking** (dropped/renamed a column the old code reads)
  → you must also downgrade:
  ```bash
  # run a one-off downgrade with the SAME image you are rolling FORWARD from,
  # i.e. the migration revision that ships the downgrade() you need:
  kubectl -n aurum run aurum-downgrade --rm -it --restart=Never \
    --image=ghcr.io/aurum/aurum-backend:<NEW-tag> \
    --env-from=... -- alembic downgrade -1
  # THEN roll the app back to <OLD-tag>.
  ```
  Migrations are authored reversible (baseline materialises full metadata;
  changes use autogenerate with a real `downgrade()`).

> Golden rule: **never roll the app back past a schema the running data depends
> on without downgrading first.** If unsure, prefer to *fix forward*.

---

## 3. Secret rotation

All secrets live in the `aurum-secrets` Secret (or your secret manager) and are
injected as `AURUM_*` env vars. **Never** put a secret in the ConfigMap.

### JWT signing key — `AURUM_JWT_SECRET`
Rotating this **invalidates all access + refresh tokens** (signed HS256). Every
user re-authenticates via the Mini App (initData → fresh JWT), which is seamless,
but in-flight WS connections drop. Rotate during a low-traffic window.

```bash
NEW=$(openssl rand -hex 32)
kubectl -n aurum patch secret aurum-secrets --type=merge \
  -p "{\"stringData\":{\"AURUM_JWT_SECRET\":\"$NEW\"}}"
kubectl -n aurum rollout restart deployment/aurum-api deployment/aurum-worker deployment/aurum-bot
```
After restart: expect a burst of `/api/auth/refresh` 401s (old refresh tokens) —
clients fall back to initData auth automatically. Sessions in Redis are keyed by
session id, not the JWT secret, so they are not orphaned; the refresh token simply
won't verify and the client re-runs initData auth.

### Telegram bot token — `AURUM_TELEGRAM_BOT_TOKEN`
Used for (a) initData HMAC verification in prod and (b) outbox notifications.
Rotating in BotFather invalidates the old token immediately, so initData
verification will reject all logins until the new token is live → rotate the
Secret and restart **in the same window**:
```bash
kubectl -n aurum patch secret aurum-secrets --type=merge \
  -p '{"stringData":{"AURUM_TELEGRAM_BOT_TOKEN":"<new-botfather-token>"}}'
kubectl -n aurum rollout restart deployment/aurum-api deployment/aurum-bot
```

### TON Center API key — `AURUM_TON_API_KEY`
Read-path only (deposit watcher polling, address resolution). Rotate the Secret,
restart `aurum-worker`. No user-facing impact; the deposit watcher just resumes
polling with the new key.

### Hot-wallet mnemonic — `AURUM_HOT_WALLET_MNEMONIC` (highest sensitivity)
This signs outbound withdrawals. **Rotating it means moving funds to a new hot
wallet** — it is a treasury operation, not a config change. Procedure:
1. **Halt withdrawals** (Section 4) — `aurum_withdrawals_enabled` must read 0.
2. Provision the new hot wallet; sweep funds from old → new on-chain.
3. Update `AURUM_HOT_WALLET_ADDRESS` (ConfigMap) **and**
   `AURUM_HOT_WALLET_MNEMONIC` (Secret). If you pin
   `AURUM_HOT_WALLET_JETTON_ADDRESS`, update it too (else it's resolved on-chain).
4. `kubectl rollout restart deployment/aurum-worker deployment/aurum-api`.
5. Send a tiny test deposit → confirm credited; send a tiny test withdrawal →
   confirm broadcast + custody-match.
6. **Re-enable withdrawals.**

### Postgres password — `AURUM_POSTGRES_PASSWORD` / `AURUM_DATABASE_URL`
The DSN in `AURUM_DATABASE_URL` carries the password. To rotate:
```bash
psql ... -c "ALTER ROLE aurum WITH PASSWORD '<new>';"
# update BOTH keys (managed-DB users update only AURUM_DATABASE_URL)
kubectl -n aurum patch secret aurum-secrets --type=merge -p '{"stringData":{
  "AURUM_POSTGRES_PASSWORD":"<new>",
  "AURUM_DATABASE_URL":"postgresql+asyncpg://aurum:<new>@aurum-postgres:5432/aurum"}}'
kubectl -n aurum rollout restart deployment/aurum-api deployment/aurum-worker deployment/aurum-bot
```
Expect brief connection errors during the restart (acceptable; api pods are
behind a PDB so not all drop at once).

---

## 4. Withdrawal circuit-breaker (kill-switch) procedure

The withdrawal processor exports `aurum_withdrawals_enabled` (gauge; `0` = OPEN =
no broadcasts). The **`WithdrawalsHalted`** alert fires when it is 0 for >2m. Use
this any time custody/conservation is in doubt, the hot wallet misbehaves, or
`HighWithdrawalFailureRate` fires.

**Effect of halting:** the processor stops broadcasting. Funds are **never lost** —
withdrawals stay in `RESERVED`/`APPROVED` (user balance already debited into
escrow) and resume when re-enabled, or are refunded if cancelled. Deposits, bets,
and the crash game are unaffected.

### How to halt
The breaker is operated by the worker. Trip it via the operator kill-switch (a
Redis flag the processor checks each loop):
```bash
# OPEN the breaker (stop broadcasting). Key name per the worker's kill-switch.
kubectl -n aurum exec deploy/aurum-redis -- \
  redis-cli SET aurum:withdrawals:enabled 0
```
If the kill-switch key is not wired in your build, the guaranteed hard stop is to
**scale the worker to 0** — this also halts the crash engine and deposit watcher,
so prefer the flag; use scale-to-zero only as a last resort and communicate the
game pause:
```bash
kubectl -n aurum scale deployment/aurum-worker --replicas=0   # LAST RESORT (halts crash + deposits too)
```

Belt-and-suspenders financial backstops that limit blast radius even if you do
nothing:
- `AURUM_WITHDRAWAL_DAILY_BUDGET` (default `50000`) — the processor stops once the
  trailing-24h on-chain spend would exceed this (logs `withdrawal_budget_reached`).
- `AURUM_WITHDRAWAL_REVIEW_THRESHOLD` (default `1000`) — withdrawals at/above this
  go to the **manual-review queue** and are not auto-broadcast.

### How to re-enable (only after the invariant is green)
```bash
# confirm conservation first
kubectl -n aurum logs deploy/aurum-worker | grep reconciliation_ok | tail -1
# then CLOSE the breaker
kubectl -n aurum exec deploy/aurum-redis -- redis-cli SET aurum:withdrawals:enabled 1
# (or scale the worker back to 1 if you used the last-resort path)
kubectl -n aurum scale deployment/aurum-worker --replicas=1
```
Verify `aurum_withdrawals_enabled == 1`, the `WithdrawalsHalted` alert resolves,
and the review queue is drained intentionally:
```bash
curl -s -H "X-Admin-Token: $ADMIN_TOKEN" https://$AURUM_API_DOMAIN/api/admin/withdrawals/review
curl -s -H "X-Admin-Token: $ADMIN_TOKEN" -X POST \
  https://$AURUM_API_DOMAIN/api/admin/withdrawals/<id>/approve
```

---

## 5. Ledger-drift response (money-integrity incident)

**Trigger:** `LedgerNotConserved` (critical, `page=true`) — `aurum_ledger_conserved
== 0`, i.e. `Σ(all ledger account balances) != 0`. Or the worker logs
`ledger_not_conserved`. Or `aurum_ledger_imbalance_usdt > 0`. This is the highest-
severity class of incident: money has apparently been created or destroyed in the
ledger.

### Immediate (first 5 minutes)
1. **HALT WITHDRAWALS** (Section 4). Non-negotiable — do this before diagnosing.
2. Read the magnitude and sign:
   ```bash
   # imbalance amount
   #   aurum_ledger_imbalance_usdt  (gauge)  -> how far from zero
   kubectl -n aurum logs deploy/aurum-worker | grep ledger_not_conserved | tail
   curl -s -H "X-Admin-Token: $ADMIN_TOKEN" https://$AURUM_API_DOMAIN/api/admin/pnl
   ```
3. Page the on-call money owner. Open an incident channel. **Do not mutate the
   ledger.** Every value movement is an immutable balanced transaction; there is
   no "fix the balance" — you post a *correcting transaction* only after RCA.

### Diagnose
- The ledger is double-entry and append-only; a true `Σ != 0` should be impossible
  by construction (every `post()` builds entries that sum to zero). So first
  suspect the **projection/cache**, not the entries:
  - The cached balance projection is updated inside the same transaction as the
    entries. The reconciliation worker asserts `cache == SUM(entries)`. If the
    cache drifted but raw entries still sum to zero, it's a cache bug, not lost
    money — recompute the projection from entries.
  ```sql
  -- recompute balances straight from the entries and compare to the cache
  -- (run read-only first; column/table names per infrastructure/db/models.py)
  SELECT account, SUM(amount) AS derived
  FROM ledger_entries GROUP BY account ORDER BY account;
  -- global conservation from raw entries:
  SELECT SUM(amount) AS total_should_be_zero FROM ledger_entries;
  ```
  - If `total_should_be_zero` is exactly 0 → entries are fine; the gauge is
    reacting to a stale/incorrect cache. Rebuild the projection, keep withdrawals
    halted until `reconciliation_ok` returns.
  - If `total_should_be_zero != 0` → a transaction was posted unbalanced (a real
    bug). Capture the offending transaction(s) by reference/idempotency key, get
    sign-off, and post an explicit **correcting transaction** that restores
    `Σ = 0` with a documented `reference`. Never edit or delete historical rows.

### Custody mismatch variant
If conservation holds (`Σ = 0`) but **on-chain custody != −balance(hot_wallet)**
(reconciliation logs the `hot_wallet` balance), the ledger is internally
consistent but reality diverged — usually a withdrawal broadcast that the ledger
recorded but the chain didn't (or vice-versa). Keep withdrawals halted; reconcile
each in-flight withdrawal's `tx_hash` against the chain; refund or finalize per
on-chain truth. The withdrawal lifecycle already refunds failed broadcasts
(`build_withdrawal_refund`) — confirm none are stuck mid-flight.

### Exit criteria
- `aurum_ledger_conserved == 1`, `aurum_ledger_imbalance_usdt == 0`.
- Custody match restored.
- A correcting transaction (if any) is posted and documented.
- Only **then** re-enable withdrawals (Section 4).

---

## 6. Backup / restore drill

Scheduled backups: `deploy/k8s/backup-cronjob.yaml` runs `pg_dump` (custom format)
at 03:15 UTC daily to the `aurum-backups` PVC, with checksums, manifest, and
14-day retention. Local/ops backups (PG + Redis): `scripts/backup.sh`.

> **The drill must be run on a schedule (recommend monthly).** A backup you have
> never restored is not a backup.

### Take an on-demand backup
```bash
# from a host with psql tools + access to the DB/Redis
BACKUP_DIR=/srv/aurum-backups RETENTION_DAYS=14 ./scripts/backup.sh
# connection comes from AURUM_DATABASE_URL / AURUM_REDIS_URL (same as the app),
# or PG*/REDIS_* overrides. Optional offsite: BACKUP_S3_URI=s3://bucket/prefix
```
Produces `<BACKUP_DIR>/<UTC-ts>/` with `postgres.dump`, `postgres.sql.gz`,
`redis.rdb.gz`, `MANIFEST.txt`, `SHA256SUMS`.

### Pull a scheduled artifact out of the cluster
```bash
# spin a debug pod that mounts the backups PVC, then copy an artifact out
kubectl -n aurum run aurum-backup-peek --rm -it --restart=Never \
  --image=postgres:16-alpine --overrides='
{"spec":{"containers":[{"name":"peek","image":"postgres:16-alpine",
 "command":["sh","-c","ls -la /backups && sleep 600"],
 "volumeMounts":[{"name":"b","mountPath":"/backups"}]}],
 "volumes":[{"name":"b","persistentVolumeClaim":{"claimName":"aurum-backups"}}]}}'
kubectl -n aurum cp aurum-backup-peek:/backups/<ts>/postgres.dump ./postgres.dump
```

### Restore drill (into a SCRATCH database — never prod)
```bash
# 1. create a scratch DB and point the restore at it
createdb -h $PGHOST -U $PGUSER aurum_restore_test
PGDATABASE=aurum_restore_test FORCE_RESTORE=yes \
  ./scripts/restore.sh /srv/aurum-backups/<ts>
# restore.sh verifies SHA256SUMS, then pg_restore --clean --single-transaction.

# 2. verify the money invariant on the restored copy
psql -h $PGHOST -U $PGUSER -d aurum_restore_test \
  -c "SELECT SUM(amount) AS total_should_be_zero FROM ledger_entries;"
# expect 0.

# 3. record RTO (time from decision -> restored & verified) and RPO (age of the
#    backup used). drop the scratch DB.
dropdb -h $PGHOST -U $PGUSER aurum_restore_test
```

### Real recovery (prod DB loss)
1. **Halt withdrawals.** Stop api/worker/bot (or scale to 0) so nothing writes.
2. Restore the latest good backup into the prod database:
   ```bash
   FORCE_RESTORE=yes ./scripts/restore.sh /path/to/<ts>     # CI/scripted
   #   interactive: ./scripts/restore.sh /path/to/<ts>  -> type the db name to confirm
   ```
   `restore.sh` **refuses to run if `AURUM_ENV=prod` unless `ALLOW_PROD_RESTORE=yes`**,
   verifies checksums, and restores atomically (`--single-transaction`).
3. `alembic upgrade head` (in case the backup predates the live schema).
4. Start api/worker/bot. **Keep withdrawals halted** until reconciliation logs
   `reconciliation_ok` and `/api/admin/pnl` looks sane.
5. Reconcile any on-chain deposits/withdrawals that landed **after** the backup's
   timestamp (RPO gap): the deposit watcher re-scans from its `lt` cursor and
   re-credits idempotently; in-flight withdrawals are reconciled against chain
   `tx_hash`. Only then re-enable withdrawals.

> Redis is **not** restored in normal recovery: sessions/buckets/idempotency are
> non-authoritative and regenerate. Restoring stale sessions/idempotency keys can
> mask or replay requests — `restore.sh` keeps Redis restore opt-in
> (`RESTORE_REDIS=yes`) for exactly this reason.

---

## 7. On-call alert mapping

Alerts are defined in `deploy/monitoring/prometheus/alerts.yml` and routed by
`deploy/monitoring/alertmanager/alertmanager.yml`: `critical` → `#aurum-incidents`
(repeat 30m) and, when `page=true`, fan out to the on-call webhook bridge
(PagerDuty/Opsgenie); everything else → `#aurum-alerts`.

| Alert | Sev | Means | First action |
|---|---|---|---|
| **`LedgerNotConserved`** | critical, **page** | `Σ accounts != 0` — money invariant broken | **§5 ledger-drift.** Halt withdrawals immediately, do not mutate the ledger, page money owner. |
| **`WithdrawalsHalted`** | critical | `aurum_withdrawals_enabled == 0` — breaker OPEN | Confirm whether intentional (§4). If not, find why the processor disabled itself; check hot wallet / chain. |
| **`HighWithdrawalFailureRate`** | warning | >20% of processed withdrawals refunded/failed (15m) | On-chain broadcast or hot-wallet problem. Consider halting withdrawals (§4); inspect `tx_hash` failures; check TON Center / `AURUM_TON_API_KEY` / hot-wallet balance. |
| **`ReconciliationStalled`** | warning | no successful reconcile in >5m | Conservation is **unverified** (not necessarily broken). Check `aurum-worker` health/logs; if the worker is down, the crash game is also frozen → escalate. |
| **`DepositWatcherStalled`** | critical | watcher loop idle >2m | Deposits aren't being credited. Check `aurum-worker` logs + TON Center reachability/`AURUM_TON_API_KEY`. Deposits are idempotent on restart — funds aren't lost, just delayed. |
| **`CrashEngineStalled`** | critical | no new round in >60s | The live game is frozen. Restart `aurum-worker` (`kubectl rollout restart deployment/aurum-worker`). It is a singleton — confirm exactly one replica becomes ready. |
| **`ApiDown`** | critical | `up{job="aurum-api"} == 0` >1m | Players can't bet/deposit/withdraw. Check api pods, `/ready` (pings Redis), DB/Redis reachability, recent deploy → consider rollback (§2). Inhibits downstream warnings. |
| **`HighErrorRate`** | critical | >5% 5xx over 5m | Inspect api logs (RFC7807 typed errors), recent deploy, DB pool exhaustion / `FOR UPDATE` contention. Roll back if it started at a deploy (§2). |

### Triage order when multiple fire
1. `LedgerNotConserved` — always first; it gates withdrawals.
2. `ApiDown` / `HighErrorRate` — restore availability (it inhibits warnings).
3. `CrashEngineStalled` / `DepositWatcherStalled` — worker singleton; one restart
   often clears both (they share the worker process).
4. `WithdrawalsHalted` / `HighWithdrawalFailureRate` — treasury/chain path.
5. `ReconciliationStalled` — usually a symptom of a down worker; resolves with #3.

### Useful one-liners
```bash
kubectl -n aurum get pods
kubectl -n aurum logs deploy/aurum-worker --tail=200
kubectl -n aurum logs deploy/aurum-api --tail=200 | grep -E '"level":"error"'
curl -s https://$AURUM_API_DOMAIN/ready
curl -s -H "X-Admin-Token: $ADMIN_TOKEN" https://$AURUM_API_DOMAIN/api/admin/pnl
# metric spot-check (against a Prometheus you can reach):
#   aurum_ledger_conserved, aurum_ledger_imbalance_usdt,
#   aurum_withdrawals_enabled, aurum_crash_round_started_timestamp_seconds
```

---

## 8. Reference — key `AURUM_*` flags operators touch

| Flag | Default | Operational meaning |
|---|---|---|
| `AURUM_ENV` | `local` | `staging`/`prod` force-disable the dev auth bypass and `reload`. |
| `AURUM_ALLOW_INSECURE_TELEGRAM_AUTH` | `true` (dev) | **Must be `false`** in prod. Accepts unsigned `dev:` initData when on. |
| `AURUM_JWT_SECRET` | dev string | Rotating invalidates all tokens (§3). |
| `AURUM_TELEGRAM_BOT_TOKEN` | dev string | initData HMAC + bot notifications (§3). |
| `AURUM_TON_NETWORK` | `fake` | **`testnet`/`mainnet` in prod.** `fake` never broadcasts. |
| `AURUM_HOT_WALLET_MNEMONIC` | empty | Required to broadcast withdrawals; treasury secret (§3). |
| `AURUM_HOT_WALLET_ADDRESS` | placeholder | The custody address; must match the mnemonic. |
| `AURUM_DEPOSIT_CONFIRMATIONS` | `12` | Confirmations before crediting a deposit. |
| `AURUM_WITHDRAWAL_CONFIRMATIONS` | `12` | Confirmations tracked for a withdrawal. |
| `AURUM_WITHDRAWAL_REVIEW_THRESHOLD` | `1000` | At/above → manual-review queue (`/api/admin/withdrawals/review`). |
| `AURUM_WITHDRAWAL_DAILY_BUDGET` | `50000` | Trailing-24h on-chain spend cap; processor stops when reached. |
| `AURUM_MIN_DEPOSIT` / `AURUM_MIN_WITHDRAWAL` / `AURUM_WITHDRAWAL_FEE` | `1`/`10`/`1` | Money limits/fees. |
| `AURUM_MIN_BET` / `AURUM_MAX_BET` | `0.10`/`1000` | Per-bet bounds (USDT). |
| `AURUM_SIGNUP_BONUS` | `100` | House-funded first-launch credit. |
| `AURUM_CRASH_TICK_MS` | `100` | Engine tick period; the load test's cadence threshold tracks this. |
| `AURUM_CRASH_BETTING_SECONDS` / `AURUM_CRASH_SETTLE_SECONDS` / `AURUM_CRASH_GROWTH_RATE` | `6`/`3`/`0.12` | Crash round timing/curve. |
| `AURUM_RATE_LIMIT_AUTH_PER_MIN` / `_BET_PER_MIN` / `_WITHDRAW_PER_MIN` | `30`/`120`/`10` | Redis token-bucket limits. 429s under load are these working. |
| `AURUM_REALITY_CHECK_MINUTES` | `60` | RG reality-check cadence. |
| `AURUM_METRICS_ENABLED` | `true` | `/metrics` exposure. |
| `AURUM_DATABASE_URL` / `AURUM_REDIS_URL` | compose defaults | Connection DSNs; the DB DSN carries the password (Secret only). |

---

## 9. Escalation

- **Money integrity** (`LedgerNotConserved`, custody mismatch, anything in §5):
  page the on-call **money owner** immediately; halt withdrawals; preserve state
  (no ledger edits).
- **Availability** (`ApiDown`, `HighErrorRate`): on-call engineer; roll back if a
  deploy-correlated.
- **Treasury/chain** (`WithdrawalsHalted`, `HighWithdrawalFailureRate`,
  `DepositWatcherStalled`): on-call engineer + wallet owner.
- Keep an incident timeline. Post-incident: write the RCA, and if a correcting
  ledger transaction was posted, record its `reference` and the sign-off.
