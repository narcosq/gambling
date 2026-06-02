/* ============================================================
   AURUM — backend API contract types.
   Mirrors docs/03-WEBAPP-SPEC.md and the task's Step 4 contract.
   ============================================================ */

export interface TelegramUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  photo_url?: string;
}

export interface Balance {
  currency: string;
  amount: string;
}

export interface RgLimits {
  daily_deposit?: string | null;
  daily_loss?: string | null;
  session_minutes?: number | null;
  reality_check_minutes?: number | null;
  self_excluded_until?: string | null;
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  user: TelegramUser;
}

export interface MeResponse {
  user: TelegramUser;
  balances: Balance[];
  rg_limits: RgLimits;
  active_seed_hash: string;
}

export interface FairnessInfo {
  seed_hash: string;
  nonce: number;
}

export interface InstantGameResult<R = unknown> {
  round_id: string;
  result: R;
  payout: string;
  balance: string;
  fairness: FairnessInfo;
}

/* ---- game bet payloads ---- */
export interface DiceBetPayload {
  amount: string;
  target: number;
  direction: 'over' | 'under';
  idempotency_key?: string;
}
export interface CoinflipBetPayload {
  amount: string;
  side: 'heads' | 'tails';
}
export interface PlinkoBetPayload {
  amount: string;
  rows: number;
  risk: 'low' | 'med' | 'high';
}
export interface RouletteBetPayload {
  bets: Array<{ kind: string; amount: string; number?: number }>;
}
export interface SlotsSpinPayload {
  amount: string;
}
export interface MinesBetPayload {
  amount: string;
  mines: number;
}

/* ---- wallet ---- */
export interface DepositInfo {
  address: string;
  memo: string;
  min_deposit: string;
  confirmations: number;
}
export interface WithdrawPayload {
  to_address: string;
  amount: string;
  idempotency_key?: string;
}
export type TxType = 'deposit' | 'withdraw' | 'win' | 'bet';
export type TxStatus = 'pending' | 'confirmed' | 'failed';
export interface Transaction {
  id: string;
  type: TxType;
  amount: string;
  status: TxStatus;
  confirmations?: string | null;
  minutes_ago: number;
  game?: string;
}
export interface TransactionsPage {
  items: Transaction[];
  next_cursor?: string | null;
}

/* ---- fairness ---- */
export interface SeedInfo {
  server_seed_hash: string;
  client_seed: string;
  nonce: number;
}
export interface RotateResponse {
  previous_server_seed: string;
  previous_server_seed_hash: string;
  new_server_seed_hash: string;
}

/* ---- social / RG ---- */
export type LeaderboardWindow = 'day' | 'week' | 'all';
export type LeaderboardMetric = 'profit' | 'wager';
export interface LeaderboardEntry {
  rank: number;
  username: string;
  wagered: string;
  profit: string;
}
export interface HistoryEntry {
  round_id: string;
  game: string;
  bet: string;
  multiplier: string;
  payout: string;
  created_at: string;
  fairness: FairnessInfo;
}
export interface HistoryPage {
  items: HistoryEntry[];
  next_cursor?: string | null;
}

/* RFC7807 problem detail */
export interface ProblemDetail {
  type?: string;
  title?: string;
  detail?: string;
  status?: number;
  [key: string]: unknown;
}
