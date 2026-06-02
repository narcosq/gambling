/* ============================================================
   AURUM — real REST client. Targets the backend contract.

   Transport is snake_case JSON; this layer maps the backend's wire
   shapes onto the camel/consumer-friendly TS types the screens use.
   Field names below mirror the routers under
   backend/src/app/presentation/api/ exactly.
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
  TxType,
  TxStatus,
} from './types';

/* ---- wire shapes (exact backend JSON) ------------------------------------ */
interface WireMinesState {
  round_id: number;
  revealed: number[];
  is_mine: Record<string, boolean>;
  picks: number;
  current_multiplier: string;
  next_multiplier: string;
  bet_amount: string;
  status: string; // active | busted | cashed
  mine_positions: number[] | null;
  payout: string | null;
  balance: string;
}
interface WireDepositInfo {
  address: string;
  memo: string;
  min_deposit: string;
  confirmations_required: number;
  jetton_master: string;
  network: string;
  min_withdrawal: string;
  withdrawal_fee: string;
}
interface WireWithdrawal {
  id: number;
  status: string;
  amount: string;
  fee: string;
  receive: string;
  balance: string;
  review: boolean;
}
interface WireAddress {
  id: number;
  address: string;
  label: string | null;
  created_at: string;
}
interface WireTx {
  id: number;
  kind: string; // deposit | withdrawal
  amount: string;
  fee: string | null;
  status: string;
  confirmations: number | null;
  confirmations_required: number | null;
  address: string | null;
  tx_hash: string | null;
  created_at: string;
}
interface WireLeaderboardEntry {
  rank: number;
  username: string;
  wagered: string;
  profit: string;
}
interface WireHistoryEntry {
  round_id: number;
  game: string;
  bet_amount: string;
  multiplier: string;
  payout: string;
  won: boolean;
  created_at: string;
  nonce: number;
  seed_hash: string;
}

/* ---- mappers ------------------------------------------------------------- */
function minutesAgo(iso: string): number {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return 0;
  return Math.max(0, Math.round((Date.now() - then) / 60000));
}

function txTypeFromKind(kind: string): TxType {
  return kind === 'withdrawal' ? 'withdraw' : 'deposit';
}

function txStatus(status: string): TxStatus {
  if (status === 'confirmed' || status === 'completed') return 'confirmed';
  if (status === 'failed' || status === 'rejected' || status === 'cancelled') return 'failed';
  return 'pending';
}

function mapMines(s: WireMinesState): MinesRoundState {
  return {
    round_id: String(s.round_id),
    active: s.status === 'active',
    picks: s.revealed,
    multiplier: s.current_multiplier,
    next_multiplier: s.next_multiplier,
    exploded: s.status === 'busted',
    ...(s.mine_positions ? { mine_positions: s.mine_positions } : {}),
    balance: s.balance,
  };
}

function mapTx(t: WireTx): Transaction {
  const conf =
    t.confirmations != null && t.confirmations_required != null
      ? `${t.confirmations}/${t.confirmations_required}`
      : null;
  return {
    id: String(t.id),
    type: txTypeFromKind(t.kind),
    amount: t.amount,
    status: txStatus(t.status),
    confirmations: conf,
    minutes_ago: minutesAgo(t.created_at),
  };
}

function mapAddress(a: WireAddress): WithdrawalAddress {
  return { id: String(a.id), address: a.address, label: a.label, created_at: a.created_at };
}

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

  async enroll2fa(): Promise<TwoFactorEnrollment> {
    const r = await request<{ secret: string; otpauth_uri: string }>('/api/auth/2fa/enroll', {
      method: 'POST',
    });
    return { secret: r.secret, otpauthUri: r.otpauth_uri };
  },
  async enable2fa(code: string): Promise<void> {
    await request<{ enabled: boolean }>('/api/auth/2fa/enable', {
      method: 'POST',
      body: { code },
    });
  },
  async disable2fa(code: string): Promise<void> {
    await request<{ enabled: boolean }>('/api/auth/2fa/disable', {
      method: 'POST',
      body: { code },
    });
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

  async openMines(p: MinesBetPayload) {
    return mapMines(
      await request<WireMinesState>('/api/games/mines/bet', { method: 'POST', body: p }),
    );
  },
  async revealMines(roundId, tile) {
    return mapMines(
      await request<WireMinesState>(`/api/games/mines/${roundId}/reveal`, {
        method: 'POST',
        body: { tile },
      }),
    );
  },
  async cashoutMines(roundId) {
    return mapMines(
      await request<WireMinesState>(`/api/games/mines/${roundId}/cashout`, { method: 'POST' }),
    );
  },

  async depositInfo(): Promise<DepositInfo> {
    const d = await request<WireDepositInfo>('/api/wallet/deposit-info');
    return {
      address: d.address,
      memo: d.memo,
      min_deposit: d.min_deposit,
      confirmations: d.confirmations_required,
      jetton_master: d.jetton_master,
      network: d.network,
      min_withdrawal: d.min_withdrawal,
      withdrawal_fee: d.withdrawal_fee,
    };
  },
  async withdraw(p: WithdrawPayload): Promise<WithdrawalResult> {
    const idempotencyKey = p.idempotency_key ?? genUuid();
    const body: Record<string, unknown> = {
      to_address: p.to_address,
      amount: p.amount,
      idempotency_key: idempotencyKey,
    };
    if (p.two_factor_code) body.two_factor_code = p.two_factor_code;
    const w = await request<WireWithdrawal>('/api/wallet/withdraw', {
      method: 'POST',
      body,
      idempotencyKey,
    });
    return {
      id: String(w.id),
      status: w.status,
      amount: w.amount,
      fee: w.fee,
      receive: w.receive,
      balance: w.balance,
      review: w.review,
    };
  },
  async transactions(): Promise<TransactionsPage> {
    const r = await request<{ transactions: WireTx[] }>('/api/wallet/transactions');
    return { items: r.transactions.map(mapTx), next_cursor: null };
  },

  async listAddresses(): Promise<WithdrawalAddress[]> {
    const r = await request<{ addresses: WireAddress[] }>('/api/wallet/addresses');
    return r.addresses.map(mapAddress);
  },
  async addAddress(address: string, label?: string): Promise<WithdrawalAddress> {
    const a = await request<WireAddress>('/api/wallet/addresses', {
      method: 'POST',
      body: { address, label: label ?? null },
    });
    return mapAddress(a);
  },
  async deleteAddress(id: string): Promise<void> {
    await request<{ ok: boolean }>(`/api/wallet/addresses/${id}`, { method: 'DELETE' });
  },

  async tonconnectChallenge(): Promise<TonConnectChallenge> {
    const r = await request<{ payload: string; valid_for: string }>(
      '/api/wallet/tonconnect/challenge',
      { method: 'POST' },
    );
    return { payload: r.payload, valid_for: r.valid_for };
  },
  async tonconnectVerify(address: string, proof: string): Promise<TonConnectLinkResult> {
    const r = await request<{ linked_address: string }>('/api/wallet/tonconnect/verify', {
      method: 'POST',
      body: { address, proof },
    });
    return { linked_address: r.linked_address };
  },

  async fairnessSeed(): Promise<SeedInfo> {
    const s = await request<{ server_seed_hash: string; client_seed: string; nonce: number }>(
      '/api/fairness/seed',
    );
    return { server_seed_hash: s.server_seed_hash, client_seed: s.client_seed, nonce: s.nonce };
  },
  async setClientSeed(clientSeed): Promise<SeedInfo> {
    const s = await request<{ server_seed_hash: string; client_seed: string; nonce: number }>(
      '/api/fairness/client-seed',
      { method: 'POST', body: { client_seed: clientSeed } },
    );
    return { server_seed_hash: s.server_seed_hash, client_seed: s.client_seed, nonce: s.nonce };
  },
  async rotateSeed(): Promise<RotateResponse> {
    // Rotation returns the new active seed view; the revealed (previous) server
    // seed is surfaced via revealed_server_seed.
    const s = await request<{
      server_seed_hash: string;
      revealed_server_seed: string | null;
    }>('/api/fairness/rotate', { method: 'POST' });
    return {
      previous_server_seed: s.revealed_server_seed ?? '',
      previous_server_seed_hash: '',
      new_server_seed_hash: s.server_seed_hash,
    };
  },
  verify(p: VerifyPayload) {
    return request<{ result: unknown }>('/api/fairness/verify', { method: 'POST', body: p });
  },

  async leaderboard(window: LeaderboardWindow, metric: LeaderboardMetric) {
    const r = await request<{ entries: WireLeaderboardEntry[] }>(
      `/api/leaderboard?window=${window}&metric=${metric}`,
    );
    return r.entries.map(
      (e): LeaderboardEntry => ({
        rank: e.rank,
        username: e.username,
        wagered: e.wagered,
        profit: e.profit,
      }),
    );
  },
  async history(game, cursor): Promise<HistoryPage> {
    const params = new URLSearchParams();
    if (game) params.set('game', game);
    if (cursor) params.set('cursor', cursor);
    const q = params.toString() ? `?${params.toString()}` : '';
    const r = await request<{ entries: WireHistoryEntry[]; next_cursor: number | null }>(
      `/api/history${q}`,
    );
    return {
      items: r.entries.map((h) => ({
        round_id: String(h.round_id),
        game: h.game,
        bet: h.bet_amount,
        multiplier: h.multiplier,
        payout: h.payout,
        created_at: h.created_at,
        fairness: { seed_hash: h.seed_hash, nonce: h.nonce },
      })),
      next_cursor: r.next_cursor != null ? String(r.next_cursor) : null,
    };
  },
  async setRgLimits(limits) {
    await request<{ ok: boolean }>('/api/rg/limits', { method: 'POST', body: limits });
  },
  async selfExclude(days) {
    await request<{ ok: boolean }>('/api/rg/self-exclude', { method: 'POST', body: { days } });
  },
};

function genUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
