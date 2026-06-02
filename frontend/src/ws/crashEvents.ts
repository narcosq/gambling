/* ============================================================
   AURUM — typed crash WebSocket event layer.
   ============================================================ */

export type CrashPhase = 'betting' | 'running' | 'crashed';

export interface RoundStateEvent {
  type: 'round_state';
  phase: CrashPhase;
  round_id: string;
  multiplier?: number;
  server_seed_hash: string;
  history: number[];
  countdown?: number;
}
export interface TickEvent {
  type: 'tick';
  multiplier: number;
}
export interface BetAcceptedEvent {
  type: 'bet_accepted';
  amount: string;
}
export interface CashoutEvent {
  type: 'cashout';
  multiplier: number;
  payout: string;
}
export interface RoundResultEvent {
  type: 'round_result';
  crash_point: number;
  server_seed: string;
  hash: string;
}
export interface CrashPlayerInfo {
  username: string;
  bet: number;
  cashed_at: number | null;
}
export interface PlayersEvent {
  type: 'players';
  list: CrashPlayerInfo[];
}

export type CrashServerEvent =
  | RoundStateEvent
  | TickEvent
  | BetAcceptedEvent
  | CashoutEvent
  | RoundResultEvent
  | PlayersEvent;

export interface PlaceBetMessage {
  type: 'place_bet';
  amount: string;
  auto_cashout?: number;
}
export interface CashoutMessage {
  type: 'cashout';
}
export type CrashClientMessage = PlaceBetMessage | CashoutMessage;

export type CrashEventHandler = (event: CrashServerEvent) => void;
export type CrashConnectionHandler = (connected: boolean) => void;

export interface CrashClient {
  connect(): void;
  disconnect(): void;
  send(msg: CrashClientMessage): void;
  onEvent(handler: CrashEventHandler): () => void;
  onConnection(handler: CrashConnectionHandler): () => void;
}
