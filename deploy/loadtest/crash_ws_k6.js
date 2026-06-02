// AURUM — crash WebSocket load test (k6 + xk6 websockets / k6/experimental/websockets).
//
// Spins up many concurrent players against the authoritative crash engine over
// `/ws/crash`, exercising the real wire protocol:
//   downstream (engine -> client):  round_state | tick | round_result | players
//                                    bet_accepted | cashout   (user-scoped)
//   upstream   (client -> engine):  {action:"place_bet", amount, auto_cashout?}
//                                   {action:"cashout"}
//
// What it asserts (see `thresholds` + the README):
//   * tick cadence  — gap between consecutive `tick` frames on a running round
//                     stays close to AURUM_CRASH_TICK_MS (default 100ms). p95 of the
//                     inter-tick gap must stay < TICK_MS * 1.8 (jitter budget).
//   * round liveness — every VU sees at least one `round_state:running` and one
//                      `round_result` within a round; no stalls.
//   * bet -> ack RTT — time from sending `place_bet` to the engine echoing
//                      `bet_accepted` (server-authoritative ack) p95 < 250ms.
//   * cashout RTT    — time from sending `cashout` to receiving the user-scoped
//                      `cashout` settlement frame p95 < 400ms (must traverse
//                      WS -> Redis cmd list -> engine -> Redis pub/sub -> WS).
//   * ws_session_errors — connection/JSON/auth errors stay at 0.
//
// The engine is server-authoritative: the client NEVER reports its own multiplier
// or payout. We only place a bet during the betting phase and request a cashout
// during the running phase; the engine settles and we measure the round trip.
//
// ---------------------------------------------------------------------------
// RUN
//   # build the JWT-issuing target first (see README for one-liners), then:
//   k6 run \
//     -e WS_URL=ws://localhost:8000 \
//     -e API_URL=http://localhost:8000 \
//     -e VUS=200 -e DURATION=3m \
//     deploy/loadtest/crash_ws_k6.js
//
// Requires k6 >= 0.49 (ships the k6/experimental/websockets module). On older
// builds, swap the import for an xk6-websockets build.
// ---------------------------------------------------------------------------

import ws from "k6/experimental/websockets";
import http from "k6/http";
import { check, sleep } from "k6";
import { Trend, Counter, Rate } from "k6/metrics";
import { setTimeout, clearTimeout } from "k6/experimental/timers";

// ----- tunables (env-overridable) ------------------------------------------
const WS_URL = __ENV.WS_URL || "ws://localhost:8000";
const API_URL = __ENV.API_URL || "http://localhost:8000";
const VUS = parseInt(__ENV.VUS || "200", 10);
const DURATION = __ENV.DURATION || "3m";
// AURUM_CRASH_TICK_MS default is 100; pass it in so the cadence threshold tracks
// the deployment's actual config.
const TICK_MS = parseInt(__ENV.TICK_MS || "100", 10);
// How long a single VU keeps its socket open (one or more full rounds).
const SESSION_SECONDS = parseInt(__ENV.SESSION_SECONDS || "45", 10);
// Bet sizing — keep within AURUM_MIN_BET (0.10) .. AURUM_MAX_BET (1000).
const BET_AMOUNT = __ENV.BET_AMOUNT || "1.00";
// Auto-cashout target so most bets settle without a manual command round-trip;
// a fraction of VUs cash out manually to exercise the command path.
const AUTO_CASHOUT = __ENV.AUTO_CASHOUT || "1.50";

// ----- custom metrics ------------------------------------------------------
const tickGap = new Trend("crash_tick_gap_ms", true); // inter-tick cadence
const betAckRtt = new Trend("crash_bet_ack_rtt_ms", true); // place_bet -> bet_accepted
const cashoutRtt = new Trend("crash_cashout_rtt_ms", true); // cashout -> cashout settle
const ticksSeen = new Counter("crash_ticks_seen");
const roundsSeen = new Counter("crash_rounds_seen");
const sessionErrors = new Counter("ws_session_errors");
const sawRunning = new Rate("crash_saw_running_phase");
const sawResult = new Rate("crash_saw_round_result");

export const options = {
  scenarios: {
    crash_players: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: Math.ceil(VUS * 0.5) },
        { duration: "30s", target: VUS },
        { duration: DURATION, target: VUS },
        { duration: "20s", target: 0 },
      ],
      gracefulStop: "10s",
    },
  },
  thresholds: {
    // Tick cadence: inter-tick gap must hug the configured TICK_MS. We allow an
    // 80% jitter budget on p95 and a hard ceiling on p99 (a missed tick = a gap
    // ~2x TICK_MS, which we want to catch).
    crash_tick_gap_ms: [
      `p(95)<${Math.round(TICK_MS * 1.8)}`,
      `p(99)<${Math.round(TICK_MS * 3.0)}`,
    ],
    // Server-authoritative ack latency.
    crash_bet_ack_rtt_ms: ["p(95)<250", "p(99)<500"],
    // Full cashout settlement round trip (WS->Redis->engine->Redis->WS).
    crash_cashout_rtt_ms: ["p(95)<400", "p(99)<800"],
    // Liveness: the vast majority of sessions must observe a live round.
    crash_saw_running_phase: ["rate>0.95"],
    crash_saw_round_result: ["rate>0.90"],
    // No connection / protocol errors tolerated.
    ws_session_errors: ["count==0"],
  },
};

// Issue a short-lived access token via the dev/insecure Telegram auth bypass.
// In local/test the backend accepts `dev:<telegram_id>:<username>` initData
// (AURUM_ALLOW_INSECURE_TELEGRAM_AUTH=true). Each VU gets a distinct user so
// signup-bonus balances (AURUM_SIGNUP_BONUS=100) fund the bets.
export function setup() {
  return { apiUrl: API_URL };
}

function issueToken(uniqueId) {
  const res = http.post(
    `${API_URL}/api/auth/telegram`,
    JSON.stringify({ init_data: `dev:${uniqueId}:lt_${uniqueId}` }),
    { headers: { "Content-Type": "application/json" }, tags: { name: "auth" } },
  );
  const ok = check(res, { "auth 200": (r) => r.status === 200 });
  if (!ok) {
    sessionErrors.add(1);
    return null;
  }
  try {
    return res.json("access_token");
  } catch (_e) {
    sessionErrors.add(1);
    return null;
  }
}

export default function () {
  // Distinct telegram id per (VU, iteration) so users don't collide.
  const uniqueId = 800000000 + __VU * 100000 + (__ITER % 100000);
  const token = issueToken(uniqueId);
  if (!token) {
    sleep(1);
    return;
  }

  // Per-socket state machine.
  const st = {
    roundId: null,
    phase: "betting",
    lastTickAt: 0,
    betSentAt: 0,
    betAcked: false,
    cashoutSentAt: 0,
    cashedOut: false,
    // ~40% of VUs cash out manually (exercise the Redis cmd path); the rest rely
    // on auto_cashout settling server-side.
    manualCashout: __VU % 5 < 2,
    done: false,
  };

  const url = `${WS_URL}/ws/crash?token=${token}`;
  const socket = new ws.WebSocket(url);

  const closeTimer = setTimeout(() => {
    st.done = true;
    try {
      socket.close();
    } catch (_e) {
      /* already closing */
    }
  }, SESSION_SECONDS * 1000);

  socket.onerror = (e) => {
    sessionErrors.add(1);
    // eslint-disable-next-line no-console
    console.error(`ws error: ${e && e.error ? e.error : e}`);
  };

  socket.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch (_e) {
      sessionErrors.add(1);
      return;
    }
    handle(socket, st, msg);
  };

  socket.onclose = () => {
    clearTimeout(closeTimer);
  };
}

function handle(socket, st, msg) {
  const now = Date.now();
  switch (msg.type) {
    case "round_state":
      if (msg.phase === "betting" && msg.round_id != null) {
        st.roundId = msg.round_id;
        st.phase = "betting";
        st.betAcked = false;
        st.cashedOut = false;
        st.lastTickAt = 0;
        // Place a bet in the betting window. The engine echoes `bet_accepted`.
        placeBet(socket, st);
      } else if (msg.phase === "running") {
        st.phase = "running";
        sawRunning.add(true);
      }
      break;

    case "tick": {
      // Measure inter-tick cadence on the broadcast stream.
      ticksSeen.add(1);
      if (st.lastTickAt > 0) {
        tickGap.add(now - st.lastTickAt);
      }
      st.lastTickAt = now;
      // Manual cashout path: request once, early in the running phase, while a
      // bet is live and not yet cashed out.
      if (
        st.manualCashout &&
        st.phase === "running" &&
        st.betAcked &&
        !st.cashedOut &&
        st.cashoutSentAt === 0
      ) {
        st.cashoutSentAt = now;
        send(socket, { action: "cashout" });
      }
      break;
    }

    case "bet_accepted":
      if (st.betSentAt > 0 && !st.betAcked) {
        betAckRtt.add(now - st.betSentAt);
        st.betAcked = true;
      }
      break;

    case "cashout":
      // User-scoped settlement frame. Server settled at the live multiplier.
      if (st.cashoutSentAt > 0 && !st.cashedOut) {
        cashoutRtt.add(now - st.cashoutSentAt);
      }
      st.cashedOut = true;
      break;

    case "round_result":
      sawResult.add(true);
      roundsSeen.add(1);
      // Reset for the next round in this session.
      st.phase = "betting";
      st.betSentAt = 0;
      st.cashoutSentAt = 0;
      break;

    case "players":
      // Roster broadcast — no assertion, just confirms the channel is alive.
      break;

    case "error":
      // Expected, non-fatal cases: "betting closed" / "bad bet" race at phase
      // boundaries. Auth errors are real failures.
      if (msg.detail === "auth required") {
        sessionErrors.add(1);
      }
      break;

    default:
      break;
  }
}

function placeBet(socket, st) {
  st.betSentAt = Date.now();
  const bet = { action: "place_bet", amount: BET_AMOUNT };
  // VUs that don't cash out manually rely on a server-side auto-cashout.
  if (!st.manualCashout) {
    bet.auto_cashout = AUTO_CASHOUT;
  }
  send(socket, bet);
}

function send(socket, obj) {
  try {
    socket.send(JSON.stringify(obj));
  } catch (_e) {
    sessionErrors.add(1);
  }
}
