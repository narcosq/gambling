/* ============================================================
   AURUM — real REST client. Targets the backend contract.
   ============================================================ */
import { request } from './http';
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
  TransactionsPage,
  SeedInfo,
  RotateResponse,
  LeaderboardWindow,
  LeaderboardMetric,
  LeaderboardEntry,
  HistoryPage,
  Transaction,
} from './types';

export const realClient: AurumApi = {
  authTelegram(initData) {
    return request<AuthResponse>('/api/auth/telegram', {
      method: 'POST',
      body: { init_data: initData },
      noAuth: true,
    });
  },
  me() {
    return request<MeResponse>('/api/me');
  },

  betDice(p: DiceBetPayload) {
    return request<InstantGameResult>('/api/games/dice/bet', { method: 'POST', body: p });
  },
  betCoinflip(p: CoinflipBetPayload) {
    return request<InstantGameResult>('/api/games/coinflip/bet', { method: 'POST', body: p });
  },
  betPlinko(p: PlinkoBetPayload) {
    return request<InstantGameResult>('/api/games/plinko/bet', { method: 'POST', body: p });
  },
  betRoulette(p: RouletteBetPayload) {
    return request<InstantGameResult>('/api/games/roulette/bet', { method: 'POST', body: p });
  },
  spinSlots(p: SlotsSpinPayload) {
    return request<InstantGameResult>('/api/games/slots/spin', { method: 'POST', body: p });
  },

  openMines(p: MinesBetPayload) {
    return request<MinesRoundState>('/api/games/mines/bet', { method: 'POST', body: p });
  },
  revealMines(roundId, tile) {
    return request<MinesRoundState>(`/api/games/mines/${roundId}/reveal`, {
      method: 'POST',
      body: { tile },
    });
  },
  cashoutMines(roundId) {
    return request<MinesRoundState>(`/api/games/mines/${roundId}/cashout`, { method: 'POST' });
  },

  depositInfo() {
    return request<DepositInfo>('/api/wallet/deposit-info');
  },
  withdraw(p: WithdrawPayload) {
    return request<Transaction>('/api/wallet/withdraw', { method: 'POST', body: p });
  },
  transactions(cursor) {
    const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return request<TransactionsPage>(`/api/wallet/transactions${q}`);
  },

  fairnessSeed() {
    return request<SeedInfo>('/api/fairness/seed');
  },
  setClientSeed(clientSeed) {
    return request<SeedInfo>('/api/fairness/client-seed', {
      method: 'POST',
      body: { client_seed: clientSeed },
    });
  },
  rotateSeed() {
    return request<RotateResponse>('/api/fairness/rotate', { method: 'POST' });
  },
  verify(p: VerifyPayload) {
    return request<{ result: unknown }>('/api/fairness/verify', { method: 'POST', body: p });
  },

  leaderboard(window: LeaderboardWindow, metric: LeaderboardMetric) {
    return request<LeaderboardEntry[]>(
      `/api/leaderboard?window=${window}&metric=${metric}`,
    );
  },
  history(game, cursor) {
    const params = new URLSearchParams();
    if (game) params.set('game', game);
    if (cursor) params.set('cursor', cursor);
    const q = params.toString() ? `?${params.toString()}` : '';
    return request<HistoryPage>(`/api/history${q}`);
  },
  setRgLimits(limits) {
    return request<void>('/api/rg/limits', { method: 'POST', body: limits });
  },
  selfExclude(days) {
    return request<void>('/api/rg/self-exclude', { method: 'POST', body: { days } });
  },
};
