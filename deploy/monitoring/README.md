# AURUM — Monitoring & Observability Stack

A self-contained metrics + logs + alerting stack for AURUM:

| Component      | Role                                   | URL (default)             |
| -------------- | -------------------------------------- | ------------------------- |
| Prometheus     | Scrapes metrics, evaluates alert rules | http://localhost:9090     |
| Alertmanager   | Routes alerts to Slack / webhook       | http://localhost:9093     |
| Grafana        | Dashboards (metrics + logs)            | http://localhost:3000     |
| Loki           | Log aggregation backend                | http://localhost:3100     |
| Promtail       | Ships container stdout → Loki          | (no UI)                   |
| node-exporter  | Host CPU / memory / disk / net metrics | http://localhost:9100     |

The backend exposes Prometheus metrics at `GET /metrics` on the `api` service
(port 8000) and emits **structlog JSON** to stdout, which Promtail tails.

## Quick start

```bash
# 1. Bring up the main AURUM stack (creates the gambling_default network).
docker compose up -d                       # from the repo root

# 2. Bring up the monitoring stack.
docker compose -f deploy/monitoring/docker-compose.monitoring.yml up -d
```

Then open Grafana at http://localhost:3000 (default `admin` / `admin`). The
**AURUM — Casino Overview** dashboard and both datasources (Prometheus + Loki)
are auto-provisioned.

> The monitoring stack joins the application's Docker network as an **external**
> network so Prometheus can resolve `api:8000`. The default name is
> `gambling_default` (Compose derives it from the repo folder `gambling`). If
> your project name differs, override it:
>
> ```bash
> AURUM_APP_NETWORK=<project>_default \
>   docker compose -f deploy/monitoring/docker-compose.monitoring.yml up -d
> ```

## What is monitored

### Scrape targets (`prometheus/prometheus.yml`)
- `aurum-api` — `api:8000/metrics` (FastAPI + shared `aurum_*` registry)
- `node` — `node-exporter:9100`
- `prometheus` — self-scrape

An optional `aurum-worker` job is included (commented out) for when the worker
exposes its own `/metrics` port.

### Alert rules (`prometheus/alerts.yml`)
| Alert                        | Fires when                                                        | Severity |
| ---------------------------- | ----------------------------------------------------------------- | -------- |
| `ApiDown`                    | `up{job="aurum-api"} == 0` for 1m                                 | critical |
| `HighErrorRate`              | 5xx ratio > 5% for 5m                                             | critical |
| `LedgerNotConserved`         | `aurum_ledger_conserved == 0` (Σ accounts ≠ 0)                   | critical |
| `WithdrawalsHalted`          | `aurum_withdrawals_enabled == 0` (circuit breaker open)          | critical |
| `DepositWatcherStalled`      | deposit-watcher loop hasn't run for > 2m                         | critical |
| `HighWithdrawalFailureRate`  | refunded/processed > 20% for 10m                                 | warning  |
| `CrashEngineStalled`         | no new crash round started in > 60s                             | critical |

`ReconciliationStalled` is also included as a supporting warning.

### Dashboard (`grafana/dashboards/aurum.json`)
Panels: service health row, **request rate / latency (p50/p95/p99)**,
**bets per game / GGR & wagered volume**, **deposits & withdrawals + failure
rate**, **crash round duration & ledger imbalance**, and a **Loki logs** panel
filtering error/money events.

## Metric contract (backend → monitoring)

The stack targets the `aurum_*` namespace established by the existing
`aurum_http_requests_total` counter. The api/worker should export:

```text
aurum_http_requests_total{method,path,status}            counter   (already present)
aurum_http_request_duration_seconds_bucket{...}          histogram
aurum_bets_total{game}                                   counter
aurum_bet_stake_usdt_total{game}                         counter
aurum_ggr_usdt                                           gauge     (= balance(HOUSE)+FEES)
aurum_deposits_credited_total                            counter
aurum_withdrawals_total{status}                          counter   (confirmed|refunded)
aurum_withdrawals_processed_total                        counter
aurum_withdrawals_enabled                                gauge     (0 = breaker open)
aurum_ledger_conserved                                   gauge     (1 = Σ accounts == 0)
aurum_ledger_imbalance_usdt                              gauge     (|Σ accounts|)
aurum_reconciliation_last_success_timestamp_seconds      gauge
aurum_deposit_watcher_last_run_timestamp_seconds         gauge
aurum_withdrawal_processor_last_run_timestamp_seconds    gauge
aurum_crash_round_started_timestamp_seconds              gauge
aurum_crash_round_duration_seconds_bucket{...}           histogram
aurum_crash_rounds_total                                 counter
```

> Until a metric exists, its panel/alert simply reports "No data" — wiring the
> exporters is a backend task (see worker `reconciliation`, `deposit_watcher`,
> `withdrawal_processor`, and the crash engine, which already log the matching
> events: `ledger_not_conserved`, `deposit_credited`, `withdrawal_confirmed`,
> `withdrawal_refunded`).

## Configuration

| File                                          | Purpose                              |
| --------------------------------------------- | ------------------------------------ |
| `prometheus/prometheus.yml`                   | scrape jobs + Alertmanager wiring    |
| `prometheus/alerts.yml`                       | alert rules                          |
| `alertmanager/alertmanager.yml`               | routing tree + Slack/webhook receivers |
| `grafana/provisioning/datasources/`           | Prometheus + Loki datasources        |
| `grafana/provisioning/dashboards/`            | dashboard provider                   |
| `grafana/dashboards/aurum.json`               | the AURUM overview dashboard         |
| `loki/loki-config.yml`                        | Loki single-binary config            |
| `promtail/promtail-config.yml`                | container-log tailing + JSON parse   |

### Secrets to replace before production
- **Alertmanager** (`alertmanager/alertmanager.yml`): set a real `slack_api_url`
  / `slack_configs` channel and the `webhook-oncall` URL. Inject via env or a
  config template — **never commit a real webhook secret.**
- **Grafana**: set `GF_ADMIN_PASSWORD` (and ideally `GF_ADMIN_USER`) in the
  environment instead of the `admin`/`admin` default.

## Validating config

```bash
# Reload Prometheus after editing rules/scrape config (with --web.enable-lifecycle):
curl -X POST http://localhost:9090/-/reload

# Check loaded rules / targets:
#   http://localhost:9090/rules
#   http://localhost:9090/targets

# Lint locally (optional, requires the promtool/amtool images):
docker run --rm -v "$PWD/prometheus:/p" prom/prometheus:v2.53.0 \
  promtool check config /p/prometheus.yml
docker run --rm -v "$PWD/alertmanager:/a" prom/alertmanager:v0.27.0 \
  amtool check-config /a/alertmanager.yml
```

## Teardown

```bash
docker compose -f deploy/monitoring/docker-compose.monitoring.yml down
# add -v to also drop the prometheus/grafana/loki data volumes:
docker compose -f deploy/monitoring/docker-compose.monitoring.yml down -v
```
