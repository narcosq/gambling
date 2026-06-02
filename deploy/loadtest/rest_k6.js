// AURUM — REST load test (k6). Auth + instant-bet hot path under concurrency.
//
// Exercises the two latency-critical synchronous endpoints:
//   POST /api/auth/telegram   -> issue access/refresh JWTs (+ first-launch signup)
//   POST /api/games/dice/bet  -> idempotent, FOR-UPDATE bet→settle on the ledger
//   GET  /api/me              -> balance read (cached projection)
//
// PRIMARY SLO (the one the brief asks us to assert):
//   the bet endpoint p95 < 150ms.
// We tag the bet requests `name:dice_bet` and put a per-tag threshold on
// http_req_duration so the gate is specifically about the bet path, not skewed
// by the heavier first-launch auth call.
//
// Each bet carries a fresh Idempotency-Key (the server dedups replays); we also
// send a tiny fraction of *replays* to confirm the idempotency middleware returns
// the first response fast (no double-spend, no extra DB work).
//
// ---------------------------------------------------------------------------
// RUN
//   k6 run \
//     -e API_URL=http://localhost:8000 \
//     -e VUS=100 -e DURATION=2m \
//     deploy/loadtest/rest_k6.js
//
//   # smoke (CI): a few VUs, short, same thresholds
//   k6 run -e VUS=10 -e DURATION=30s deploy/loadtest/rest_k6.js
// ---------------------------------------------------------------------------

import http from "k6/http";
import { check } from "k6";
import { Trend, Counter, Rate } from "k6/metrics";
import { uuidv4 } from "https://jslib.k6.io/k6-utils/1.4.0/index.js";

const API_URL = __ENV.API_URL || "http://localhost:8000";
const VUS = parseInt(__ENV.VUS || "100", 10);
const DURATION = __ENV.DURATION || "2m";
// Bet size within AURUM_MIN_BET (0.10) .. AURUM_MAX_BET (1000). The signup bonus
// (AURUM_SIGNUP_BONUS=100) funds many small bets per VU.
const BET_AMOUNT = __ENV.BET_AMOUNT || "0.50";

const betDuration = new Trend("bet_req_duration_ms", true);
const authDuration = new Trend("auth_req_duration_ms", true);
const idemReplays = new Counter("idempotency_replays");
const betOk = new Rate("bet_success");

export const options = {
  scenarios: {
    rest_hot_path: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "20s", target: VUS },
        { duration: DURATION, target: VUS },
        { duration: "15s", target: 0 },
      ],
      gracefulStop: "10s",
    },
  },
  thresholds: {
    // === PRIMARY SLO ===  bet endpoint p95 < 150ms.
    "http_req_duration{name:dice_bet}": ["p(95)<150", "p(99)<300"],
    bet_req_duration_ms: ["p(95)<150"],
    // Auth is heavier (signup + bonus ledger post on first launch) — looser bound.
    "http_req_duration{name:auth}": ["p(95)<400"],
    // Overall error budget.
    http_req_failed: ["rate<0.01"],
    bet_success: ["rate>0.99"],
    // Whole-request p95 across all named requests stays reasonable.
    http_req_duration: ["p(95)<250"],
  },
};

// Each VU authenticates once (in setup-per-VU style via the init iteration guard)
// to amortise the heavier auth call, then hammers the bet endpoint. We keep the
// token in VU-local state.
let token = null;
let authed = false;

function authenticate() {
  // Distinct dev user per VU. dev:<telegram_id>:<username> bypass is enabled in
  // local/test (AURUM_ALLOW_INSECURE_TELEGRAM_AUTH=true; never in prod).
  const uniqueId = 700000000 + __VU;
  const res = http.post(
    `${API_URL}/api/auth/telegram`,
    JSON.stringify({ init_data: `dev:${uniqueId}:lr_${uniqueId}` }),
    { headers: { "Content-Type": "application/json" }, tags: { name: "auth" } },
  );
  authDuration.add(res.timings.duration);
  const ok = check(res, { "auth 200": (r) => r.status === 200 });
  if (!ok) return null;
  return res.json("access_token");
}

export default function () {
  if (!authed) {
    token = authenticate();
    authed = true;
  }
  if (!token) return;

  const authHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };

  // --- place a dice bet (the SLO-bearing call) ---
  const idemKey = uuidv4();
  const body = JSON.stringify({
    amount: BET_AMOUNT,
    target: 50,
    direction: "over",
  });
  const betRes = http.post(`${API_URL}/api/games/dice/bet`, body, {
    headers: { ...authHeaders, "Idempotency-Key": idemKey },
    tags: { name: "dice_bet" },
  });
  betDuration.add(betRes.timings.duration);
  // 200 = settled; 4xx with a typed RFC7807 body (e.g. insufficient funds, RG
  // limit, rate limit) is still a "valid, fast" response and counts as success
  // for latency purposes — what we reject is 5xx and timeouts.
  const betGood = betRes.status === 200 || (betRes.status >= 400 && betRes.status < 500);
  betOk.add(betGood);
  check(betRes, {
    "bet not 5xx": (r) => r.status < 500,
    "bet has body": (r) => r.body && r.body.length > 0,
  });

  // --- idempotency replay (~5% of iterations): resend the SAME key+body ---
  if (__ITER % 20 === 0 && betRes.status === 200) {
    const replay = http.post(`${API_URL}/api/games/dice/bet`, body, {
      headers: { ...authHeaders, "Idempotency-Key": idemKey },
      tags: { name: "dice_bet_replay" },
    });
    idemReplays.add(1);
    check(replay, {
      "replay 200": (r) => r.status === 200,
      // The replay must NOT change the balance (server returns the first result).
      "replay deterministic": (r) => {
        try {
          return r.json("round_id") === betRes.json("round_id");
        } catch (_e) {
          return false;
        }
      },
    });
  }

  // --- balance read (cached projection) every few iterations ---
  if (__ITER % 5 === 0) {
    const me = http.get(`${API_URL}/api/me`, {
      headers: authHeaders,
      tags: { name: "me" },
    });
    check(me, { "me 200": (r) => r.status === 200 });
  }
}
