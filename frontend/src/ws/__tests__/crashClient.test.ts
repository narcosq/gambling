/* ============================================================
   AURUM — crash WebSocket client (real transport).
   Covers, with a mock WebSocket + fake timers:
   - typed event decode (only well-formed frames are emitted),
   - connection up/down signalling,
   - auto-reconnect with exponential backoff (capped),
   - send() gated on an OPEN socket,
   - clean disconnect (no reconnect after a user close).
   The real client is selected by forcing VITE_USE_MOCKS=false before a
   fresh import of the module under test.
   ============================================================ */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { CrashClient, CrashServerEvent } from '../crashEvents';

/* ---- mock WebSocket -------------------------------------------------------- */
const CLOSED = 3;

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readyState = MockWebSocket.CONNECTING;
  url: string;
  sent: string[] = [];
  closed = false;

  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  /** Test helper: drive the socket through a successful handshake. */
  acceptOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }
  deliver(obj: unknown): void {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
  deliverRaw(data: string): void {
    this.onmessage?.({ data });
  }
  serverClose(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }
  emitError(): void {
    this.onerror?.();
  }

  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }
}

let createCrashClient: () => CrashClient;

beforeEach(async () => {
  MockWebSocket.instances = [];
  vi.stubGlobal('WebSocket', MockWebSocket as unknown as typeof WebSocket);
  vi.useFakeTimers();
  // Force the REAL transport (mock mode is the default), then fresh-import.
  vi.stubEnv('VITE_USE_MOCKS', 'false');
  vi.resetModules();
  ({ createCrashClient } = await import('../crashClient'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

function latest(): MockWebSocket {
  const ws = MockWebSocket.instances[MockWebSocket.instances.length - 1];
  if (!ws) throw new Error('no WebSocket constructed');
  return ws;
}

describe('RealCrashClient: typed event decode', () => {
  it('emits well-formed typed events and reports connection up', () => {
    const client = createCrashClient();
    const events: CrashServerEvent[] = [];
    const connections: boolean[] = [];
    client.onEvent((e) => events.push(e));
    client.onConnection((c) => connections.push(c));

    client.connect();
    latest().acceptOpen();
    expect(connections).toContain(true);

    latest().deliver({ type: 'tick', multiplier: 2.5 });
    latest().deliver({
      type: 'round_state',
      phase: 'running',
      round_id: '1001',
      server_seed_hash: 'abc',
      history: [1.2, 3.4],
      multiplier: 1,
    });

    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({ type: 'tick', multiplier: 2.5 });
    const rs = events[1];
    expect(rs.type).toBe('round_state');
    if (rs.type === 'round_state') {
      expect(rs.phase).toBe('running');
      expect(rs.history).toEqual([1.2, 3.4]);
    }

    client.disconnect();
  });

  it('drops malformed / typeless frames without throwing', () => {
    const client = createCrashClient();
    const events: CrashServerEvent[] = [];
    client.onEvent((e) => events.push(e));
    client.connect();
    latest().acceptOpen();

    latest().deliverRaw('not json at all');
    latest().deliver({ no_type: true });
    latest().deliver({ type: 42 }); // type must be a string
    latest().deliver({ type: 'tick', multiplier: 9 }); // the one good frame

    expect(events).toEqual([{ type: 'tick', multiplier: 9 }]);
    client.disconnect();
  });

  it('passes the in-memory token on the connect URL when present', async () => {
    const { sessionTokens } = await import('@/store/sessionStore');
    sessionTokens.set('ws-token-123', 'r');
    const client = createCrashClient();
    client.connect();
    expect(latest().url).toContain('token=ws-token-123');
    sessionTokens.clear();
    client.disconnect();
  });
});

describe('RealCrashClient: send() gating', () => {
  it('only sends when the socket is OPEN', () => {
    const client = createCrashClient();
    client.connect();
    const ws = latest();

    // Not open yet → dropped.
    client.send({ type: 'place_bet', amount: '10' });
    expect(ws.sent).toHaveLength(0);

    ws.acceptOpen();
    client.send({ type: 'place_bet', amount: '10', auto_cashout: 2 });
    expect(ws.sent).toHaveLength(1);
    expect(JSON.parse(ws.sent[0])).toEqual({
      type: 'place_bet',
      amount: '10',
      auto_cashout: 2,
    });
    client.disconnect();
  });
});

describe('RealCrashClient: reconnect + exponential backoff', () => {
  it('reconnects after an unexpected close with growing, capped backoff', () => {
    const client = createCrashClient();
    const connections: boolean[] = [];
    client.onConnection((c) => connections.push(c));

    client.connect();
    latest().acceptOpen();
    expect(MockWebSocket.instances).toHaveLength(1);

    // Server drops us → schedule reconnect after the initial 500ms backoff.
    latest().serverClose();
    expect(connections[connections.length - 1]).toBe(false);

    vi.advanceTimersByTime(499);
    expect(MockWebSocket.instances).toHaveLength(1); // not yet
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(2); // reconnected

    // Second drop → backoff doubled to 1000ms.
    latest().serverClose();
    vi.advanceTimersByTime(999);
    expect(MockWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(3);

    // Third drop → 2000ms.
    latest().serverClose();
    vi.advanceTimersByTime(2000);
    expect(MockWebSocket.instances).toHaveLength(4);

    client.disconnect();
  });

  it('resets the backoff to the floor after a successful reopen', () => {
    const client = createCrashClient();
    client.connect();
    latest().acceptOpen();

    latest().serverClose(); // backoff → 1000 next
    vi.advanceTimersByTime(500);
    expect(MockWebSocket.instances).toHaveLength(2);
    latest().acceptOpen(); // success resets backoff to 500

    latest().serverClose();
    vi.advanceTimersByTime(500); // 500ms is enough again
    expect(MockWebSocket.instances).toHaveLength(3);

    client.disconnect();
  });

  it('does NOT reconnect after a user-initiated disconnect', () => {
    const client = createCrashClient();
    client.connect();
    latest().acceptOpen();
    expect(MockWebSocket.instances).toHaveLength(1);

    client.disconnect();
    vi.advanceTimersByTime(60_000);
    expect(MockWebSocket.instances).toHaveLength(1); // stayed closed
  });

  it('closes the socket on error so the close handler can reconnect', () => {
    const client = createCrashClient();
    client.connect();
    const ws = latest();
    ws.acceptOpen();
    ws.emitError();
    expect(ws.closed).toBe(true);
    expect(ws.readyState).toBe(CLOSED);

    // The error-triggered close schedules a reconnect.
    vi.advanceTimersByTime(500);
    expect(MockWebSocket.instances.length).toBeGreaterThanOrEqual(2);
    client.disconnect();
  });
});

describe('createCrashClient: mock mode still selectable', () => {
  it('returns a local simulation when VITE_USE_MOCKS=true', async () => {
    vi.unstubAllEnvs();
    vi.stubEnv('VITE_USE_MOCKS', 'true');
    vi.resetModules();
    const mod = await import('../crashClient');
    const client = mod.createCrashClient();
    const connections: boolean[] = [];
    client.onConnection((c) => connections.push(c));
    client.connect();
    // Mock client signals connection synchronously without any real socket.
    expect(connections).toContain(true);
    expect(MockWebSocket.instances).toHaveLength(0);
    client.disconnect();
  });
});
