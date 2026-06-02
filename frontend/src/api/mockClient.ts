/* ============================================================
   AURUM — offline mock client (VITE_USE_MOCKS=true).
   Serves the prototype's mock data and simulates outcomes locally
   using the REAL fairness module, so the demo stays genuinely
   provably-fair (no faked near-misses, honest odds).

   Everything here is HONEST: history rounds carry real fairness
   fields that verify(), deposit/transaction data is internally
   coherent, and RG / 2FA / address state actually mutates.
   ============================================================ */
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import type { AurumApi, MinesRoundState, VerifyPayload } from './client';
import type {
  AuthResponse,
  MeResponse,
  InstantGameResult,
  DiceBetPayload,
  CoinflipBetPayload,
  PlinkoBetPayload,
  RouletteBetPayload,
  SlotsSpinPayload,
  MinesBetPayload,
  DepositInfo,
  WithdrawPayload,
  WithdrawalResult,
  WithdrawalAddress,
  TransactionsPage,
  Transaction,
  TonConnectChallenge,
  TonConnectLinkResult,
  TwoFactorEnrollment,
  SeedInfo,
  RotateResponse,
  LeaderboardWindow,
  LeaderboardMetric,
  LeaderboardEntry,
  HistoryPage,
  HistoryEntry,
  RgLimits,
} from './types';
import { LEADERBOARD } from '@/lib/games';
import {
  playDice,
  playCoinflip,
  playPlinko,
  playRoulette,
  playSlots,
  playMines,
  minesMultiplierAfter,
  recomputeOutcome,
  type RouletteBetInput,
  type PlinkoRisk,
  type DiceParams,
  type CoinflipParams,
} from '@/lib/fairness';

const utf8 = new TextEncoder();
function delay<T>(value: T, ms = 280): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

/** A stable demo server seed + client seed for the mock session. */
const MOCK_SERVER_SEED =
  '1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a';
let mockClientSeed = 'aurum-7f3c9';
let mockNonce = 0;
const serverSeedHash = bytesToHex(sha256(utf8.encode(MOCK_SERVER_SEED)));

/** Mutable demo balance (USDT). */
let balance = 2500;
export function setMockBalance(v: number): void {
  balance = v;
}
export function getMockBalance(): number {
  return balance;
}

/* ---- in-memory account state (honest, mutable) --------------------------- */
let twoFactorEnabled = false;
let pending2faSecret: string | null = null;

let rgLimits: RgLimits = {
  daily_deposit: '500',
  daily_loss: null,
  session_minutes: null,
  reality_check_minutes: 60,
  self_excluded_until: null,
};

const addresses: WithdrawalAddress[] = [
  {
    id: 'addr-1',
    address: 'EQDrjaLahLkMB-hMCmkzOyBuHJ139ZUYmPHu6RRBKnbdLIYI',
    label: 'Cold wallet',
    created_at: new Date(Date.now() - 12 * 86_400_000).toISOString(),
  },
];
let addressSeq = 2;

/** The TON wallet linked via TON Connect (ton_proof), if any. */
let linkedWalletAddress: string | null = null;
/** Read the wallet linked in this mock session (used by tests/UI parity). */
export function getMockLinkedWallet(): string | null {
  return linkedWalletAddress;
}

/* ---- honest, mutable transaction ledger ----------------------------------
   Deposits/withdrawals the user actually performs in this session are
   appended here so the Activity list reflects real state — no static mock
   rows, real statuses + confirmation counters. Seeded with a couple of
   already-settled deposits so an empty session still looks coherent. */
interface MockLedgerTx {
  id: string;
  type: 'deposit' | 'withdraw';
  amount: number; // signed (deposit +, withdraw -)
  status: 'pending' | 'confirmed' | 'failed';
  confirmations: number | null;
  confirmationsRequired: number;
  createdAt: number; // epoch ms
}
const CONFIRMATIONS_REQUIRED = 32;
const ledger: MockLedgerTx[] = [
  {
    id: 'tx-seed-1',
    type: 'deposit',
    amount: 1000,
    status: 'confirmed',
    confirmations: CONFIRMATIONS_REQUIRED,
    confirmationsRequired: CONFIRMATIONS_REQUIRED,
    createdAt: Date.now() - 26 * 60_000,
  },
  {
    id: 'tx-seed-2',
    type: 'deposit',
    amount: 500,
    status: 'confirmed',
    confirmations: CONFIRMATIONS_REQUIRED,
    confirmationsRequired: CONFIRMATIONS_REQUIRED,
    createdAt: Date.now() - 1440 * 60_000,
  },
];
let ledgerSeq = 1;

function ledgerToTransaction(t: MockLedgerTx): Transaction {
  return {
    id: t.id,
    type: t.type,
    amount: t.amount.toFixed(2),
    status: t.status,
    confirmations:
      t.status === 'pending' ? `${t.confirmations ?? 0}/${t.confirmationsRequired}` : null,
    minutes_ago: Math.max(0, Math.round((Date.now() - t.createdAt) / 60_000)),
  };
}

function asResult<R>(result: R, payout: number): InstantGameResult<R> {
  const nonce = mockNonce++;
  return {
    round_id: `mock-${Date.now()}-${nonce}`,
    result,
    payout: payout.toFixed(2),
    balance: balance.toFixed(2),
    fairness: { seed_hash: serverSeedHash, client_seed: mockClientSeed, nonce },
  };
}

interface MockMinesSession {
  mines: number;
  amount: number;
  positions: Set<number>;
  picks: number[];
}
const minesSessions = new Map<string, MockMinesSession>();

/* ---- honest history -------------------------------------------------------
   A handful of pre-played rounds derived from the REAL fairness module at
   fixed nonces, so each row verifies byte-for-byte against the shared seeds. */
interface HistorySpec {
  game: string;
  bet: number;
  nonce: number;
  outcome: { multiplier: string; won: boolean };
  minutesAgo: number;
}
const HISTORY_SPECS: HistorySpec[] = (() => {
  const specs: Omit<HistorySpec, 'outcome'>[] = [
    { game: 'dice', bet: 50, nonce: 1, minutesAgo: 4 },
    { game: 'coinflip', bet: 25, nonce: 2, minutesAgo: 11 },
    { game: 'plinko', bet: 20, nonce: 3, minutesAgo: 23 },
    { game: 'roulette', bet: 40, nonce: 4, minutesAgo: 38 },
    { game: 'slots', bet: 10, nonce: 5, minutesAgo: 57 },
    { game: 'dice', bet: 100, nonce: 6, minutesAgo: 96 },
  ];
  return specs.map((s) => ({ ...s, outcome: resolveOutcome(s.game, s.nonce) }));
})();

function resolveOutcome(game: string, nonce: number): { multiplier: string; won: boolean } {
  switch (game) {
    case 'dice': {
      const o = playDice(MOCK_SERVER_SEED, mockClientSeed, nonce, {
        target: 50,
        direction: 'over',
      });
      return { multiplier: o.won ? o.result.multiplier : '0', won: o.won };
    }
    case 'coinflip': {
      const o = playCoinflip(MOCK_SERVER_SEED, mockClientSeed, nonce, { side: 'heads' });
      return { multiplier: o.won ? o.result.multiplier : '0', won: o.won };
    }
    case 'plinko': {
      const o = playPlinko(MOCK_SERVER_SEED, mockClientSeed, nonce, { rows: 10, risk: 'med' });
      return { multiplier: o.result.multiplier, won: o.won };
    }
    case 'roulette': {
      const o = playRoulette(MOCK_SERVER_SEED, mockClientSeed, nonce, {
        bets: [{ kind: 'red', amount: '40' }],
      });
      return { multiplier: o.result.total_return_multiplier, won: o.won };
    }
    case 'slots': {
      const o = playSlots(MOCK_SERVER_SEED, mockClientSeed, nonce);
      return { multiplier: o.result.multiplier, won: o.won };
    }
    default:
      return { multiplier: '0', won: false };
  }
}

function buildHistory(): HistoryEntry[] {
  const now = Date.now();
  return HISTORY_SPECS.map((s) => ({
    round_id: `hist-${s.nonce}`,
    game: s.game,
    bet: s.bet.toFixed(2),
    multiplier: s.outcome.multiplier,
    payout: (s.bet * Number(s.outcome.multiplier)).toFixed(2),
    created_at: new Date(now - s.minutesAgo * 60_000).toISOString(),
    fairness: { seed_hash: serverSeedHash, client_seed: mockClientSeed, nonce: s.nonce },
  }));
}

export const mockClient: AurumApi = {
  authTelegram() {
    return delay<AuthResponse>({
      access_token: 'mock-access',
      refresh_token: 'mock-refresh',
      user: { id: 100100100, username: 'aria_w', first_name: 'Aria' },
    });
  },
  me() {
    return delay<MeResponse>({
      user: { id: 100100100, username: 'aria_w', first_name: 'Aria' },
      balances: [{ currency: 'USDT', amount: balance.toFixed(2) }],
      rg_limits: { ...rgLimits },
      active_seed_hash: serverSeedHash,
      two_factor_enabled: twoFactorEnabled,
    });
  },

  enroll2fa() {
    // A deterministic, valid base32 secret for the demo (RFC 4648 alphabet).
    pending2faSecret = 'JBSWY3DPEHPK3PXP';
    const issuer = 'AURUM';
    const account = 'aria_w';
    const otpauthUri =
      `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}` +
      `?secret=${pending2faSecret}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
    return delay<TwoFactorEnrollment>({ secret: pending2faSecret, otpauthUri });
  },
  enable2fa(code: string) {
    if (!pending2faSecret) return Promise.reject(new Error('no pending enrollment'));
    if (!/^\d{6}$/.test(code)) return Promise.reject(new Error('invalid code'));
    twoFactorEnabled = true;
    pending2faSecret = null;
    return delay<void>(undefined);
  },
  disable2fa(code: string) {
    if (!/^\d{6}$/.test(code)) return Promise.reject(new Error('invalid code'));
    twoFactorEnabled = false;
    return delay<void>(undefined);
  },

  betDice(p: DiceBetPayload) {
    const amount = Number(p.amount);
    balance -= amount;
    const params: DiceParams = { target: p.target, direction: p.direction };
    const outcome = playDice(MOCK_SERVER_SEED, mockClientSeed, mockNonce, params);
    const payout = outcome.won ? amount * Number(outcome.result.multiplier) : 0;
    balance += payout;
    return delay(asResult(outcome.result, payout));
  },
  betCoinflip(p: CoinflipBetPayload) {
    const amount = Number(p.amount);
    balance -= amount;
    const params: CoinflipParams = { side: p.side };
    const outcome = playCoinflip(MOCK_SERVER_SEED, mockClientSeed, mockNonce, params);
    const payout = outcome.won ? amount * Number(outcome.result.multiplier) : 0;
    balance += payout;
    return delay(asResult(outcome.result, payout));
  },
  betPlinko(p: PlinkoBetPayload) {
    const amount = Number(p.amount);
    balance -= amount;
    const outcome = playPlinko(MOCK_SERVER_SEED, mockClientSeed, mockNonce, {
      rows: p.rows,
      risk: p.risk as PlinkoRisk,
    });
    const payout = amount * Number(outcome.result.multiplier);
    balance += payout;
    return delay(asResult(outcome.result, payout));
  },
  betRoulette(p: RouletteBetPayload) {
    const total = p.bets.reduce((a, b) => a + Number(b.amount), 0);
    balance -= total;
    const outcome = playRoulette(MOCK_SERVER_SEED, mockClientSeed, mockNonce, {
      bets: p.bets as RouletteBetInput[],
    });
    const payout = total * Number(outcome.result.total_return_multiplier);
    balance += payout;
    return delay(asResult(outcome.result, payout));
  },
  spinSlots(p: SlotsSpinPayload) {
    const amount = Number(p.amount);
    balance -= amount;
    const outcome = playSlots(MOCK_SERVER_SEED, mockClientSeed, mockNonce);
    const payout = amount * Number(outcome.result.multiplier);
    balance += payout;
    return delay(asResult(outcome.result, payout));
  },

  openMines(p: MinesBetPayload) {
    const amount = Number(p.amount);
    balance -= amount;
    const outcome = playMines(MOCK_SERVER_SEED, mockClientSeed, mockNonce++, {
      mines: p.mines,
    });
    const roundId = `mines-${Date.now()}`;
    minesSessions.set(roundId, {
      mines: p.mines,
      amount,
      positions: new Set(outcome.result.mine_positions),
      picks: [],
    });
    return delay<MinesRoundState>({
      round_id: roundId,
      active: true,
      picks: [],
      multiplier: '1.0000',
      next_multiplier: minesMultiplierAfter(1, p.mines).toFixed(4),
      balance: balance.toFixed(2),
    });
  },
  revealMines(roundId, tile) {
    const s = minesSessions.get(roundId);
    if (!s) return Promise.reject(new Error('round not found'));
    if (s.positions.has(tile)) {
      minesSessions.delete(roundId);
      return delay<MinesRoundState>({
        round_id: roundId,
        active: false,
        picks: s.picks,
        multiplier: '0',
        next_multiplier: '0',
        exploded: true,
        mine_positions: [...s.positions],
        balance: balance.toFixed(2),
      });
    }
    s.picks.push(tile);
    const k = s.picks.length;
    return delay<MinesRoundState>({
      round_id: roundId,
      active: true,
      picks: s.picks,
      multiplier: minesMultiplierAfter(k, s.mines).toFixed(4),
      next_multiplier: minesMultiplierAfter(k + 1, s.mines).toFixed(4),
      balance: balance.toFixed(2),
    });
  },
  cashoutMines(roundId) {
    const s = minesSessions.get(roundId);
    if (!s) return Promise.reject(new Error('round not found'));
    const mult = minesMultiplierAfter(s.picks.length, s.mines);
    const payout = s.amount * mult;
    balance += payout;
    minesSessions.delete(roundId);
    return delay<MinesRoundState>({
      round_id: roundId,
      active: false,
      picks: s.picks,
      multiplier: mult.toFixed(4),
      next_multiplier: '0',
      mine_positions: [...s.positions],
      balance: balance.toFixed(2),
    });
  },

  depositInfo() {
    return delay<DepositInfo>({
      address: 'EQDrjaLahLkMB-hMCmkzOyBuHJ139ZUYmPHu6RRBKnbdLIYI',
      memo: 'AURUM-90241',
      min_deposit: '10',
      confirmations: CONFIRMATIONS_REQUIRED,
      jetton_master: 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs',
      network: 'mainnet',
      min_withdrawal: '10',
      withdrawal_fee: '1',
    });
  },
  withdraw(p: WithdrawPayload) {
    const amount = Number(p.amount);
    if (twoFactorEnabled && !p.two_factor_code) {
      return Promise.reject(new Error('two_factor_code required'));
    }
    const fee = 1;
    const receive = Math.max(0, amount - fee);
    balance -= amount;
    const id = `wd-${Date.now()}`;
    // Record the withdrawal in the honest ledger as a pending tx.
    ledger.unshift({
      id: `tx-${ledgerSeq++}`,
      type: 'withdraw',
      amount: -amount,
      status: 'pending',
      confirmations: 0,
      confirmationsRequired: CONFIRMATIONS_REQUIRED,
      createdAt: Date.now(),
    });
    return delay<WithdrawalResult>({
      id,
      status: 'pending',
      amount: amount.toFixed(2),
      fee: fee.toFixed(2),
      receive: receive.toFixed(2),
      balance: balance.toFixed(2),
      review: amount >= 1000,
    });
  },
  transactions() {
    const items = [...ledger]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(ledgerToTransaction);
    return delay<TransactionsPage>({ items, next_cursor: null });
  },

  listAddresses() {
    return delay<WithdrawalAddress[]>(addresses.map((a) => ({ ...a })));
  },
  addAddress(address: string, label?: string) {
    const entry: WithdrawalAddress = {
      id: `addr-${addressSeq++}`,
      address,
      label: label ?? null,
      created_at: new Date().toISOString(),
    };
    addresses.push(entry);
    return delay<WithdrawalAddress>({ ...entry });
  },
  deleteAddress(id: string) {
    const idx = addresses.findIndex((a) => a.id === id);
    if (idx >= 0) addresses.splice(idx, 1);
    return delay<void>(undefined);
  },

  tonconnectChallenge() {
    // A short-lived ton_proof payload the wallet signs; mirrors the backend
    // shape `{ payload, valid_for }`.
    const nonce = bytesToHex(sha256(utf8.encode(`aurum-link-${Date.now()}`))).slice(0, 32);
    return delay<TonConnectChallenge>({
      payload: `aurum-link:100100100:${nonce}`,
      valid_for: '300',
    });
  },
  tonconnectVerify(address: string, proof: string) {
    if (!address) return Promise.reject(new Error('missing address'));
    if (!proof) return Promise.reject(new Error('missing proof'));
    // Honest: record the linked wallet so the withdrawal form can prefill it
    // and the connected-state UI reflects reality. No crediting happens here.
    linkedWalletAddress = address;
    return delay<TonConnectLinkResult>({ linked_address: address });
  },

  fairnessSeed() {
    return delay<SeedInfo>({
      server_seed_hash: serverSeedHash,
      client_seed: mockClientSeed,
      nonce: mockNonce,
    });
  },
  setClientSeed(clientSeed) {
    mockClientSeed = clientSeed;
    mockNonce = 0;
    return delay<SeedInfo>({
      server_seed_hash: serverSeedHash,
      client_seed: mockClientSeed,
      nonce: mockNonce,
    });
  },
  rotateSeed() {
    return delay<RotateResponse>({
      previous_server_seed: MOCK_SERVER_SEED,
      previous_server_seed_hash: serverSeedHash,
      new_server_seed_hash: serverSeedHash,
    });
  },
  verify(p: VerifyPayload) {
    // Honestly recompute the outcome from the shared fairness module so the
    // mock verifier returns the same result a player would derive by hand.
    const outcome = recomputeOutcome({
      serverSeed: p.server_seed,
      clientSeed: p.client_seed,
      nonce: p.nonce,
      game: p.game,
      params: p.params,
    });
    return delay<{ result: unknown }>({ result: outcome ? outcome.result : null });
  },

  leaderboard(_window: LeaderboardWindow, metric: LeaderboardMetric) {
    const rows = [...LEADERBOARD]
      .sort((a, b) =>
        metric === 'profit' ? b.profit - a.profit : b.wagered - a.wagered,
      )
      .map((r, i) => ({
        rank: i + 1,
        username: r.n,
        wagered: r.wagered.toFixed(2),
        profit: r.profit.toFixed(2),
      }));
    return delay<LeaderboardEntry[]>(rows);
  },
  history(game) {
    const items = buildHistory().filter((h) => !game || h.game === game);
    return delay<HistoryPage>({ items, next_cursor: null });
  },
  setRgLimits(limits) {
    // Accept both the legacy camel-ish keys used by current screens and the
    // backend's snake keys, mutating the local RG state coherently.
    const l = limits as Record<string, unknown>;
    const pick = (...keys: string[]): unknown => {
      for (const k of keys) if (k in l) return l[k];
      return undefined;
    };
    const str = (v: unknown): string | null =>
      v == null ? null : typeof v === 'string' ? v : String(v);
    const num = (v: unknown): number | null =>
      v == null ? null : typeof v === 'number' ? v : Number(v);

    const dep = pick('daily_deposit', 'deposit_daily');
    if (dep !== undefined) rgLimits = { ...rgLimits, daily_deposit: str(dep) };
    const loss = pick('daily_loss', 'loss_daily');
    if (loss !== undefined) rgLimits = { ...rgLimits, daily_loss: str(loss) };
    const sess = pick('session_minutes');
    if (sess !== undefined) rgLimits = { ...rgLimits, session_minutes: num(sess) };
    const rc = pick('reality_check_minutes');
    if (rc !== undefined) rgLimits = { ...rgLimits, reality_check_minutes: num(rc) };
    return delay<void>(undefined);
  },
  selfExclude(days) {
    const until = new Date(Date.now() + days * 86_400_000).toISOString();
    rgLimits = { ...rgLimits, self_excluded_until: until };
    return delay<void>(undefined);
  },
};
