# AURUM — load tests (k6)

Two [k6](https://k6.io) scripts that stress the two latency-critical surfaces of
the platform and turn the "sustain N concurrent players with sub-200ms ticks"
target from the README into an **enforced threshold** that fails CI on regression.

| Script | Target | What it proves |
|---|---|---|
| `rest_k6.js` | `POST /api/auth/telegram`, `POST /api/games/dice/bet`, `GET /api/me` | bet endpoint **p95 < 150ms**, idempotent replays are deterministic, error budget < 1% |
| `crash_ws_k6.js` | `/ws/crash` | tick cadence hugs `AURUM_CRASH_TICK_MS`, server-authoritative bet-ack and cashout round-trips stay bounded, rounds stay live under load |

Both use the **dev auth bypass** (`dev:<telegram_id>:<username>` initData), so they
need a backend running with `AURUM_ALLOW_INSECURE_TELEGRAM_AUTH=true` (the default
in `local`/`test`, auto-disabled in `staging`/`prod`). New users are funded by the
signup bonus (`AURUM_SIGNUP_BONUS=100`), which covers thousands of small bets.

> Do **not** point these at production. They create users and place real (ledgered)
> bets. Run against a local stack, a dedicated load/staging environment, or a
> throwaway namespace.

---

## Prerequisites

- **k6 >= 0.49** — `crash_ws_k6.js` imports `k6/experimental/websockets` and
  `k6/experimental/timers`, which ship in recent k6. Install:
  - macOS: `brew install k6`
  - Linux: `sudo apt-get install k6` (after adding the k6 apt repo) or download a
    release binary
  - Docker: `grafana/k6:latest`
- A running AURUM stack. The simplest:
  ```bash
  docker compose up --build           # api on :8000, ws on :8000, fake TON chain
  ```

---

## Running

### REST hot path (the p95<150ms gate)

```bash
k6 run \
  -e API_URL=http://localhost:8000 \
  -e VUS=100 -e DURATION=2m \
  deploy/loadtest/rest_k6.js
```

CI smoke (fast, same thresholds, lower load):

```bash
k6 run -e VUS=10 -e DURATION=30s deploy/loadtest/rest_k6.js
```

### Crash WebSocket

```bash
k6 run \
  -e WS_URL=ws://localhost:8000 \
  -e API_URL=http://localhost:8000 \
  -e VUS=200 -e DURATION=3m \
  -e TICK_MS=100 \
  deploy/loadtest/crash_ws_k6.js
```

Pass `TICK_MS` equal to the deployment's `AURUM_CRASH_TICK_MS` so the cadence
threshold tracks the real config (default 100).

### Via Docker (no local k6)

```bash
docker run --rm -i --network host \
  -v "$PWD/deploy/loadtest:/scripts" \
  grafana/k6:latest run \
  -e API_URL=http://localhost:8000 -e VUS=100 -e DURATION=2m \
  /scripts/rest_k6.js
```

(`--network host` is Linux-only; on macOS/Windows use
`-e API_URL=http://host.docker.internal:8000` and drop `--network host`.)

---

## Tunables (environment variables)

### `rest_k6.js`
| Var | Default | Meaning |
|---|---|---|
| `API_URL` | `http://localhost:8000` | REST base URL |
| `VUS` | `100` | peak virtual users |
| `DURATION` | `2m` | steady-state hold (excludes ramp) |
| `BET_AMOUNT` | `0.50` | per-bet stake (USDT, within min/max bet) |

### `crash_ws_k6.js`
| Var | Default | Meaning |
|---|---|---|
| `WS_URL` | `ws://localhost:8000` | WebSocket base URL (use `wss://` in TLS envs) |
| `API_URL` | `http://localhost:8000` | REST base URL (token issuance) |
| `VUS` | `200` | peak concurrent sockets/players |
| `DURATION` | `3m` | steady-state hold |
| `TICK_MS` | `100` | must equal `AURUM_CRASH_TICK_MS`; drives the cadence threshold |
| `SESSION_SECONDS` | `45` | how long each VU keeps a socket open (>= one full round) |
| `BET_AMOUNT` | `1.00` | per-round crash stake |
| `AUTO_CASHOUT` | `1.50` | server-side auto-cashout target for non-manual VUs |

---

## Thresholds (pass/fail criteria)

A non-zero k6 exit code on threshold breach is what makes these usable as a gate.

### `rest_k6.js`
| Threshold | Bound | Why |
|---|---|---|
| `http_req_duration{name:dice_bet}` | **p95 < 150ms**, p99 < 300ms | the primary SLO — the synchronous bet→settle path |
| `bet_req_duration_ms` | p95 < 150ms | mirror of the above on a custom trend |
| `http_req_duration{name:auth}` | p95 < 400ms | auth is heavier (first-launch signup + bonus ledger post) |
| `http_req_failed` | rate < 1% | overall error budget |
| `bet_success` | rate > 99% | bet returns 2xx or a typed 4xx (not 5xx/timeout) |
| `http_req_duration` | p95 < 250ms | overall latency sanity |

`dice_bet_replay` checks (in the body, not a hard threshold) assert the
idempotency middleware returns the **first** result for a repeated
`Idempotency-Key` — same `round_id`, no double-spend.

### `crash_ws_k6.js`
| Threshold | Bound | Why |
|---|---|---|
| `crash_tick_gap_ms` | p95 < `TICK_MS*1.8`, p99 < `TICK_MS*3` | inter-tick **cadence**: ticks arrive on schedule; a doubled gap = a dropped tick |
| `crash_bet_ack_rtt_ms` | p95 < 250ms, p99 < 500ms | `place_bet` → server `bet_accepted` echo |
| `crash_cashout_rtt_ms` | p95 < 400ms, p99 < 800ms | `cashout` → settlement frame (WS → Redis cmd → engine → Redis pub/sub → WS) |
| `crash_saw_running_phase` | rate > 95% | sessions observe a live `running` round |
| `crash_saw_round_result` | rate > 90% | sessions observe a round resolve |
| `ws_session_errors` | count == 0 | no connection / JSON / auth errors |

The cashout RTT is deliberately the strictest end-to-end signal because the
settlement path is multi-hop and **server-authoritative** — the client never
computes its own multiplier or payout; it sends a `cashout` *request* and the
engine settles at the live multiplier, then publishes the locked result back.

> Note on the tick-cadence p95: it measures the *gap between consecutive tick
> frames as observed by the client*, which folds in WS fan-out and pub/sub jitter
> on top of the engine's own loop period. Under heavy fan-out you may need to scale
> api replicas (the WS endpoint is per-connection) before this passes at high VU
> counts — that scaling decision is exactly what this test surfaces.

---

## Interpreting results

- **All thresholds green, exit 0** → the SLOs hold at the tested concurrency.
- **`crash_tick_gap_ms` red** → the engine loop is starved or WS fan-out is
  saturating a single api pod. Check `aurum_crash_round_duration_seconds` and api
  CPU; scale `aurum-api` replicas (HPA min/max in `deploy/k8s/30-api.yaml`).
- **`bet_req_duration_ms` red** → DB contention on the `FOR UPDATE` user-row lock
  or connection-pool exhaustion. Check Postgres `pg_stat_activity` and pool size.
- **`http_req_failed` spiking 429** → you've exceeded `AURUM_RATE_LIMIT_BET_PER_MIN`
  (120/min/user). That's the rate limiter working; lower `VUS` per user or raise
  the limit for the load environment — do not disable it in prod.

---

## CI

A nightly / on-demand job can run the REST smoke as a regression gate:

```yaml
# .github/workflows (sketch)
- name: k6 REST smoke
  run: |
    docker compose up -d --build
    ./scripts/wait-for-health.sh http://localhost:8000/health   # or curl loop
    docker run --rm --network host -v "$PWD/deploy/loadtest:/s" \
      grafana/k6:latest run -e VUS=10 -e DURATION=30s /s/rest_k6.js
```

k6 exits non-zero on any breached threshold, failing the job.
