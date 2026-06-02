/* ============================================================
   AURUM — offline mock client (VITE_USE_MOCKS=true).
   Serves the prototype's mock data and simulates outcomes locally
   using the REAL fairness module, so the demo stays genuinely
   provably-fair (no faked near-misses, honest odds).
   ============================================================ */
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import type { AurumApi, MinesRoundState } from './client';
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
  TransactionsPage,
  SeedInfo,
  RotateResponse,
  LeaderboardWindow,
  LeaderboardMetric,
  LeaderboardEntry,
  HistoryPage,
  Transaction,
} from './types';
import { LEADERBOARD, TX } from '@/lib/games';
import {
  playDice,
  playCoinflip,
  playPlinko,
  playRoulette,
  playSlots,
  playMines,
  minesMultiplierAfter,
  type RouletteBetInput,
  type PlinkoRisk,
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

function asResult<R>(result: R, payout: number): InstantGameResult<R> {
  const nonce = mockNonce++;
  return {
    round_id: `mock-${Date.now()}-${nonce}`,
    result,
    payout: payout.toFixed(2),
    balance: balance.toFixed(2),
    fairness: { seed_hash: serverSeedHash, nonce },
  };
}

interface MockMinesSession {
  mines: number;
  amount: number;
  positions: Set<number>;
  picks: number[];
}
const minesSessions = new Map<string, MockMinesSession>();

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
      rg_limits: { daily_deposit: '500', reality_check_minutes: 60 },
      active_seed_hash: serverSeedHash,
    });
  },

  betDice(p: DiceBetPayload) {
    const amount = Number(p.amount);
    balance -= amount;
    const outcome = playDice(MOCK_SERVER_SEED, mockClientSeed, mockNonce, {
      target: p.target,
      direction: p.direction,
    });
    const payout = outcome.won ? amount * Number(outcome.result.multiplier) : 0;
    balance += payout;
    return delay(asResult(outcome.result, payout));
  },
  betCoinflip(p: CoinflipBetPayload) {
    const amount = Number(p.amount);
    balance -= amount;
    const outcome = playCoinflip(MOCK_SERVER_SEED, mockClientSeed, mockNonce, {
      side: p.side,
    });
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
      address: 'TQn9Y2khEsLJW1ChVWFMSMeRDow5Kcbq9F',
      memo: 'AURUM-90241',
      min_deposit: '10',
      confirmations: 32,
    });
  },
  withdraw(p: WithdrawPayload) {
    const amount = Number(p.amount);
    balance -= amount;
    return delay<Transaction>({
      id: `wd-${Date.now()}`,
      type: 'withdraw',
      amount: (-amount).toFixed(2),
      status: 'pending',
      confirmations: '4/32',
      minutes_ago: 0,
    });
  },
  transactions() {
    return delay<TransactionsPage>({
      items: TX.map((t, i) => ({
        id: `tx-${i}`,
        type: t.type,
        amount: t.amt.toFixed(2),
        status: t.status,
        confirmations: t.conf,
        minutes_ago: t.min,
        ...(t.game ? { game: t.game } : {}),
      })),
      next_cursor: null,
    });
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
  verify() {
    // The in-app verifier runs the shared fairness module directly;
    // this endpoint exists for parity with the real API.
    return delay<{ result: unknown }>({ result: null });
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
  history() {
    return delay<HistoryPage>({ items: [], next_cursor: null });
  },
  setRgLimits() {
    return delay<void>(undefined);
  },
  selfExclude() {
    return delay<void>(undefined);
  },
};
