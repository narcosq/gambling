/* ============================================================
   AURUM — crash WebSocket client.
   - Real mode: connects to `${WS_URL}/ws/crash` with auto-reconnect
     and exponential backoff, decodes typed events.
   - Mock mode: a fully local simulation that drives the same typed
     event stream so the Crash screen is identical in both modes.
   Outcomes are server-authoritative; the UI only displays ticks.
   ============================================================ */
import { WS_URL, USE_MOCKS } from '@/api/config';
import { sessionTokens } from '@/store/sessionStore';
import { CRASH_HISTORY, PLAYERS } from '@/lib/games';
import type {
  CrashClient,
  CrashClientMessage,
  CrashConnectionHandler,
  CrashEventHandler,
  CrashServerEvent,
  CrashPlayerInfo,
} from './crashEvents';

abstract class BaseCrashClient implements CrashClient {
  protected eventHandlers = new Set<CrashEventHandler>();
  protected connHandlers = new Set<CrashConnectionHandler>();

  onEvent(handler: CrashEventHandler): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }
  onConnection(handler: CrashConnectionHandler): () => void {
    this.connHandlers.add(handler);
    return () => this.connHandlers.delete(handler);
  }
  protected emit(event: CrashServerEvent): void {
    this.eventHandlers.forEach((h) => h(event));
  }
  protected emitConnection(connected: boolean): void {
    this.connHandlers.forEach((h) => h(connected));
  }

  abstract connect(): void;
  abstract disconnect(): void;
  abstract send(msg: CrashClientMessage): void;
}

/* ---------------- Real WebSocket ---------------- */
class RealCrashClient extends BaseCrashClient {
  private ws: WebSocket | null = null;
  private backoff = 500;
  private readonly maxBackoff = 15000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;

  connect(): void {
    this.closedByUser = false;
    this.open();
  }

  private open(): void {
    const token = sessionTokens.access;
    const url = `${WS_URL}/ws/crash${token ? `?token=${encodeURIComponent(token)}` : ''}`;
    try {
      this.ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws.onopen = () => {
      this.backoff = 500;
      this.emitConnection(true);
    };
    this.ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data as string) as CrashServerEvent;
        if (data && typeof data.type === 'string') this.emit(data);
      } catch {
        /* ignore malformed frames */
      }
    };
    this.ws.onclose = () => {
      this.emitConnection(false);
      if (!this.closedByUser) this.scheduleReconnect();
    };
    this.ws.onerror = () => {
      this.ws?.close();
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, this.backoff);
    this.backoff = Math.min(this.backoff * 2, this.maxBackoff);
  }

  disconnect(): void {
    this.closedByUser = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }

  send(msg: CrashClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }
}

/* ---------------- Local mock simulation ---------------- */
class MockCrashClient extends BaseCrashClient {
  private loop: ReturnType<typeof setInterval> | null = null;
  private cdTimer: ReturnType<typeof setInterval> | null = null;
  private history = CRASH_HISTORY.slice();
  private roundId = 1000;
  private crashPoint = 2;
  private t0 = 0;
  private placedAmount: string | null = null;
  private autoCashout: number | undefined;
  private cashed = false;
  private serverSeedHash = 'mock-crash-seed-hash';

  connect(): void {
    this.emitConnection(true);
    this.startBetting();
  }
  disconnect(): void {
    if (this.loop) clearInterval(this.loop);
    if (this.cdTimer) clearInterval(this.cdTimer);
    this.loop = null;
    this.cdTimer = null;
    this.emitConnection(false);
  }

  private players(running: boolean): CrashPlayerInfo[] {
    return PLAYERS.map((p) => ({
      username: p.n,
      bet: p.bet,
      cashed_at: running && p.status === 'out' ? p.cashed : null,
    }));
  }

  private startBetting(): void {
    this.roundId += 1;
    this.placedAmount = null;
    this.autoCashout = undefined;
    this.cashed = false;
    let countdown = 5.0;
    this.emit({
      type: 'round_state',
      phase: 'betting',
      round_id: String(this.roundId),
      server_seed_hash: this.serverSeedHash,
      history: this.history.slice(0, 14),
      countdown,
    });
    this.emit({ type: 'players', list: this.players(false) });
    this.cdTimer = setInterval(() => {
      countdown -= 0.1;
      if (countdown <= 0) {
        if (this.cdTimer) clearInterval(this.cdTimer);
        this.cdTimer = null;
        this.startRunning();
      } else {
        this.emit({
          type: 'round_state',
          phase: 'betting',
          round_id: String(this.roundId),
          server_seed_hash: this.serverSeedHash,
          history: this.history.slice(0, 14),
          countdown: Math.max(countdown, 0),
        });
      }
    }, 100);
  }

  private startRunning(): void {
    const r = Math.random();
    this.crashPoint =
      r < 0.5 ? 1 + Math.random() * 1.1 : r < 0.85 ? 2 + Math.random() * 3 : 5 + Math.random() * 9;
    this.t0 = performance.now();
    this.emit({
      type: 'round_state',
      phase: 'running',
      round_id: String(this.roundId),
      multiplier: 1,
      server_seed_hash: this.serverSeedHash,
      history: this.history.slice(0, 14),
    });
    this.emit({ type: 'players', list: this.players(true) });
    this.loop = setInterval(() => {
      const dt = (performance.now() - this.t0) / 1000;
      const m = Math.pow(1.065, dt * 13);
      if (m >= this.crashPoint) {
        const cm = this.crashPoint;
        if (this.loop) clearInterval(this.loop);
        this.loop = null;
        this.emit({ type: 'tick', multiplier: cm });
        this.history = [cm, ...this.history].slice(0, 14);
        this.emit({
          type: 'round_result',
          crash_point: cm,
          server_seed: 'revealed-mock-server-seed',
          hash: this.serverSeedHash,
        });
        this.emit({
          type: 'round_state',
          phase: 'crashed',
          round_id: String(this.roundId),
          multiplier: cm,
          server_seed_hash: this.serverSeedHash,
          history: this.history.slice(0, 14),
        });
        setTimeout(() => this.startBetting(), 2600);
        return;
      }
      this.emit({ type: 'tick', multiplier: m });
      // server-authoritative auto-cashout
      if (this.placedAmount && !this.cashed && this.autoCashout && m >= this.autoCashout) {
        this.cashed = true;
        this.emit({
          type: 'cashout',
          multiplier: this.autoCashout,
          payout: (Number(this.placedAmount) * this.autoCashout).toFixed(2),
        });
      }
    }, 55);
  }

  send(msg: CrashClientMessage): void {
    if (msg.type === 'place_bet') {
      this.placedAmount = msg.amount;
      this.autoCashout = msg.auto_cashout;
      this.cashed = false;
      this.emit({ type: 'bet_accepted', amount: msg.amount });
    } else if (msg.type === 'cashout') {
      if (this.placedAmount && !this.cashed) {
        this.cashed = true;
        const dt = (performance.now() - this.t0) / 1000;
        const m = Math.min(Math.pow(1.065, dt * 13), this.crashPoint);
        this.emit({
          type: 'cashout',
          multiplier: m,
          payout: (Number(this.placedAmount) * m).toFixed(2),
        });
      }
    }
  }
}

export function createCrashClient(): CrashClient {
  return USE_MOCKS ? new MockCrashClient() : new RealCrashClient();
}
